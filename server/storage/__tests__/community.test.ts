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
import type * as schema from "@shared/schema";
import {
  chatConversations,
  chatMessages,
  recipeDismissals,
  recipeGenerationLog,
  savedItems,
  users,
} from "@shared/schema";
import { eq, and } from "drizzle-orm";

// Mock the db import so the storage functions use our test transaction
vi.mock("../../db", () => ({
  get db() {
    return getTestTx();
  },
}));

// Import after mocking
const {
  getDailyRecipeGenerationCount,
  logRecipeGeneration,
  logRecipeGenerationWithLimitCheck,
  claimDailyAiCall,
  countDailyAiCalls,
  releaseDailyAiCall,
  getCommunityRecipes,
  createCommunityRecipe,
  createRecipeWithLimitCheck,
  updateRecipePublicStatus,
  getCommunityRecipe,
  getCommunityRecipeTitlesByIds,
  getFeaturedRecipes,
  deleteCommunityRecipe,
  getUserRecipes,
} = await import("../community");
const { dismissRecipe } = await import("../carousel");

let tx: NodePgDatabase<typeof schema>;
let testUser: schema.User;

/** Insert a community recipe with sensible defaults. */
async function createTestRecipe(
  userId: string,
  overrides: Record<string, unknown> = {},
) {
  const defaults = {
    authorId: userId,
    title: "Test Recipe",
    description: "Test description",
    // `test-` prefix: ensures global-teardown / cleanup-seed-recipes
    // catches any row that leaks past transaction rollback. See
    // `server/scripts/cleanup-seed-recipes-utils.ts`.
    normalizedProductName: "test-food",
    instructions: ["Mix and bake"],
    isPublic: true,
  };
  return createCommunityRecipe({ ...defaults, ...overrides });
}

describe("community storage", () => {
  beforeEach(async () => {
    tx = await setupTestTransaction();
    testUser = await createTestUser(tx);
  });

  afterEach(async () => {
    await rollbackTestTransaction();
  });

  afterAll(async () => {
    await closeTestPool();
  });

  // --------------------------------------------------------------------------
  // getDailyRecipeGenerationCount
  // --------------------------------------------------------------------------
  describe("getDailyRecipeGenerationCount", () => {
    it("returns 0 when no generations exist for the day", async () => {
      const count = await getDailyRecipeGenerationCount(
        testUser.id,
        new Date(),
      );
      expect(count).toBe(0);
    });

    it("returns correct count after logging generations", async () => {
      const recipe = await createTestRecipe(testUser.id);
      await logRecipeGeneration(testUser.id, recipe.id);
      await logRecipeGeneration(testUser.id, recipe.id);

      const count = await getDailyRecipeGenerationCount(
        testUser.id,
        new Date(),
      );
      expect(count).toBe(2);
    });

    it("does not count generations from a different day", async () => {
      const recipe = await createTestRecipe(testUser.id);
      await logRecipeGeneration(testUser.id, recipe.id);

      const yesterday = new Date();
      yesterday.setUTCDate(yesterday.getUTCDate() - 1);
      const count = await getDailyRecipeGenerationCount(testUser.id, yesterday);
      expect(count).toBe(0);
    });
  });

  // --------------------------------------------------------------------------
  // logRecipeGeneration
  // --------------------------------------------------------------------------
  describe("logRecipeGeneration", () => {
    it("inserts a generation log entry", async () => {
      const recipe = await createTestRecipe(testUser.id);
      await logRecipeGeneration(testUser.id, recipe.id);

      const count = await getDailyRecipeGenerationCount(
        testUser.id,
        new Date(),
      );
      expect(count).toBe(1);
    });
  });

  // claimDailyAiCall
  // --------------------------------------------------------------------------
  describe("claimDailyAiCall", () => {
    it("allows exactly `limit` claims, then refuses", async () => {
      expect(await claimDailyAiCall(testUser.id, "menuScan", 2)).toBe(true);
      expect(await claimDailyAiCall(testUser.id, "menuScan", 2)).toBe(true);
      expect(await claimDailyAiCall(testUser.id, "menuScan", 2)).toBe(false);
    });

    it("keeps each kind in its own bucket", async () => {
      expect(await claimDailyAiCall(testUser.id, "menuScan", 1)).toBe(true);
      // CONTROL: the other kind is untouched by the exhausted one.
      expect(await claimDailyAiCall(testUser.id, "frontLabel", 1)).toBe(true);
      expect(await claimDailyAiCall(testUser.id, "menuScan", 1)).toBe(false);
    });

    it("does not count another user's claims", async () => {
      const other = await createTestUser(tx);
      expect(await claimDailyAiCall(testUser.id, "menuScan", 1)).toBe(true);
      expect(await claimDailyAiCall(other.id, "menuScan", 1)).toBe(true);
    });

    it("never spends or consumes the recipe generation quota", async () => {
      await claimDailyAiCall(testUser.id, "menuScan", 5);
      expect(await getDailyRecipeGenerationCount(testUser.id, new Date())).toBe(
        0,
      );
      // CONTROL: a recipe generation still counts, and still caps at 1.
      expect(
        await logRecipeGenerationWithLimitCheck(testUser.id, 1, null),
      ).toBe(true);
      expect(
        await logRecipeGenerationWithLimitCheck(testUser.id, 1, null),
      ).toBe(false);
      expect(await claimDailyAiCall(testUser.id, "menuScan", 6)).toBe(true);
    });
  });

  describe("countDailyAiCalls", () => {
    it("counts today's claims of that kind only", async () => {
      await claimDailyAiCall(testUser.id, "realtimeVoiceMinute", 20);
      await claimDailyAiCall(testUser.id, "realtimeVoiceMinute", 20);
      await claimDailyAiCall(testUser.id, "menuScan", 5);
      expect(await countDailyAiCalls(testUser.id, "realtimeVoiceMinute")).toBe(
        2,
      );
      expect(await countDailyAiCalls(testUser.id, "menuScan")).toBe(1);
    });

    it("is zero with no claims, and does not count another user's", async () => {
      const other = await createTestUser(tx);
      await claimDailyAiCall(other.id, "realtimeVoiceMinute", 20);
      expect(await countDailyAiCalls(testUser.id, "realtimeVoiceMinute")).toBe(
        0,
      );
    });
  });

  // releaseDailyAiCall
  // --------------------------------------------------------------------------
  describe("releaseDailyAiCall", () => {
    it("gives back one claim, so the next claim fits under the cap", async () => {
      expect(await claimDailyAiCall(testUser.id, "coachBarcodeScan", 1)).toBe(
        true,
      );
      // CONTROL: the cap is spent before the release.
      expect(await claimDailyAiCall(testUser.id, "coachBarcodeScan", 1)).toBe(
        false,
      );
      await releaseDailyAiCall(testUser.id, "coachBarcodeScan");
      expect(await claimDailyAiCall(testUser.id, "coachBarcodeScan", 1)).toBe(
        true,
      );
    });

    it("gives back exactly one, and only of that user's kind", async () => {
      const other = await createTestUser(tx);
      await claimDailyAiCall(testUser.id, "coachBarcodeScan", 5);
      await claimDailyAiCall(testUser.id, "coachBarcodeScan", 5);
      await claimDailyAiCall(testUser.id, "coachLabelRead", 1);
      await claimDailyAiCall(other.id, "coachBarcodeScan", 1);
      await releaseDailyAiCall(testUser.id, "coachBarcodeScan");
      // One of the two barcode claims is left: a cap of 2 has one slot.
      expect(await claimDailyAiCall(testUser.id, "coachBarcodeScan", 2)).toBe(
        true,
      );
      expect(await claimDailyAiCall(testUser.id, "coachBarcodeScan", 2)).toBe(
        false,
      );
      expect(await claimDailyAiCall(testUser.id, "coachLabelRead", 1)).toBe(
        false,
      );
      expect(await claimDailyAiCall(other.id, "coachBarcodeScan", 1)).toBe(
        false,
      );
    });

    it("never touches the recipe generation quota", async () => {
      await logRecipeGenerationWithLimitCheck(testUser.id, 1, null);
      await releaseDailyAiCall(testUser.id, "coachBarcodeScan");
      expect(await getDailyRecipeGenerationCount(testUser.id, new Date())).toBe(
        1,
      );
    });
  });

  // --------------------------------------------------------------------------
  // One day boundary per user: the STORED users.timezone (never a caller tz)
  // --------------------------------------------------------------------------
  describe("quota day boundary = stored timezone", () => {
    // Pacific/Kiritimati is UTC+14. Rows are placed relative to that zone's
    // own local midnight so the test does not depend on the wall clock.
    async function setStoredTz(tz: string) {
      await tx
        .update(users)
        .set({ timezone: tz })
        .where(eq(users.id, testUser.id));
    }
    async function localMidnight(tz: string) {
      const { getDayBounds } = await import("../helpers");
      return getDayBounds(new Date(), tz).startOfDay;
    }

    it("treats a row from before local midnight as yesterday for a stored-tz user", async () => {
      await setStoredTz("Pacific/Kiritimati");
      const start = await localMidnight("Pacific/Kiritimati");
      // One row either side of local midnight: only the one after counts.
      // Bucketing in UTC instead gives a different count at any wall-clock time.
      await tx.insert(recipeGenerationLog).values([
        {
          userId: testUser.id,
          kind: "menuScan",
          generatedAt: new Date(start.getTime() - 60 * 1000),
        },
        {
          userId: testUser.id,
          kind: "menuScan",
          generatedAt: new Date(start.getTime() + 60 * 1000),
        },
      ]);
      expect(await claimDailyAiCall(testUser.id, "menuScan", 2)).toBe(true);
      // CONTROL: the claim just made is today, so the cap now holds.
      expect(await claimDailyAiCall(testUser.id, "menuScan", 2)).toBe(false);
    });

    it("uses UTC when no timezone is stored", async () => {
      const start = await localMidnight("UTC");
      await tx.insert(recipeGenerationLog).values({
        userId: testUser.id,
        kind: "menuScan",
        generatedAt: new Date(start.getTime() - 60 * 1000),
      });
      expect(await claimDailyAiCall(testUser.id, "menuScan", 1)).toBe(true);
      expect(await claimDailyAiCall(testUser.id, "menuScan", 1)).toBe(false);
    });

    it("early count and in-transaction check share the same bounds", async () => {
      await setStoredTz("Pacific/Kiritimati");
      const start = await localMidnight("Pacific/Kiritimati");
      await tx.insert(recipeGenerationLog).values([
        {
          userId: testUser.id,
          kind: "recipe",
          generatedAt: new Date(start.getTime() - 60 * 1000),
        },
        {
          userId: testUser.id,
          kind: "recipe",
          generatedAt: new Date(start.getTime() + 60 * 1000),
        },
      ]);
      expect(await getDailyRecipeGenerationCount(testUser.id, new Date())).toBe(
        1,
      );
      expect(
        await logRecipeGenerationWithLimitCheck(testUser.id, 1, null),
      ).toBe(false);
      expect(
        await logRecipeGenerationWithLimitCheck(testUser.id, 2, null),
      ).toBe(true);
    });
  });

  // --------------------------------------------------------------------------
  // getCommunityRecipes
  // --------------------------------------------------------------------------
  describe("getCommunityRecipes", () => {
    it("finds public recipes by exact barcode match", async () => {
      await createTestRecipe(testUser.id, {
        barcode: "1234567890",
        normalizedProductName: "test-granola bar",
      });

      const results = await getCommunityRecipes("1234567890", "something else");
      expect(results).toHaveLength(1);
      expect(results[0].barcode).toBe("1234567890");
    });

    it("finds public recipes by product name (no barcode)", async () => {
      await createTestRecipe(testUser.id, {
        normalizedProductName: "test-oat milk",
      });

      // ILIKE %oat milk% still matches "test-oat milk"
      const results = await getCommunityRecipes(null, "oat milk");
      expect(results).toHaveLength(1);
      expect(results[0].normalizedProductName).toBe("test-oat milk");
    });

    it("finds recipes by barcode OR name when barcode is provided", async () => {
      await createTestRecipe(testUser.id, {
        title: "By Barcode",
        barcode: "AAA111",
        normalizedProductName: "test-unrelated product",
      });
      await createTestRecipe(testUser.id, {
        title: "By Name",
        barcode: null,
        normalizedProductName: "test-chocolate chip cookies",
      });

      const results = await getCommunityRecipes("AAA111", "chocolate chip");
      expect(results).toHaveLength(2);
    });

    it("does not return private recipes", async () => {
      await createTestRecipe(testUser.id, {
        barcode: "PRIVATE1",
        normalizedProductName: "test-secret food",
        isPublic: false,
      });

      const results = await getCommunityRecipes("PRIVATE1", "secret food");
      expect(results).toHaveLength(0);
    });

    it("performs case-insensitive name matching", async () => {
      await createTestRecipe(testUser.id, {
        normalizedProductName: "test-Peanut Butter",
      });

      const results = await getCommunityRecipes(null, "peanut butter");
      expect(results).toHaveLength(1);
    });
  });

  // --------------------------------------------------------------------------
  // createCommunityRecipe
  // --------------------------------------------------------------------------
  describe("createCommunityRecipe", () => {
    it("creates a recipe and returns it with an id", async () => {
      const recipe = await createCommunityRecipe({
        authorId: testUser.id,
        title: "My New Recipe",
        description: "Delicious",
        normalizedProductName: "test-pasta",
        instructions: ["Boil then serve"],
        isPublic: true,
        dietTags: ["vegan"],
      });

      expect(recipe.id).toBeDefined();
      expect(recipe.title).toBe("My New Recipe");
      expect(recipe.authorId).toBe(testUser.id);
      expect(recipe.normalizedProductName).toBe("test-pasta");
      expect(recipe.dietTags).toEqual(["vegan"]);
      expect(recipe.createdAt).toBeInstanceOf(Date);
    });
  });

  describe("createCommunityRecipe diet conflicts", () => {
    it("stores the derived diet conflicts beside allergens", async () => {
      const recipe = await createTestRecipe(testUser.id, {
        ingredients: [{ name: "lard", quantity: "1", unit: "tbsp" }],
      });
      expect(recipe.dietConflicts).toEqual(["animal_derived"]);
    });

    it("stores null diet conflicts for a recipe with no ingredients", async () => {
      const recipe = await createTestRecipe(testUser.id);
      expect(recipe.dietConflicts).toBeNull();
    });

    it("stores them on the limit-checked create path too", async () => {
      const recipe = await createRecipeWithLimitCheck(testUser.id, 3, {
        authorId: testUser.id,
        title: "Gelatin Dessert",
        normalizedProductName: "test-gelatin",
        instructions: ["Set in the fridge"],
        isPublic: false,
        ingredients: [{ name: "gelatine leaves", quantity: "4", unit: "" }],
      });
      expect(recipe!.dietConflicts).toEqual(["animal_derived"]);
    });
  });

  describe("spice level", () => {
    it("stores the AI-set level on the limit-checked create path", async () => {
      const recipe = await createRecipeWithLimitCheck(testUser.id, 3, {
        authorId: testUser.id,
        title: "Fiery Curry",
        normalizedProductName: "test-fiery-curry",
        instructions: ["Simmer"],
        isPublic: false,
        spiceLevel: "hot",
      });
      expect(recipe!.spiceLevel).toBe("hot");
    });

    it("stays null when no level was set (imports, manual entry)", async () => {
      const recipe = await createTestRecipe(testUser.id);
      expect(recipe.spiceLevel).toBeNull();
    });
  });

  // --------------------------------------------------------------------------
  // createRecipeWithLimitCheck
  // --------------------------------------------------------------------------
  describe("createRecipeWithLimitCheck", () => {
    it("creates a recipe when under the daily limit", async () => {
      const recipe = await createRecipeWithLimitCheck(testUser.id, 3, {
        authorId: testUser.id,
        title: "My Generated Recipe",
        normalizedProductName: "test-generated",
        instructions: ["Mix and bake"],
        isPublic: false,
      });
      expect(recipe).not.toBeNull();
      expect(recipe!.title).toBe("My Generated Recipe");
    });

    it("returns null when the daily limit has been reached", async () => {
      await createRecipeWithLimitCheck(testUser.id, 1, {
        authorId: testUser.id,
        title: "First",
        normalizedProductName: "test-first",
        instructions: ["Step"],
        isPublic: false,
      });
      const second = await createRecipeWithLimitCheck(testUser.id, 1, {
        authorId: testUser.id,
        title: "Second",
        normalizedProductName: "test-second",
        instructions: ["Step"],
        isPublic: false,
      });
      expect(second).toBeNull();
    });

    it("normalizes the title before persisting", async () => {
      const recipe = await createRecipeWithLimitCheck(testUser.id, 3, {
        authorId: testUser.id,
        title: "chicken parmesan",
        normalizedProductName: "test-chicken",
        instructions: ["Mix and bake"],
        isPublic: false,
      });
      expect(recipe!.title).toBe("Chicken Parmesan");
    });

    it("preserves a freeform (non-numeric) ingredient quantity unchanged", async () => {
      const recipe = await createRecipeWithLimitCheck(testUser.id, 3, {
        authorId: testUser.id,
        title: "Soup",
        normalizedProductName: "test-soup",
        instructions: ["Simmer"],
        isPublic: false,
        ingredients: [{ name: "salt", quantity: "a pinch", unit: "" }],
      });
      expect(recipe!.ingredients).toEqual([
        { name: "Salt", quantity: "a pinch", unit: "" },
      ]);
    });

    it("preserves an unmapped difficulty verbatim instead of discarding it", async () => {
      const recipe = await createRecipeWithLimitCheck(testUser.id, 3, {
        authorId: testUser.id,
        title: "Odd Difficulty Recipe",
        normalizedProductName: "test-odd-difficulty",
        instructions: ["Step"],
        isPublic: false,
        difficulty: "Challenging",
      });
      expect(recipe!.difficulty).toBe("Challenging");
    });
  });

  // --------------------------------------------------------------------------
  // updateRecipePublicStatus
  // --------------------------------------------------------------------------
  describe("updateRecipePublicStatus", () => {
    it("updates the public status for the recipe author", async () => {
      const recipe = await createTestRecipe(testUser.id, { isPublic: true });

      const updated = await updateRecipePublicStatus(
        recipe.id,
        testUser.id,
        false,
      );
      expect(updated).toMatchObject({ isPublic: false });
    });

    it("returns undefined when a different user tries to update (IDOR)", async () => {
      const otherUser = await createTestUser(tx);
      const recipe = await createTestRecipe(testUser.id, { isPublic: true });

      const result = await updateRecipePublicStatus(
        recipe.id,
        otherUser.id,
        false,
      );
      expect(result).toBeUndefined();

      // Original recipe should remain unchanged
      const original = await getCommunityRecipe(recipe.id, testUser.id);
      expect(original!.isPublic).toBe(true);
    });
  });

  // --------------------------------------------------------------------------
  // getCommunityRecipe
  // --------------------------------------------------------------------------
  describe("getCommunityRecipe", () => {
    it("returns a public recipe to any user", async () => {
      const otherUser = await createTestUser(tx);
      const created = await createTestRecipe(testUser.id, {
        title: "Find Me",
        isPublic: true,
      });

      const found = await getCommunityRecipe(created.id, otherUser.id);
      expect(found).toBeDefined();
      expect(found!.title).toBe("Find Me");
    });

    it("returns a private recipe to its owner", async () => {
      const created = await createTestRecipe(testUser.id, {
        title: "My Private Recipe",
        isPublic: false,
      });

      const found = await getCommunityRecipe(created.id, testUser.id);
      expect(found).toBeDefined();
      expect(found!.title).toBe("My Private Recipe");
    });

    it("returns undefined for a private recipe the user does not own (no existence leak)", async () => {
      const otherUser = await createTestUser(tx);
      const created = await createTestRecipe(testUser.id, {
        title: "Secret Recipe",
        isPublic: false,
      });

      const found = await getCommunityRecipe(created.id, otherUser.id);
      expect(found).toBeUndefined();
    });

    it("returns undefined when recipe does not exist", async () => {
      const found = await getCommunityRecipe(999999, testUser.id);
      expect(found).toBeUndefined();
    });
  });

  // --------------------------------------------------------------------------
  // getCommunityRecipeTitlesByIds
  // --------------------------------------------------------------------------
  describe("getCommunityRecipeTitlesByIds", () => {
    it("returns an empty map for an empty id list", async () => {
      const titles = await getCommunityRecipeTitlesByIds([], testUser.id);
      expect(titles.size).toBe(0);
    });

    it("resolves titles for ids the user has dismissed", async () => {
      const a = await createTestRecipe(testUser.id, { title: "Recipe A" });
      const b = await createTestRecipe(testUser.id, { title: "Recipe B" });
      await dismissRecipe(testUser.id, a.id);
      await dismissRecipe(testUser.id, b.id);

      const titles = await getCommunityRecipeTitlesByIds(
        [a.id, b.id],
        testUser.id,
      );
      expect(titles.get(a.id)).toBe("Recipe A");
      expect(titles.get(b.id)).toBe("Recipe B");
    });

    it("still resolves the title of a dismissed recipe that is now private", async () => {
      // A recipe public when dismissed but later made private must still
      // resolve its title, or the dismissed-recipe prompt context silently
      // loses entries and the LLM re-suggests it.
      const recipe = await createTestRecipe(testUser.id, {
        title: "Now Private",
        isPublic: false,
      });
      await dismissRecipe(testUser.id, recipe.id);

      const titles = await getCommunityRecipeTitlesByIds(
        [recipe.id],
        testUser.id,
      );
      expect(titles.get(recipe.id)).toBe("Now Private");
    });

    it("does not resolve titles for ids the user has not dismissed (IDOR)", async () => {
      // Another user's private recipe — never dismissed by testUser. Even
      // though the id is passed in, the dismissal join scopes the result so
      // its title is not leaked.
      const otherUser = await createTestUser(tx);
      const recipe = await createTestRecipe(otherUser.id, {
        title: "Not Mine",
        isPublic: false,
      });
      await dismissRecipe(otherUser.id, recipe.id);

      const titles = await getCommunityRecipeTitlesByIds(
        [recipe.id],
        testUser.id,
      );
      expect(titles.has(recipe.id)).toBe(false);
    });
  });

  // --------------------------------------------------------------------------
  // getFeaturedRecipes
  // --------------------------------------------------------------------------
  describe("getFeaturedRecipes", () => {
    it("returns only public recipes", async () => {
      await createTestRecipe(testUser.id, {
        title: "PublicTestUnique",
        isPublic: true,
      });
      await createTestRecipe(testUser.id, {
        title: "PrivateTestUnique",
        isPublic: false,
      });

      // Use a large limit to get all
      const featured = await getFeaturedRecipes(1000, 0);
      // Our public recipe should be included exactly once
      expect(
        featured.filter((r) => r.title === "PublicTestUnique"),
      ).toHaveLength(1);
      // Our private recipe should not be included
      expect(
        featured.filter((r) => r.title === "PrivateTestUnique"),
      ).toHaveLength(0);
      // All returned recipes should be public (verified by query's where clause)
      // Column projection: instructions JSONB must be excluded (heavy, not needed for display)
      expect(featured[0]).not.toHaveProperty("instructions");
    });

    it("respects limit parameter", async () => {
      // Create 3 public recipes
      for (let i = 0; i < 3; i++) {
        await createTestRecipe(testUser.id, {
          title: `LimitTest_${i}`,
          isPublic: true,
        });
      }

      const limited = await getFeaturedRecipes(2, 0);
      expect(limited).toHaveLength(2);

      // Get all (with large limit) and verify more exist
      const all = await getFeaturedRecipes(1000, 0);
      expect(all.length).toBeGreaterThan(2);
    });
  });

  // --------------------------------------------------------------------------
  // deleteCommunityRecipe
  // --------------------------------------------------------------------------
  describe("deleteCommunityRecipe", () => {
    it("deletes a recipe owned by the user and returns true", async () => {
      const recipe = await createTestRecipe(testUser.id);

      const deleted = await deleteCommunityRecipe(recipe.id, testUser.id);
      expect(deleted).toBe(true);

      const found = await getCommunityRecipe(recipe.id, testUser.id);
      expect(found).toBeUndefined();
    });

    it("returns false when another user tries to delete (IDOR)", async () => {
      const otherUser = await createTestUser(tx);
      const recipe = await createTestRecipe(testUser.id);

      const deleted = await deleteCommunityRecipe(recipe.id, otherUser.id);
      expect(deleted).toBe(false);

      // Recipe should still exist
      const found = await getCommunityRecipe(recipe.id, testUser.id);
      expect(found).toBeDefined();
    });

    it("returns false when recipe does not exist", async () => {
      const deleted = await deleteCommunityRecipe(999999, testUser.id);
      expect(deleted).toBe(false);
    });

    it("cleans up recipeDismissals rows on delete", async () => {
      const otherUser = await createTestUser(tx);
      const recipe = await createTestRecipe(testUser.id);

      // Both users dismiss the recipe
      await dismissRecipe(testUser.id, recipe.id);
      await dismissRecipe(otherUser.id, recipe.id);

      const deleted = await deleteCommunityRecipe(recipe.id, testUser.id);
      expect(deleted).toBe(true);

      // No orphaned dismissal rows should remain for this recipe
      const remaining = await tx
        .select()
        .from(recipeDismissals)
        .where(
          and(
            eq(recipeDismissals.recipeIdentifier, String(recipe.id)),
            eq(recipeDismissals.source, "community"),
          ),
        );
      expect(remaining).toHaveLength(0);
    });

    it("removes the Saved Items row linked to the deleted recipe", async () => {
      const recipe = await createTestRecipe(testUser.id);
      await tx.insert(savedItems).values([
        {
          userId: testUser.id,
          type: "recipe",
          title: recipe.title,
          recipeId: recipe.id,
          recipeType: "community",
        },
        // Same id, other recipe type: a different recipe — must survive.
        {
          userId: testUser.id,
          type: "recipe",
          title: "Meal-plan twin",
          recipeId: recipe.id,
          recipeType: "mealPlan",
        },
      ]);

      await deleteCommunityRecipe(recipe.id, testUser.id);

      const left = await tx
        .select({ recipeType: savedItems.recipeType })
        .from(savedItems)
        .where(eq(savedItems.recipeId, recipe.id));
      expect(left).toEqual([{ recipeType: "mealPlan" }]);
    });

    it("takes the saved mark off the chat message it came from", async () => {
      const [conversation] = await tx
        .insert(chatConversations)
        .values({ userId: testUser.id, title: "Soup" })
        .returning();
      const message = async (savedRecipeId: number) => {
        const [row] = await tx
          .insert(chatMessages)
          .values({
            conversationId: conversation.id,
            role: "assistant",
            content: "Here you go",
            metadata: { allergenWarning: null, savedRecipeId },
          })
          .returning();
        return row;
      };
      const source = await message(0);
      const recipe = await createTestRecipe(testUser.id, {
        sourceMessageId: source.id,
      });
      await tx
        .update(chatMessages)
        .set({ metadata: { allergenWarning: null, savedRecipeId: recipe.id } })
        .where(eq(chatMessages.id, source.id));
      const other = await message(recipe.id + 1);

      await deleteCommunityRecipe(recipe.id, testUser.id);

      const metadataOf = async (id: number) =>
        (await tx.select().from(chatMessages).where(eq(chatMessages.id, id)))[0]
          .metadata;
      expect(await metadataOf(source.id)).toEqual({ allergenWarning: null });
      expect(await metadataOf(other.id)).toEqual({
        allergenWarning: null,
        savedRecipeId: recipe.id + 1,
      });
    });
  });

  // --------------------------------------------------------------------------
  // getUserRecipes
  // --------------------------------------------------------------------------
  describe("getUserRecipes", () => {
    it("returns items and total count for the user", async () => {
      await createTestRecipe(testUser.id, { title: "A" });
      await createTestRecipe(testUser.id, { title: "B" });
      await createTestRecipe(testUser.id, { title: "C" });

      const { items, total } = await getUserRecipes(testUser.id);
      expect(items).toHaveLength(3);
      expect(total).toBe(3);
    });

    it("does not include recipes from other users", async () => {
      const otherUser = await createTestUser(tx);
      await createTestRecipe(testUser.id, { title: "Mine" });
      await createTestRecipe(otherUser.id, { title: "Theirs" });

      const { items, total } = await getUserRecipes(testUser.id);
      expect(items).toHaveLength(1);
      expect(total).toBe(1);
      expect(items[0].title).toBe("Mine");
    });

    it("respects limit and offset and reports correct total", async () => {
      for (let i = 0; i < 5; i++) {
        await createTestRecipe(testUser.id, { title: `Recipe ${i}` });
      }

      const { items, total } = await getUserRecipes(testUser.id, 2, 0);
      expect(items).toHaveLength(2);
      expect(total).toBe(5);

      const page2 = await getUserRecipes(testUser.id, 2, 2);
      expect(page2.items).toHaveLength(2);
      expect(page2.total).toBe(5);
    });
  });
});
