import {
  describe,
  it,
  expect,
  beforeEach,
  afterEach,
  afterAll,
  vi,
} from "vitest";
import { eq } from "drizzle-orm";
import {
  setupTestTransaction,
  rollbackTestTransaction,
  closeTestPool,
  createTestUser,
  getTestTx,
} from "../../../test/db-test-utils";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import type * as schema from "@shared/schema";
import { communityRecipes, recipeReports } from "@shared/schema";
import type { RecipeReportReason } from "@shared/constants/recipe-report";
import {
  addToIndex,
  getDocumentStore,
  getIndex,
  resetSearchIndex,
} from "../../lib/search-index";

vi.mock("../../db", () => ({
  get db() {
    return getTestTx();
  },
}));

vi.mock("../../lib/search-index", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../../lib/search-index")>();
  return { ...actual, addToIndex: vi.fn(actual.addToIndex) };
});

const {
  getRecipeForReview,
  takeDownRecipe,
  putBackRecipe,
  getUnalertedRecipeReports,
  markRecipeReportsAlerted,
} = await import("../recipe-takedown");
const {
  createCommunityRecipe,
  getCommunityRecipe,
  updateRecipePublicStatus,
  getAllPublicCommunityRecipes,
} = await import("../community-recipes");

const MISSING_ID = 2_147_483_000;

let tx: NodePgDatabase<typeof schema>;
let author: schema.User;
let viewer: schema.User;
let recipeId: number;

const inIndex = () => getDocumentStore().has(`community:${recipeId}`);
const row = async () =>
  (
    await tx
      .select()
      .from(communityRecipes)
      .where(eq(communityRecipes.id, recipeId))
  )[0];

async function addReport(
  userId: string,
  reason: RecipeReportReason,
  createdAt = new Date(),
) {
  const [report] = await tx
    .insert(recipeReports)
    .values({ userId, recipeId, reason, createdAt })
    .returning();
  return report;
}

describe("recipe takedown storage", () => {
  beforeEach(async () => {
    resetSearchIndex();
    // Until the index exists, adding to it does nothing.
    getIndex();
    tx = await setupTestTransaction();
    author = await createTestUser(tx);
    viewer = await createTestUser(tx);
    const recipe = await createCommunityRecipe({
      authorId: author.id,
      title: "Test Shared Recipe",
      normalizedProductName: "test-product",
      description: "Warm",
      instructions: ["Step 1"],
      ingredients: [{ name: "Salt", quantity: "1", unit: "tsp" }],
      isPublic: true,
    });
    recipeId = recipe.id;
  });
  afterEach(async () => {
    await rollbackTestTransaction();
    resetSearchIndex();
  });
  afterAll(async () => {
    await closeTestPool();
  });

  describe("takeDownRecipe", () => {
    it("hides it from other people and search; the author keeps it", async () => {
      expect(inIndex()).toBe(true);

      expect(await takeDownRecipe(recipeId)).toBe(true);

      expect(await row()).toMatchObject({
        isPublic: false,
        takenDownAt: expect.any(Date),
      });
      expect(inIndex()).toBe(false);
      expect(await getCommunityRecipe(recipeId, viewer.id)).toBeUndefined();
      expect((await getCommunityRecipe(recipeId, author.id))?.id).toBe(
        recipeId,
      );
      // What a restarted server loads into search.
      const loaded = await getAllPublicCommunityRecipes();
      expect(loaded.some((r) => r.id === recipeId)).toBe(false);
    });

    it("a second press keeps the first time", async () => {
      const first = new Date("2026-01-01T00:00:00Z");
      await tx
        .update(communityRecipes)
        .set({ isPublic: false, takenDownAt: first })
        .where(eq(communityRecipes.id, recipeId));
      expect(await takeDownRecipe(recipeId)).toBe(false);
      expect((await row()).takenDownAt).toEqual(first);
    });

    // Or its author could hide it until we have looked, then share it again.
    it.each([false, null])(
      "stops one its author made private from being shared (isPublic %s)",
      async (isPublic) => {
        await tx
          .update(communityRecipes)
          .set({ isPublic })
          .where(eq(communityRecipes.id, recipeId));
        expect(await takeDownRecipe(recipeId)).toBe(true);
        expect(await row()).toMatchObject({
          isPublic: false,
          takenDownAt: expect.any(Date),
          sharedWhenTakenDown: false,
        });
        expect(await updateRecipePublicStatus(recipeId, author.id, true)).toBe(
          "taken_down",
        );
      },
    );

    it("is false for a recipe that does not exist", async () => {
      expect(await takeDownRecipe(MISSING_ID)).toBe(false);
    });
  });

  describe("putBackRecipe", () => {
    it("shares it again and returns it to search", async () => {
      await takeDownRecipe(recipeId);
      expect(await putBackRecipe(recipeId)).toBe(true);
      expect(await row()).toMatchObject({
        isPublic: true,
        takenDownAt: null,
        sharedWhenTakenDown: null,
      });
      expect(inIndex()).toBe(true);
    });

    it("only lifts the block when it was private", async () => {
      await updateRecipePublicStatus(recipeId, author.id, false);
      await takeDownRecipe(recipeId);
      expect(await putBackRecipe(recipeId)).toBe(true);
      expect(await row()).toMatchObject({
        isPublic: false,
        takenDownAt: null,
        sharedWhenTakenDown: null,
      });
      expect(inIndex()).toBe(false);
      expect(
        await updateRecipePublicStatus(recipeId, author.id, true),
      ).toMatchObject({ isPublic: true });
    });

    it("never shares a recipe its author made private", async () => {
      await updateRecipePublicStatus(recipeId, author.id, false);
      expect(await putBackRecipe(recipeId)).toBe(false);
      expect((await row()).isPublic).toBe(false);
      expect(inIndex()).toBe(false);
    });
  });

  describe("sharing while down", () => {
    beforeEach(async () => {
      await takeDownRecipe(recipeId);
    });

    it("refuses the author, and nothing changes", async () => {
      expect(await updateRecipePublicStatus(recipeId, author.id, true)).toBe(
        "taken_down",
      );
      expect((await row()).isPublic).toBe(false);
      expect(inIndex()).toBe(false);
    });

    it("tells another person only that it is not theirs", async () => {
      expect(
        await updateRecipePublicStatus(recipeId, viewer.id, true),
      ).toBeUndefined();
    });

    it("making it private is allowed and does not lift the takedown", async () => {
      expect(
        await updateRecipePublicStatus(recipeId, author.id, false),
      ).toMatchObject({ isPublic: false });
      expect((await row()).takenDownAt).not.toBeNull();
    });

    it("works again once it is put back", async () => {
      await putBackRecipe(recipeId);
      expect(
        await updateRecipePublicStatus(recipeId, author.id, true),
      ).toMatchObject({ isPublic: true });
    });
  });

  // Someone else's change commits, and leaves search, before our add to search.
  describe("a change racing the add to search", () => {
    /** Runs `change` after the next add, before the check that follows it. */
    const afterNextAdd = (change: () => Promise<unknown>) => {
      const add = vi.mocked(addToIndex).getMockImplementation()!;
      vi.mocked(addToIndex).mockImplementationOnce((doc) => {
        add(doc);
        const select = tx.select.bind(tx) as (fields: unknown) => {
          from: (table: unknown) => { where: (w: unknown) => Promise<unknown> };
        };
        vi.spyOn(tx, "select").mockImplementationOnce(((fields: unknown) => ({
          from: (table: unknown) => ({
            where: async (where: unknown) => {
              await change();
              return select(fields).from(table).where(where);
            },
          }),
        })) as unknown as typeof tx.select);
      });
    };
    const mine = () => eq(communityRecipes.id, recipeId);

    it("a share doesn't return a recipe that was just taken down", async () => {
      afterNextAdd(() =>
        tx
          .update(communityRecipes)
          .set({ isPublic: false, takenDownAt: new Date() })
          .where(mine()),
      );
      await updateRecipePublicStatus(recipeId, author.id, true);
      expect(inIndex()).toBe(false);
    });

    it.each([
      [
        "made private",
        () =>
          tx.update(communityRecipes).set({ isPublic: false }).where(mine()),
      ],
      ["deleted", () => tx.delete(communityRecipes).where(mine())],
    ])("putting back doesn't return one just %s", async (_name, change) => {
      await takeDownRecipe(recipeId);
      afterNextAdd(change);
      await putBackRecipe(recipeId);
      expect(inIndex()).toBe(false);
    });
  });

  describe("getRecipeForReview", () => {
    it("returns the recipe and counts per reason, never who reported or wrote it", async () => {
      const third = await createTestUser(tx);
      await addReport(viewer.id, "unsafe");
      await addReport(third.id, "unsafe");
      await addReport(author.id, "copied");

      const review = await getRecipeForReview(recipeId);

      expect(review).toEqual({
        id: recipeId,
        title: "Test Shared Recipe",
        description: "Warm",
        imageUrl: null,
        ingredients: [{ name: "Salt", quantity: "1", unit: "tsp" }],
        instructions: ["Step 1"],
        isPublic: true,
        takenDownAt: null,
        sharedWhenTakenDown: null,
        reports: expect.arrayContaining([
          { reason: "unsafe", count: 2 },
          { reason: "copied", count: 1 },
        ]),
      });
      expect(review?.reports).toHaveLength(2);
      const text = JSON.stringify(review);
      for (const user of [viewer, third, author]) {
        expect(text).not.toContain(user.id);
      }
    });

    it("is null for a recipe that does not exist", async () => {
      expect(await getRecipeForReview(MISSING_ID)).toBeNull();
    });
  });

  // The dev database can hold real reports, so look only at this recipe's.
  describe("reports no email has covered", () => {
    const now = new Date("2026-06-01T12:00:00Z");
    const minutesAgo = (m: number) => new Date(now.getTime() - m * 60_000);
    const cutoff = minutesAgo(10);
    const mine = async () =>
      (await getUnalertedRecipeReports(cutoff, 100_000)).filter(
        (r) => r.recipeId === recipeId,
      );

    it("lists those older than the cutoff, without the reporter", async () => {
      const old = await addReport(viewer.id, "unsafe", minutesAgo(30));
      await addReport(author.id, "other", minutesAgo(5));
      expect(await mine()).toEqual([
        {
          id: old.id,
          recipeId,
          title: "Test Shared Recipe",
          reason: "unsafe",
        },
      ]);
    });

    it("marking covers exactly the reports given, once", async () => {
      const a = await addReport(viewer.id, "unsafe", minutesAgo(30));
      const b = await addReport(author.id, "other", minutesAgo(20));

      await markRecipeReportsAlerted([a.id]);
      expect((await mine()).map((r) => r.id)).toEqual([b.id]);

      const alertedAt = async () =>
        (
          await tx
            .select()
            .from(recipeReports)
            .where(eq(recipeReports.id, a.id))
        )[0].alertedAt;
      const first = new Date("2026-01-01T00:00:00Z");
      await tx
        .update(recipeReports)
        .set({ alertedAt: first })
        .where(eq(recipeReports.id, a.id));
      await markRecipeReportsAlerted([a.id]);
      expect(await alertedAt()).toEqual(first);
    });

    it("marking nothing is a no-op", async () => {
      const a = await addReport(viewer.id, "unsafe", minutesAgo(30));
      await markRecipeReportsAlerted([]);
      expect((await mine()).map((r) => r.id)).toEqual([a.id]);
    });
  });
});
