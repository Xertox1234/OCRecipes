import {
  describe,
  it,
  expect,
  beforeEach,
  afterEach,
  afterAll,
  vi,
} from "vitest";
import {
  setupTestTransaction,
  rollbackTestTransaction,
  closeTestPool,
  createTestUser,
  getTestTx,
} from "../../../test/db-test-utils";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { eq } from "drizzle-orm";
import * as schema from "@shared/schema";
import {
  FAMILY_ALLERGIES_MAX,
  MAX_FAMILY_PROFILES,
} from "@shared/types/family";

// Mock the db import so the storage functions use our test transaction
vi.mock("../../db", () => ({
  get db() {
    return getTestTx();
  },
}));

// Import after mocking
const {
  getFamilyProfiles,
  getFamilyProfile,
  countFamilyProfiles,
  createFamilyProfile,
  createFamilyProfileIn,
  updateFamilyProfile,
  deleteFamilyProfile,
  clearFamilyHealthData,
  addFamilyAllergiesIn,
  removeFamilyAllergiesIfUnchanged,
} = await import("../family-profiles");
const { getUserDataExport } = await import("../export");

let tx: NodePgDatabase<typeof schema>;
let testUser: schema.User;
let otherUser: schema.User;

const input = (name: string, extra: Partial<{ note: string | null }> = {}) => ({
  name,
  allergies: [{ name: "peanut", severity: "severe" as const }],
  note: extra.note ?? null,
});

async function seedRecipe(userId: string): Promise<number> {
  const [row] = await tx
    .insert(schema.mealPlanRecipes)
    .values({ userId, title: "Seed recipe" })
    .returning();
  return row.id;
}

async function seedProfile(userId: string, name = "Kid") {
  const created = await createFamilyProfile(userId, input(name));
  if (created === "limit") throw new Error("unexpected limit");
  return created;
}

describe("family profiles storage", () => {
  beforeEach(async () => {
    tx = await setupTestTransaction();
    testUser = await createTestUser(tx);
    otherUser = await createTestUser(tx);
  });

  afterEach(async () => {
    await rollbackTestTransaction();
  });

  afterAll(async () => {
    await closeTestPool();
  });

  describe("create and list", () => {
    it("lists a created profile and keeps another user's list empty", async () => {
      const created = await seedProfile(testUser.id, "Mia");
      expect(created.name).toBe("Mia");
      expect(created.userId).toBe(testUser.id);
      expect(created.allergies).toEqual([
        { name: "peanut", severity: "severe" },
      ]);

      const mine = await getFamilyProfiles(testUser.id);
      expect(mine.map((p) => p.id)).toEqual([created.id]);
      expect(await getFamilyProfiles(otherUser.id)).toEqual([]);
      expect(await countFamilyProfiles(testUser.id)).toBe(1);
      expect(await countFamilyProfiles(otherUser.id)).toBe(0);
    });

    it("lists in creation order", async () => {
      const a = await seedProfile(testUser.id, "A");
      const b = await seedProfile(testUser.id, "B");
      const c = await seedProfile(testUser.id, "C");
      const list = await getFamilyProfiles(testUser.id);
      expect(list.map((p) => p.id)).toEqual([a.id, b.id, c.id]);
      expect(b.sortOrder).toBeGreaterThan(a.sortOrder);
      expect(c.sortOrder).toBeGreaterThan(b.sortOrder);
    });

    it("returns 'limit' for the ninth profile and keeps the count at 8", async () => {
      for (let i = 0; i < MAX_FAMILY_PROFILES; i++) {
        await seedProfile(testUser.id, `P${i}`);
      }
      expect(await createFamilyProfile(testUser.id, input("Ninth"))).toBe(
        "limit",
      );
      expect(await countFamilyProfiles(testUser.id)).toBe(8);
      // Another user is unaffected by this user's cap.
      expect(await createFamilyProfile(otherUser.id, input("Fine"))).not.toBe(
        "limit",
      );
    });
  });

  describe("createFamilyProfileIn (the Coach's family card)", () => {
    it("creates inside the caller's transaction, under the same cap", async () => {
      const created = await createFamilyProfileIn(
        tx,
        testUser.id,
        input("Sam"),
      );
      expect(created).toMatchObject({ name: "Sam", userId: testUser.id });
      for (let i = 1; i < MAX_FAMILY_PROFILES; i++) {
        await createFamilyProfileIn(tx, testUser.id, input(`Kid ${i}`));
      }
      expect(
        await createFamilyProfileIn(tx, testUser.id, input("One too many")),
      ).toBe("limit");
      expect(await countFamilyProfiles(testUser.id)).toBe(MAX_FAMILY_PROFILES);
    });

    it("a profile it made is deleted through the caller's transaction too", async () => {
      const created = await createFamilyProfileIn(
        tx,
        testUser.id,
        input("Sam"),
      );
      if (created === "limit") throw new Error("unexpected limit");
      expect(await deleteFamilyProfile(created.id, otherUser.id, tx)).toBe(
        false,
      );
      expect(await deleteFamilyProfile(created.id, testUser.id, tx)).toBe(true);
      expect(await countFamilyProfiles(testUser.id)).toBe(0);
    });
  });

  describe("addFamilyAllergiesIn (the Coach's add-an-allergy card)", () => {
    it("added: appends the new allergies and returns them", async () => {
      const kid = await seedProfile(testUser.id);
      expect(
        await addFamilyAllergiesIn(tx, testUser.id, kid.id, [
          { name: "sesame", severity: "severe" },
        ]),
      ).toEqual([{ name: "sesame", severity: "severe" }]);
      expect((await getFamilyProfile(kid.id, testUser.id))?.allergies).toEqual([
        { name: "peanut", severity: "severe" },
        { name: "sesame", severity: "severe" },
      ]);
    });

    it("added: never changes one already there by name, and leaves it out", async () => {
      const kid = await seedProfile(testUser.id);
      expect(
        await addFamilyAllergiesIn(tx, testUser.id, kid.id, [
          { name: "peanut", severity: "mild" },
          { name: "fish", severity: "moderate" },
        ]),
      ).toEqual([{ name: "fish", severity: "moderate" }]);
      // A name stored in another case is the same allergy.
      expect(
        await addFamilyAllergiesIn(tx, testUser.id, kid.id, [
          { name: "PEANUT", severity: "mild" },
        ]),
      ).toEqual([]);
      expect((await getFamilyProfile(kid.id, testUser.id))?.allergies).toEqual([
        { name: "peanut", severity: "severe" },
        { name: "fish", severity: "moderate" },
      ]);
    });

    it("full: past the Family screen's per-profile limit, nothing written", async () => {
      const kid = await seedProfile(testUser.id);
      const many = Array.from({ length: FAMILY_ALLERGIES_MAX }, (_, i) => ({
        name: `extra ${i}`,
        severity: "mild" as const,
      }));
      expect(await addFamilyAllergiesIn(tx, testUser.id, kid.id, many)).toBe(
        "full",
      );
      expect((await getFamilyProfile(kid.id, testUser.id))?.allergies).toEqual([
        { name: "peanut", severity: "severe" },
      ]);
    });

    it("gone: no such profile for this user, nothing written", async () => {
      const kid = await seedProfile(testUser.id);
      expect(
        await addFamilyAllergiesIn(tx, otherUser.id, kid.id, [
          { name: "sesame", severity: "severe" },
        ]),
      ).toBe("gone");
      expect((await getFamilyProfile(kid.id, testUser.id))?.allergies).toEqual([
        { name: "peanut", severity: "severe" },
      ]);
      expect(
        await addFamilyAllergiesIn(tx, testUser.id, kid.id + 999, [
          { name: "sesame", severity: "severe" },
        ]),
      ).toBe("gone");
    });
  });

  describe("removeFamilyAllergiesIfUnchanged (undo of that card)", () => {
    const withAllergies = async (allergies: schema.Allergy[]) => {
      const kid = await seedProfile(testUser.id);
      await tx
        .update(schema.familyProfiles)
        .set({ allergies })
        .where(eq(schema.familyProfiles.id, kid.id));
      return kid;
    };

    it("removed: takes out each added entry still as saved, keeps the rest", async () => {
      const kid = await withAllergies([
        { name: "peanut", severity: "severe" },
        { name: "sesame", severity: "severe" },
        { name: "fish", severity: "mild" },
      ]);
      expect(
        await removeFamilyAllergiesIfUnchanged(tx, testUser.id, kid.id, [
          { name: "sesame", severity: "severe" },
          { name: "fish", severity: "moderate" },
        ]),
      ).toBe("removed");
      expect((await getFamilyProfile(kid.id, testUser.id))?.allergies).toEqual([
        { name: "peanut", severity: "severe" },
        { name: "fish", severity: "mild" },
      ]);
    });

    it("kept: nothing still as saved, row unchanged", async () => {
      const kid = await withAllergies([
        { name: "peanut", severity: "severe" },
        { name: "sesame", severity: "mild" },
      ]);
      expect(
        await removeFamilyAllergiesIfUnchanged(tx, testUser.id, kid.id, [
          { name: "sesame", severity: "severe" },
          { name: "fish", severity: "severe" },
        ]),
      ).toBe("kept");
      expect((await getFamilyProfile(kid.id, testUser.id))?.allergies).toEqual([
        { name: "peanut", severity: "severe" },
        { name: "sesame", severity: "mild" },
      ]);
    });

    it("gone: no such profile for this user, nothing written", async () => {
      const kid = await withAllergies([{ name: "sesame", severity: "severe" }]);
      expect(
        await removeFamilyAllergiesIfUnchanged(tx, otherUser.id, kid.id, [
          { name: "sesame", severity: "severe" },
        ]),
      ).toBe("gone");
      expect((await getFamilyProfile(kid.id, testUser.id))?.allergies).toEqual([
        { name: "sesame", severity: "severe" },
      ]);
    });
  });

  describe("getFamilyProfile", () => {
    it("returns the profile for its owner", async () => {
      const created = await seedProfile(testUser.id);
      const found = await getFamilyProfile(created.id, testUser.id);
      expect(found?.id).toBe(created.id);
    });

    it("returns undefined for the wrong user", async () => {
      const created = await seedProfile(testUser.id);
      expect(await getFamilyProfile(created.id, otherUser.id)).toBeUndefined();
    });
  });

  describe("updateFamilyProfile", () => {
    it("updates name, allergies and note for the owner", async () => {
      const created = await seedProfile(testUser.id);
      const updated = await updateFamilyProfile(created.id, testUser.id, {
        name: "Renamed",
        allergies: [],
        note: "no spice",
      });
      expect(updated).toMatchObject({
        id: created.id,
        name: "Renamed",
        allergies: [],
        note: "no spice",
      });
    });

    it("returns undefined and changes nothing for the wrong user", async () => {
      const created = await seedProfile(testUser.id, "Original");
      const result = await updateFamilyProfile(created.id, otherUser.id, {
        name: "Hijacked",
        allergies: [],
        note: "x",
      });
      expect(result).toBeUndefined();
      const after = await getFamilyProfile(created.id, testUser.id);
      expect(after?.name).toBe("Original");
      expect(after?.allergies).toHaveLength(1);
      expect(after?.note).toBeNull();
    });
  });

  describe("deleteFamilyProfile", () => {
    it("returns false and deletes nothing for the wrong user", async () => {
      const created = await seedProfile(testUser.id);
      expect(await deleteFamilyProfile(created.id, otherUser.id)).toBe(false);
      expect(await getFamilyProfile(created.id, testUser.id)).toBeDefined();
    });

    it("deletes the profile's meal and keeps a shared meal on the same day", async () => {
      const profile = await seedProfile(testUser.id);
      const recipeId = await seedRecipe(testUser.id);
      const base = {
        userId: testUser.id,
        recipeId,
        plannedDate: "2026-11-20",
        mealType: "dinner",
      };
      await tx.insert(schema.mealPlanItems).values({
        ...base,
        audience: "profile",
        familyProfileId: profile.id,
      });
      await tx
        .insert(schema.mealPlanItems)
        .values({ ...base, audience: "shared" });

      expect(await deleteFamilyProfile(profile.id, testUser.id)).toBe(true);
      expect(await getFamilyProfile(profile.id, testUser.id)).toBeUndefined();

      const meals = await tx
        .select()
        .from(schema.mealPlanItems)
        .where(eq(schema.mealPlanItems.userId, testUser.id));
      expect(meals.map((m) => m.audience)).toEqual(["shared"]);
    });
  });

  describe("meal audience constraints in the database", () => {
    it("rejects a profile meal that points at another user's profile", async () => {
      const theirs = await seedProfile(otherUser.id);
      const recipeId = await seedRecipe(testUser.id);
      await expect(
        tx.insert(schema.mealPlanItems).values({
          userId: testUser.id,
          recipeId,
          plannedDate: "2026-11-20",
          mealType: "dinner",
          audience: "profile",
          familyProfileId: theirs.id,
        }),
      ).rejects.toThrow();
    });

    it("rejects a shared meal that carries a profile id", async () => {
      const mine = await seedProfile(testUser.id);
      const recipeId = await seedRecipe(testUser.id);
      await expect(
        tx.insert(schema.mealPlanItems).values({
          userId: testUser.id,
          recipeId,
          plannedDate: "2026-11-20",
          mealType: "dinner",
          audience: "shared",
          familyProfileId: mine.id,
        }),
      ).rejects.toThrow();
    });

    it("rejects a profile meal without a profile id", async () => {
      const recipeId = await seedRecipe(testUser.id);
      await expect(
        tx.insert(schema.mealPlanItems).values({
          userId: testUser.id,
          recipeId,
          plannedDate: "2026-11-20",
          mealType: "dinner",
          audience: "profile",
          familyProfileId: null,
        }),
      ).rejects.toThrow();
    });
  });

  describe("clearFamilyHealthData", () => {
    it("empties allergies and note for this user's profiles only and keeps names", async () => {
      const a = await createFamilyProfile(
        testUser.id,
        input("Alice", { note: "n1" }),
      );
      const b = await createFamilyProfile(
        testUser.id,
        input("Bob", { note: "n2" }),
      );
      const theirs = await createFamilyProfile(
        otherUser.id,
        input("Carol", { note: "n3" }),
      );
      expect(a).not.toBe("limit");
      expect(b).not.toBe("limit");
      expect(theirs).not.toBe("limit");

      await clearFamilyHealthData(testUser.id, tx);

      const mine = await getFamilyProfiles(testUser.id);
      expect(mine.map((p) => p.name)).toEqual(["Alice", "Bob"]);
      for (const p of mine) {
        expect(p.allergies).toEqual([]);
        expect(p.note).toBeNull();
      }
      const [other] = await getFamilyProfiles(otherUser.id);
      expect(other.name).toBe("Carol");
      expect(other.allergies).toHaveLength(1);
      expect(other.note).toBe("n3");
    });
  });

  describe("data export", () => {
    it("contains the user's profiles and no one else's", async () => {
      const mine = await seedProfile(testUser.id, "Mine");
      await seedProfile(otherUser.id, "Theirs");
      const exported = await getUserDataExport(testUser.id);
      expect(exported.familyProfiles.map((p) => p.id)).toEqual([mine.id]);
    });
  });
});
