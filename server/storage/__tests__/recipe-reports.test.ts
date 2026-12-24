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

vi.mock("../../db", () => ({
  get db() {
    return getTestTx();
  },
}));

const { reportRecipe } = await import("../recipe-tries");
const { getUserDataExport } = await import("../export");

let tx: NodePgDatabase<typeof schema>;
let author: schema.User;
let viewer: schema.User;
let recipeId: number;

const rows = () =>
  tx.select().from(recipeReports).where(eq(recipeReports.recipeId, recipeId));

describe("recipe reports", () => {
  beforeEach(async () => {
    tx = await setupTestTransaction();
    author = await createTestUser(tx);
    viewer = await createTestUser(tx);
    const [recipe] = await tx
      .insert(communityRecipes)
      .values({
        authorId: author.id,
        title: "Test Shared Recipe",
        normalizedProductName: "test-product",
        instructions: ["Step 1"],
        isPublic: true,
      })
      .returning();
    recipeId = recipe.id;
  });
  afterEach(async () => {
    await rollbackTestTransaction();
  });
  afterAll(async () => {
    await closeTestPool();
  });

  it("saves who reported, the recipe and the reason", async () => {
    const report = await reportRecipe(viewer.id, recipeId, "unsafe");
    const saved = await rows();
    expect(saved).toEqual([
      expect.objectContaining({
        userId: viewer.id,
        recipeId,
        reason: "unsafe",
        alertedAt: null,
      }),
    ]);
    expect(report).toEqual({
      title: "Test Shared Recipe",
      newReportId: saved[0].id,
    });
  });

  it("a second report by the same person keeps the first reason", async () => {
    await reportRecipe(viewer.id, recipeId, "unsafe");
    expect(await reportRecipe(viewer.id, recipeId, "offensive")).toEqual({
      title: "Test Shared Recipe",
      newReportId: null,
    });
    expect((await rows()).map((r) => r.reason)).toEqual(["unsafe"]);
  });

  it.each([false, null])(
    "refuses a private recipe (isPublic %s) and saves nothing",
    async (isPublic) => {
      await tx
        .update(communityRecipes)
        .set({ isPublic })
        .where(eq(communityRecipes.id, recipeId));
      expect(await reportRecipe(viewer.id, recipeId, "unsafe")).toBeNull();
      expect(await rows()).toHaveLength(0);
    },
  );

  it("refuses a recipe that does not exist", async () => {
    expect(await reportRecipe(viewer.id, 2147483000, "unsafe")).toBeNull();
  });

  it("the report goes when the recipe is deleted", async () => {
    await reportRecipe(viewer.id, recipeId, "copied");
    await tx.delete(communityRecipes).where(eq(communityRecipes.id, recipeId));
    expect(await rows()).toHaveLength(0);
  });

  it("the data export lists the person's own reports only", async () => {
    await reportRecipe(viewer.id, recipeId, "inaccurate");
    await reportRecipe(author.id, recipeId, "other");

    const { recipeReports: mine } = await getUserDataExport(viewer.id);

    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ recipeId, reason: "inaccurate" });
    expect(mine[0]).not.toHaveProperty("userId");
  });
});
