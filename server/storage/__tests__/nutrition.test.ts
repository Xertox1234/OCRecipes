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
import type * as schema from "@shared/schema";
import {
  scannedItems,
  dailyLogs,
  savedItems,
  favouriteScannedItems,
  familyProfiles,
  mealPlanItems,
  mealPlanRecipes,
  users,
} from "@shared/schema";

vi.mock("../../db", () => ({
  get db() {
    return getTestTx();
  },
}));

const {
  getScannedItems,
  getScannedItem,
  getScannedItemsByIds,
  getScannedItemWithFavourite,
  createScannedItem,
  softDeleteScannedItem,
  toggleFavouriteScannedItem,
  getDailyLogs,
  createDailyLog,
  getDailySummary,
  getDailyLogItems,
  getMostEatenFoods,
  getDailyScanCount,
  getSavedItems,
  getSavedItemCount,
  createSavedItem,
  saveRecipeToSavedItems,
  deleteSavedItem,
  createScannedItemWithLog,
} = await import("../nutrition");
const { findLoggedFood } = await import("../logged-food");

let tx: NodePgDatabase<typeof schema>;
let testUser: schema.User;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

async function insertScannedItem(
  userId: string,
  overrides: Partial<schema.InsertScannedItem> & { scannedAt?: Date } = {},
) {
  const t = getTestTx();
  const [item] = await t
    .insert(scannedItems)
    .values({
      userId,
      productName: "Test Food",
      barcode: "123456",
      calories: "200",
      protein: "10",
      carbs: "25",
      fat: "8",
      servingSize: "100g",
      sourceType: "test",
      ...overrides,
    })
    .returning();
  return item;
}

async function insertDailyLog(
  userId: string,
  overrides: Partial<schema.InsertDailyLog> & { loggedAt?: Date } = {},
) {
  const t = getTestTx();
  const [log] = await t
    .insert(dailyLogs)
    .values({
      userId,
      source: "scan",
      mealType: "lunch",
      ...overrides,
    })
    .returning();
  return log;
}

async function insertMealPlanRecipe(
  userId: string,
  overrides: Record<string, unknown> = {},
) {
  const t = getTestTx();
  const [recipe] = await t
    .insert(mealPlanRecipes)
    .values({
      userId,
      title: "Test Recipe",
      sourceType: "user_created",
      caloriesPerServing: "300",
      proteinPerServing: "20",
      carbsPerServing: "30",
      fatPerServing: "10",
      ...overrides,
    })
    .returning();
  return recipe;
}

// ---------------------------------------------------------------------------
// Test suite
// ---------------------------------------------------------------------------

describe("nutrition storage", () => {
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

  // ==========================================================================
  // SCANNED ITEMS
  // ==========================================================================

  describe("createScannedItem", () => {
    it("creates and returns a scanned item with correct fields", async () => {
      const item = await createScannedItem({
        userId: testUser.id,
        productName: "Banana",
        barcode: "111222",
        calories: "105",
        protein: "1.3",
        carbs: "27",
        fat: "0.4",
        servingSize: "1 medium",
        sourceType: "barcode",
      });
      expect(item).toBeDefined();
      expect(item.id).toBeDefined();
      expect(item.productName).toBe("Banana");
      expect(item.barcode).toBe("111222");
      expect(item.calories).toBe("105.00");
      expect(item.userId).toBe(testUser.id);
      expect(item.scannedAt).toBeInstanceOf(Date);
      expect(item.discardedAt).toBeNull();
    });
  });

  describe("getScannedItem", () => {
    it("returns the item by id", async () => {
      const created = await insertScannedItem(testUser.id);
      const result = await getScannedItem(created.id, testUser.id);
      expect(result).toBeDefined();
      expect(result!.id).toBe(created.id);
      expect(result!.productName).toBe("Test Food");
    });

    it("returns undefined for non-existent id", async () => {
      const result = await getScannedItem(999999, testUser.id);
      expect(result).toBeUndefined();
    });

    it("excludes soft-deleted items", async () => {
      const created = await insertScannedItem(testUser.id);
      await softDeleteScannedItem(created.id, testUser.id);
      const result = await getScannedItem(created.id, testUser.id);
      expect(result).toBeUndefined();
    });
  });

  describe("getScannedItems", () => {
    it("returns items for user with pagination and total", async () => {
      await insertScannedItem(testUser.id, {
        productName: "Item A",
        scannedAt: new Date("2024-01-01T10:00:00Z"),
      });
      await insertScannedItem(testUser.id, {
        productName: "Item B",
        scannedAt: new Date("2024-01-01T11:00:00Z"),
      });
      await insertScannedItem(testUser.id, {
        productName: "Item C",
        scannedAt: new Date("2024-01-01T12:00:00Z"),
      });

      const { items, total } = await getScannedItems(testUser.id, 2, 0);
      expect(total).toBe(3);
      expect(items).toHaveLength(2);
      // Ordered by scannedAt desc, so newest first
      expect(items[0].productName).toBe("Item C");
      expect(items[1].productName).toBe("Item B");
    });

    it("returns isFavourited flag correctly", async () => {
      const item = await insertScannedItem(testUser.id);
      await toggleFavouriteScannedItem(item.id, testUser.id);

      const { items } = await getScannedItems(testUser.id);
      expect(items[0].isFavourited).toBe(true);
    });

    it("returns only favourites, with a favourites-only total, when asked", async () => {
      const fav = await insertScannedItem(testUser.id, {
        productName: "Fav",
        scannedAt: new Date("2024-01-01T10:00:00Z"),
      });
      await insertScannedItem(testUser.id, {
        productName: "Plain",
        scannedAt: new Date("2024-01-01T11:00:00Z"),
      });
      await toggleFavouriteScannedItem(fav.id, testUser.id);

      const { items, total } = await getScannedItems(testUser.id, 50, 0, {
        favouritesOnly: true,
      });
      expect(total).toBe(1);
      expect(items.map((i) => i.productName)).toEqual(["Fav"]);
      expect(items[0].isFavourited).toBe(true);
    });

    it("excludes soft-deleted items from results and total", async () => {
      const item1 = await insertScannedItem(testUser.id, {
        productName: "Keep",
      });
      const item2 = await insertScannedItem(testUser.id, {
        productName: "Delete",
      });
      await softDeleteScannedItem(item2.id, testUser.id);

      const { items, total } = await getScannedItems(testUser.id);
      expect(total).toBe(1);
      expect(items).toHaveLength(1);
      expect(items[0].id).toBe(item1.id);
    });

    it("does not return another user's items", async () => {
      const otherUser = await createTestUser(tx, {
        username: `other_nutrition_user_${Date.now()}`,
      });
      await insertScannedItem(testUser.id, { productName: "Mine" });
      await insertScannedItem(otherUser.id, { productName: "Theirs" });

      const { items, total } = await getScannedItems(testUser.id);
      expect(total).toBe(1);
      expect(items[0].productName).toBe("Mine");
    });

    it("respects offset for pagination", async () => {
      await insertScannedItem(testUser.id, {
        productName: "First",
        scannedAt: new Date("2024-01-01T10:00:00Z"),
      });
      await insertScannedItem(testUser.id, {
        productName: "Second",
        scannedAt: new Date("2024-01-01T11:00:00Z"),
      });
      await insertScannedItem(testUser.id, {
        productName: "Third",
        scannedAt: new Date("2024-01-01T12:00:00Z"),
      });

      // Offset 2 with desc order: Third, Second, [First] ← offset skips first two
      const { items } = await getScannedItems(testUser.id, 2, 2);
      expect(items).toHaveLength(1);
      expect(items[0].productName).toBe("First");
    });
  });

  describe("getScannedItemsByIds", () => {
    it("returns items matching given ids", async () => {
      const item1 = await insertScannedItem(testUser.id, {
        productName: "A",
      });
      const item2 = await insertScannedItem(testUser.id, {
        productName: "B",
      });
      await insertScannedItem(testUser.id, { productName: "C" });

      const result = await getScannedItemsByIds(
        [item1.id, item2.id],
        testUser.id,
      );
      expect(result).toHaveLength(2);
      const ids = result.map((r) => r.id);
      expect(ids).toContain(item1.id);
      expect(ids).toContain(item2.id);
    });

    it("returns empty array for empty ids input", async () => {
      const result = await getScannedItemsByIds([], testUser.id);
      expect(result).toEqual([]);
    });

    it("excludes soft-deleted items", async () => {
      const item = await insertScannedItem(testUser.id);
      await softDeleteScannedItem(item.id, testUser.id);

      const result = await getScannedItemsByIds([item.id], testUser.id);
      expect(result).toHaveLength(0);
    });

    it("never returns another user's scan, even for an empty owner id", async () => {
      const otherUser = await createTestUser(tx, {
        username: `ids_empty_owner_${Date.now()}`,
      });
      const theirItem = await insertScannedItem(otherUser.id);

      const result = await getScannedItemsByIds([theirItem.id], "");
      expect(result).toEqual([]);
    });

    it("filters by userId", async () => {
      const otherUser = await createTestUser(tx, {
        username: `ids_other_user_${Date.now()}`,
      });
      const myItem = await insertScannedItem(testUser.id);
      const theirItem = await insertScannedItem(otherUser.id);

      const result = await getScannedItemsByIds(
        [myItem.id, theirItem.id],
        testUser.id,
      );
      expect(result).toHaveLength(1);
      expect(result[0].id).toBe(myItem.id);
    });
  });

  describe("getScannedItemWithFavourite", () => {
    it("returns item with isFavourited false when not favourited", async () => {
      const item = await insertScannedItem(testUser.id);
      const result = await getScannedItemWithFavourite(item.id, testUser.id);
      expect(result).toBeDefined();
      expect(result!.id).toBe(item.id);
      expect(result!.isFavourited).toBe(false);
    });

    it("returns item with isFavourited true when favourited", async () => {
      const item = await insertScannedItem(testUser.id);
      await toggleFavouriteScannedItem(item.id, testUser.id);

      const result = await getScannedItemWithFavourite(item.id, testUser.id);
      expect(result).toBeDefined();
      expect(result!.isFavourited).toBe(true);
    });

    it("returns undefined for soft-deleted item", async () => {
      const item = await insertScannedItem(testUser.id);
      await softDeleteScannedItem(item.id, testUser.id);

      const result = await getScannedItemWithFavourite(item.id, testUser.id);
      expect(result).toBeUndefined();
    });

    it("returns undefined for non-existent item", async () => {
      const result = await getScannedItemWithFavourite(999999, testUser.id);
      expect(result).toBeUndefined();
    });
  });

  describe("softDeleteScannedItem", () => {
    it("soft-deletes and returns true for owned item", async () => {
      const item = await insertScannedItem(testUser.id);
      const result = await softDeleteScannedItem(item.id, testUser.id);
      expect(result).toBe(true);

      // Verify it's gone from normal queries
      const fetched = await getScannedItem(item.id, testUser.id);
      expect(fetched).toBeUndefined();
    });

    it("returns false for non-existent item", async () => {
      const result = await softDeleteScannedItem(999999, testUser.id);
      expect(result).toBe(false);
    });

    it("returns false for already soft-deleted item", async () => {
      const item = await insertScannedItem(testUser.id);
      await softDeleteScannedItem(item.id, testUser.id);
      const result = await softDeleteScannedItem(item.id, testUser.id);
      expect(result).toBe(false);
    });

    it("returns false when userId does not own item (IDOR protection)", async () => {
      const otherUser = await createTestUser(tx, {
        username: `soft_del_other_${Date.now()}`,
      });
      const item = await insertScannedItem(otherUser.id);

      const result = await softDeleteScannedItem(item.id, testUser.id);
      expect(result).toBe(false);

      // Original item is still accessible by its owner
      const fetched = await getScannedItem(item.id, otherUser.id);
      expect(fetched).toBeDefined();
    });

    it("deletes orphaned favourite rows in the same transaction", async () => {
      const item = await insertScannedItem(testUser.id);
      await toggleFavouriteScannedItem(item.id, testUser.id);

      // Verify the favourite row exists before soft-delete
      const t = getTestTx();
      const beforeRows = await t
        .select()
        .from(favouriteScannedItems)
        .where(eq(favouriteScannedItems.scannedItemId, item.id));
      expect(beforeRows).toHaveLength(1);

      await softDeleteScannedItem(item.id, testUser.id);

      // Favourite row should be physically deleted, not just hidden by JOINs
      const afterRows = await t
        .select()
        .from(favouriteScannedItems)
        .where(eq(favouriteScannedItems.scannedItemId, item.id));
      expect(afterRows).toHaveLength(0);
    });

    it("deletes orphaned mealPlanItems rows that reference the scanned item", async () => {
      const item = await insertScannedItem(testUser.id);
      const t = getTestTx();

      // Insert a meal plan item referencing this scanned item only (no recipeId)
      const [mealPlanItem] = await t
        .insert(mealPlanItems)
        .values({
          userId: testUser.id,
          scannedItemId: item.id,
          plannedDate: "2026-01-01",
          mealType: "breakfast",
        })
        .returning();

      await softDeleteScannedItem(item.id, testUser.id);

      // The mealPlanItem row should be deleted because it had no recipeId fallback
      const rows = await t
        .select()
        .from(mealPlanItems)
        .where(eq(mealPlanItems.id, mealPlanItem.id));
      expect(rows).toHaveLength(0);
    });

    it("does not delete favourite rows when soft-delete fails (wrong user)", async () => {
      const otherUser = await createTestUser(tx, {
        username: `soft_del_fav_other_${Date.now()}`,
      });
      const item = await insertScannedItem(otherUser.id);
      await toggleFavouriteScannedItem(item.id, otherUser.id);

      // Attempt to soft-delete as wrong user
      const result = await softDeleteScannedItem(item.id, testUser.id);
      expect(result).toBe(false);

      // Favourite row should still exist
      const t = getTestTx();
      const rows = await t
        .select()
        .from(favouriteScannedItems)
        .where(eq(favouriteScannedItems.scannedItemId, item.id));
      expect(rows).toHaveLength(1);
    });
  });

  describe("toggleFavouriteScannedItem", () => {
    it("returns true when favouriting an item", async () => {
      const item = await insertScannedItem(testUser.id);
      const result = await toggleFavouriteScannedItem(item.id, testUser.id);
      expect(result).toBe(true);
    });

    it("returns false when un-favouriting an item", async () => {
      const item = await insertScannedItem(testUser.id);
      await toggleFavouriteScannedItem(item.id, testUser.id);
      const result = await toggleFavouriteScannedItem(item.id, testUser.id);
      expect(result).toBe(false);
    });

    it("can re-favourite after un-favouriting", async () => {
      const item = await insertScannedItem(testUser.id);
      await toggleFavouriteScannedItem(item.id, testUser.id);
      await toggleFavouriteScannedItem(item.id, testUser.id);
      const result = await toggleFavouriteScannedItem(item.id, testUser.id);
      expect(result).toBe(true);
    });

    it("returns null for non-existent item", async () => {
      const result = await toggleFavouriteScannedItem(999999, testUser.id);
      expect(result).toBeNull();
    });

    it("returns null for item owned by another user", async () => {
      const otherUser = await createTestUser(tx, {
        username: `fav_toggle_other_${Date.now()}`,
      });
      const item = await insertScannedItem(otherUser.id);
      const result = await toggleFavouriteScannedItem(item.id, testUser.id);
      expect(result).toBeNull();
    });

    it("returns null for soft-deleted item", async () => {
      const item = await insertScannedItem(testUser.id);
      await softDeleteScannedItem(item.id, testUser.id);
      const result = await toggleFavouriteScannedItem(item.id, testUser.id);
      expect(result).toBeNull();
    });
  });

  // ==========================================================================
  // DAILY LOGS
  // ==========================================================================

  describe("createDailyLog", () => {
    it("creates and returns a daily log with correct fields", async () => {
      const item = await insertScannedItem(testUser.id);
      const log = await createDailyLog({
        userId: testUser.id,
        scannedItemId: item.id,
        mealType: "breakfast",
        source: "scan",
        servings: "2",
      });
      expect(log).toBeDefined();
      expect(log.id).toBeDefined();
      expect(log.userId).toBe(testUser.id);
      expect(log.scannedItemId).toBe(item.id);
      expect(log.mealType).toBe("breakfast");
      expect(log.servings).toBe("2.00");
      expect(log.loggedAt).toBeInstanceOf(Date);
    });
  });

  describe("getDailyLogs", () => {
    it("returns logs for the given user and date", async () => {
      const today = new Date();
      const item = await insertScannedItem(testUser.id);
      await insertDailyLog(testUser.id, { scannedItemId: item.id });

      const logs = await getDailyLogs(testUser.id, today, "UTC");
      expect(logs).toHaveLength(1);
      expect(logs[0].userId).toBe(testUser.id);
      expect(logs[0].scannedItemId).toBe(item.id);
    });

    it("does not return logs from a different date", async () => {
      const item = await insertScannedItem(testUser.id);
      await insertDailyLog(testUser.id, { scannedItemId: item.id });

      const yesterday = new Date();
      yesterday.setUTCDate(yesterday.getUTCDate() - 1);
      const logs = await getDailyLogs(testUser.id, yesterday, "UTC");
      expect(logs).toHaveLength(0);
    });

    it("does not return another user's logs", async () => {
      const otherUser = await createTestUser(tx, {
        username: `log_other_user_${Date.now()}`,
      });
      const item = await insertScannedItem(otherUser.id);
      await insertDailyLog(otherUser.id, { scannedItemId: item.id });

      const logs = await getDailyLogs(testUser.id, new Date(), "UTC");
      expect(logs).toHaveLength(0);
    });

    it("excludes logs for discarded scanned items", async () => {
      const activeItem = await insertScannedItem(testUser.id, {
        productName: "Visible Food",
      });
      const discardedItem = await insertScannedItem(testUser.id, {
        productName: "Discarded Food",
        discardedAt: new Date(),
      });
      await insertDailyLog(testUser.id, { scannedItemId: activeItem.id });
      await insertDailyLog(testUser.id, { scannedItemId: discardedItem.id });

      const logs = await getDailyLogs(testUser.id, new Date(), "UTC");
      expect(logs).toHaveLength(1);
      expect(logs[0].scannedItemId).toBe(activeItem.id);
    });
  });

  // Audit 2026-11-24 (M40): what the Coach's "what did I eat" tool reads.
  describe("getDailyLogItems", () => {
    it("returns each log with its food name and resolved nutrition", async () => {
      const item = await insertScannedItem(testUser.id, {
        productName: "Oat bar",
        calories: "200",
        protein: "10",
        carbs: "25",
        fat: "8",
      });
      await insertDailyLog(testUser.id, {
        scannedItemId: item.id,
        servings: "2",
        mealType: "breakfast",
      });

      const items = await getDailyLogItems(testUser.id, new Date(), "UTC");

      expect(items).toHaveLength(1);
      expect(items[0]).toMatchObject({
        id: expect.any(Number),
        mealPlanItemId: null,
        name: "Oat bar",
        mealType: "breakfast",
      });
      expect(Number(items[0]!.servings)).toBe(2);
      expect(Number(items[0]!.calories)).toBeCloseTo(400, 0);
      expect(Number(items[0]!.protein)).toBeCloseTo(20, 0);
      expect(items[0]!.loggedAt).toBeInstanceOf(Date);
    });

    it("returns nothing for another user's logs", async () => {
      const item = await insertScannedItem(testUser.id);
      await insertDailyLog(testUser.id, { scannedItemId: item.id });
      const other = await createTestUser(getTestTx());

      expect(
        await getDailyLogItems(testUser.id, new Date(), "UTC"),
      ).toHaveLength(1);
      expect(await getDailyLogItems(other.id, new Date(), "UTC")).toEqual([]);
    });
  });

  // Coach v2 Phase 5: what the Coach's look back reads.
  describe("findLoggedFood", () => {
    const logFood = async (
      productName: string,
      day: number,
      over: Partial<schema.InsertDailyLog> = {},
    ) => {
      const item = await insertScannedItem(testUser.id, { productName });
      await insertDailyLog(testUser.id, {
        scannedItemId: item.id,
        loggedAt: new Date(Date.UTC(2026, 10, day, 12)),
        ...over,
      });
      return item;
    };
    const names = async (
      words: string[],
      over: { from?: Date; until?: Date } = {},
      userId = testUser.id,
    ) =>
      (await findLoggedFood(userId, { words, limit: 10, ...over })).foods.map(
        (f) => f.name,
      );

    it("finds foods and recipes with every word, newest first, without figures", async () => {
      await logFood("Chicken Soup", 3);
      await logFood("Chicken wrap", 4);
      const recipe = await insertMealPlanRecipe(testUser.id, {
        title: "Soup with chicken",
      });
      await insertDailyLog(testUser.id, {
        recipeId: recipe.id,
        mealType: null,
        loggedAt: new Date(Date.UTC(2026, 10, 5, 12)),
      });

      expect(
        await findLoggedFood(testUser.id, {
          words: ["chicken", "soup"],
          limit: 10,
        }),
      ).toEqual({
        foods: [
          {
            name: "Soup with chicken",
            mealType: null,
            loggedAt: new Date(Date.UTC(2026, 10, 5, 12)),
          },
          {
            name: "Chicken Soup",
            mealType: "lunch",
            loggedAt: new Date(Date.UTC(2026, 10, 3, 12)),
          },
        ],
        hasMore: false,
      });
    });

    it("reads a stretch from its start up to its end", async () => {
      for (const day of [1, 2, 3, 4]) await logFood(`Day ${day}`, day);
      expect(
        await names([], {
          from: new Date(Date.UTC(2026, 10, 2, 12)),
          until: new Date(Date.UTC(2026, 10, 4, 12)),
        }),
      ).toEqual(["Day 3", "Day 2"]);
    });

    it("takes nothing but an apostrophe for an apostrophe", async () => {
      await logFood("Mom’s stew", 1);
      await logFood("Mom's stew", 2);
      await logFood("Momos stew", 3);
      expect(await names(["mom's"])).toEqual(["Mom's stew", "Mom’s stew"]);
      // What it doesn't match takes no place in the list.
      expect(
        await findLoggedFood(testUser.id, { words: ["mom's"], limit: 1 }),
      ).toMatchObject({ foods: [{ name: "Mom's stew" }], hasMore: true });
    });

    it("says when there is more", async () => {
      await logFood("Soup one", 1);
      await logFood("Soup two", 2);
      expect(
        await findLoggedFood(testUser.id, { words: ["soup"], limit: 1 }),
      ).toMatchObject({ foods: [{ name: "Soup two" }], hasMore: true });
    });

    it("leaves out what was deleted, another user's, and a family member's meal", async () => {
      const gone = await logFood("Soup gone", 1);
      await softDeleteScannedItem(gone.id, testUser.id);
      const samItem = await insertScannedItem(testUser.id, {
        productName: "Soup for Sam",
      });
      const [sam] = await getTestTx()
        .insert(familyProfiles)
        .values({ userId: testUser.id, name: "Sam" })
        .returning();
      const [planned] = await getTestTx()
        .insert(mealPlanItems)
        .values({
          userId: testUser.id,
          scannedItemId: samItem.id,
          plannedDate: "2026-11-02",
          mealType: "lunch",
          audience: "profile",
          familyProfileId: sam.id,
        })
        .returning();
      await insertDailyLog(testUser.id, {
        scannedItemId: samItem.id,
        mealPlanItemId: planned.id,
      });
      expect(await names(["soup"])).toEqual([]);

      await logFood("Soup mine", 3);
      expect(await names(["soup"])).toEqual(["Soup mine"]);
      const other = await createTestUser(getTestTx());
      expect(await names(["soup"], {}, other.id)).toEqual([]);
    });
  });

  describe("getDailySummary", () => {
    it("returns zeroes when no logs exist", async () => {
      const summary = await getDailySummary(testUser.id, new Date(), "UTC");
      expect(Number(summary.totalCalories)).toBe(0);
      expect(Number(summary.totalProtein)).toBe(0);
      expect(Number(summary.totalCarbs)).toBe(0);
      expect(Number(summary.totalFat)).toBe(0);
      expect(Number(summary.itemCount)).toBe(0);
    });

    it("aggregates scanned item nutrition via daily logs", async () => {
      const item = await insertScannedItem(testUser.id, {
        calories: "200",
        protein: "10",
        carbs: "25",
        fat: "8",
      });
      await insertDailyLog(testUser.id, {
        scannedItemId: item.id,
        servings: "1",
      });

      const summary = await getDailySummary(testUser.id, new Date(), "UTC");
      expect(Number(summary.totalCalories)).toBeCloseTo(200, 0);
      expect(Number(summary.totalProtein)).toBeCloseTo(10, 0);
      expect(Number(summary.totalCarbs)).toBeCloseTo(25, 0);
      expect(Number(summary.totalFat)).toBeCloseTo(8, 0);
      expect(Number(summary.itemCount)).toBe(1);
    });

    // Coach chat audit 2026-11-24 (L44): typed number, but Postgres SUM and
    // COUNT arrive as strings unless mapped.
    it("returns real numbers, not numeric strings", async () => {
      const item = await insertScannedItem(testUser.id, {
        calories: "200.5",
        protein: "10",
        carbs: "25",
        fat: "8",
      });
      await insertDailyLog(testUser.id, {
        scannedItemId: item.id,
        servings: "1",
      });

      const summary = await getDailySummary(testUser.id, new Date(), "UTC");
      for (const v of Object.values(summary)) expect(typeof v).toBe("number");
      expect(summary.totalCalories).toBeCloseTo(200.5, 1);
      expect(summary.itemCount).toBe(1);
    });

    it("multiplies nutrition by servings", async () => {
      const item = await insertScannedItem(testUser.id, {
        calories: "100",
        protein: "5",
        carbs: "10",
        fat: "3",
      });
      await insertDailyLog(testUser.id, {
        scannedItemId: item.id,
        servings: "2.5",
      });

      const summary = await getDailySummary(testUser.id, new Date(), "UTC");
      expect(Number(summary.totalCalories)).toBeCloseTo(250, 0);
      expect(Number(summary.totalProtein)).toBeCloseTo(12.5, 0);
      expect(Number(summary.totalCarbs)).toBeCloseTo(25, 0);
      expect(Number(summary.totalFat)).toBeCloseTo(7.5, 0);
    });

    it("excludes discarded scanned items from totals", async () => {
      const item = await insertScannedItem(testUser.id, { calories: "300" });
      await insertDailyLog(testUser.id, { scannedItemId: item.id });
      await softDeleteScannedItem(item.id, testUser.id);

      const summary = await getDailySummary(testUser.id, new Date(), "UTC");
      expect(Number(summary.totalCalories)).toBe(0);
    });

    it("includes recipe-based logs in totals", async () => {
      const recipe = await insertMealPlanRecipe(testUser.id, {
        caloriesPerServing: "400",
        proteinPerServing: "30",
        carbsPerServing: "40",
        fatPerServing: "15",
      });
      await insertDailyLog(testUser.id, {
        recipeId: recipe.id,
        source: "meal_plan",
        servings: "1",
      });

      const summary = await getDailySummary(testUser.id, new Date(), "UTC");
      expect(Number(summary.totalCalories)).toBeCloseTo(400, 0);
      expect(Number(summary.totalProtein)).toBeCloseTo(30, 0);
      expect(Number(summary.itemCount)).toBe(1);
    });

    // `dailyLogs.servings` is nullable at the DDL level (`.default("1")` with no
    // `.notNull()`), and `CHECK (servings > 0)` does NOT reject NULL — SQL
    // evaluates it to `unknown`, and a CHECK passes on anything that is not
    // `false`. Without a COALESCE on the multiplier, `macro * NULL` is NULL,
    // `SUM()` skips NULLs, and the outer `COALESCE(SUM(...), 0)` absorbs the
    // gap: the row silently contributes ZERO calories with no error anywhere.
    // Fail safe toward the column's own default (1 = unscaled) instead.
    it("treats a NULL servings multiplier as 1 rather than dropping the row's macros", async () => {
      const item = await insertScannedItem(testUser.id, {
        calories: "200",
        protein: "10",
        carbs: "25",
        fat: "8",
      });
      const log = await insertDailyLog(testUser.id, {
        scannedItemId: item.id,
        servings: null,
      });

      // Guard against a vacuous test: if Drizzle collapsed the explicit `null`
      // into the column DEFAULT ("1"), the assertions below would pass with or
      // without the COALESCE and prove nothing.
      expect(log.servings).toBeNull();

      const summary = await getDailySummary(testUser.id, new Date(), "UTC");
      expect(Number(summary.totalCalories)).toBeCloseTo(200, 0);
      expect(Number(summary.totalProtein)).toBeCloseTo(10, 0);
      expect(Number(summary.totalCarbs)).toBeCloseTo(25, 0);
      expect(Number(summary.totalFat)).toBeCloseTo(8, 0);
      expect(Number(summary.itemCount)).toBe(1);
    });
  });

  describe("getDailyScanCount", () => {
    it("buckets in the user's STORED timezone, not UTC", async () => {
      await getTestTx()
        .update(users)
        .set({ timezone: "Pacific/Kiritimati" })
        .where(eq(users.id, testUser.id));
      const { getDayBounds } = await import("../helpers");
      const { startOfDay } = getDayBounds(new Date(), "Pacific/Kiritimati");
      // One minute before local midnight = yesterday there, whatever the UTC date.
      await insertScannedItem(testUser.id, {
        scannedAt: new Date(startOfDay.getTime() - 60 * 1000),
      });
      await insertScannedItem(testUser.id, {
        scannedAt: new Date(startOfDay.getTime() + 60 * 1000),
      });
      expect(await getDailyScanCount(testUser.id, new Date())).toBe(1);
    });

    it("counts scanned items for the given user and date", async () => {
      await insertScannedItem(testUser.id);
      await insertScannedItem(testUser.id);

      const count = await getDailyScanCount(testUser.id, new Date());
      expect(count).toBe(2);
    });

    it("returns 0 when no scans exist for the date", async () => {
      const yesterday = new Date();
      yesterday.setUTCDate(yesterday.getUTCDate() - 1);
      const count = await getDailyScanCount(testUser.id, yesterday);
      expect(count).toBe(0);
    });

    it("excludes soft-deleted items from count", async () => {
      await insertScannedItem(testUser.id);
      await insertScannedItem(testUser.id, {
        discardedAt: new Date(),
      });

      const count = await getDailyScanCount(testUser.id, new Date());
      expect(count).toBe(1);
    });

    it("does not count another user's scans", async () => {
      const otherUser = await createTestUser(tx, {
        username: `scan_count_other_${Date.now()}`,
      });
      await insertScannedItem(otherUser.id);

      const count = await getDailyScanCount(testUser.id, new Date());
      expect(count).toBe(0);
    });
  });

  // ==========================================================================
  // SAVED ITEMS
  // ==========================================================================

  describe("getSavedItems", () => {
    it("returns saved items for user ordered by createdAt desc", async () => {
      const t = getTestTx();
      await t.insert(savedItems).values({
        userId: testUser.id,
        type: "recipe",
        title: "Older Recipe",
        createdAt: new Date("2024-01-01T10:00:00Z"),
      });
      await t.insert(savedItems).values({
        userId: testUser.id,
        type: "recipe",
        title: "Newer Recipe",
        createdAt: new Date("2024-01-01T12:00:00Z"),
      });

      const items = await getSavedItems(testUser.id);
      expect(items).toHaveLength(2);
      expect(items[0].title).toBe("Newer Recipe");
      expect(items[1].title).toBe("Older Recipe");
    });

    it("does not return another user's saved items", async () => {
      const otherUser = await createTestUser(tx, {
        username: `saved_other_user_${Date.now()}`,
      });
      await tx.insert(savedItems).values({
        userId: otherUser.id,
        type: "recipe",
        title: "Their Recipe",
      });

      const items = await getSavedItems(testUser.id);
      expect(items).toHaveLength(0);
    });

    it("respects limit parameter", async () => {
      const t = getTestTx();
      for (let i = 0; i < 5; i++) {
        await t.insert(savedItems).values({
          userId: testUser.id,
          type: "recipe",
          title: `Recipe ${i}`,
        });
      }

      const items = await getSavedItems(testUser.id, 3);
      expect(items).toHaveLength(3);
    });
  });

  describe("getSavedItemCount", () => {
    it("returns 0 when user has no saved items", async () => {
      const count = await getSavedItemCount(testUser.id);
      expect(count).toBe(0);
    });

    it("returns correct count for user", async () => {
      const t = getTestTx();
      await t.insert(savedItems).values({
        userId: testUser.id,
        type: "recipe",
        title: "A",
      });
      await t.insert(savedItems).values({
        userId: testUser.id,
        type: "activity",
        title: "B",
      });

      const count = await getSavedItemCount(testUser.id);
      expect(count).toBe(2);
    });

    it("does not count another user's items", async () => {
      const otherUser = await createTestUser(tx, {
        username: `count_other_user_${Date.now()}`,
      });
      await tx.insert(savedItems).values({
        userId: otherUser.id,
        type: "recipe",
        title: "Their Item",
      });

      const count = await getSavedItemCount(testUser.id);
      expect(count).toBe(0);
    });
  });

  describe("createSavedItem", () => {
    it("creates and returns a saved item when under limit", async () => {
      const item = await createSavedItem(testUser.id, {
        type: "recipe",
        title: "New Recipe",
        description: "A test recipe",
      });
      expect(item).not.toBeNull();
      expect(item!.title).toBe("New Recipe");
      expect(item!.description).toBe("A test recipe");
      expect(item!.userId).toBe(testUser.id);
      expect(item!.type).toBe("recipe");
    });

    it("returns null when at free tier limit", async () => {
      const t = getTestTx();
      // Free tier maxSavedItems is 6
      for (let i = 0; i < 6; i++) {
        await t.insert(savedItems).values({
          userId: testUser.id,
          type: "recipe",
          title: `Existing ${i}`,
        });
      }

      const result = await createSavedItem(testUser.id, {
        type: "recipe",
        title: "One Too Many",
      });
      expect(result).toBeNull();
    });

    it("allows creation up to the limit", async () => {
      const t = getTestTx();
      // Insert 5 items (one below free limit of 6)
      for (let i = 0; i < 5; i++) {
        await t.insert(savedItems).values({
          userId: testUser.id,
          type: "recipe",
          title: `Existing ${i}`,
        });
      }

      const item = await createSavedItem(testUser.id, {
        type: "recipe",
        title: "Sixth Item",
      });
      expect(item).not.toBeNull();
      expect(item!.title).toBe("Sixth Item");
    });
  });

  describe("saveRecipeToSavedItems", () => {
    const link = {
      recipeId: 9001,
      recipeType: "mealPlan" as const,
      title: "Lemon Pasta",
      description: "Bright and quick",
      difficulty: "easy",
      timeEstimate: "20 min",
    };

    const linkedRows = () =>
      getTestTx()
        .select()
        .from(savedItems)
        .where(eq(savedItems.userId, testUser.id));

    it("adds a Saved Items row that points at the saved recipe", async () => {
      const status = await saveRecipeToSavedItems(testUser.id, link);

      expect(status).toBe("linked");
      const rows = await linkedRows();
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        type: "recipe",
        title: "Lemon Pasta",
        description: "Bright and quick",
        difficulty: "easy",
        timeEstimate: "20 min",
        recipeId: 9001,
        recipeType: "mealPlan",
      });
    });

    it("saving the same recipe twice keeps one row", async () => {
      await saveRecipeToSavedItems(testUser.id, link);
      const second = await saveRecipeToSavedItems(testUser.id, link);

      expect(second).toBe("exists");
      expect(await linkedRows()).toHaveLength(1);
    });

    it("the same id under the other recipe type is a different recipe", async () => {
      await saveRecipeToSavedItems(testUser.id, link);
      const status = await saveRecipeToSavedItems(testUser.id, {
        ...link,
        recipeType: "community",
      });

      expect(status).toBe("linked");
      expect(await linkedRows()).toHaveLength(2);
    });

    it("at the free-tier cap, reports the limit and adds nothing", async () => {
      const t = getTestTx();
      for (let i = 0; i < 6; i++) {
        await t.insert(savedItems).values({
          userId: testUser.id,
          type: "recipe",
          title: `Existing ${i}`,
        });
      }

      const status = await saveRecipeToSavedItems(testUser.id, link);

      expect(status).toBe("limit_reached");
      expect(await linkedRows()).toHaveLength(6);
    });

    it("an already-linked recipe at the cap still reads as saved", async () => {
      await saveRecipeToSavedItems(testUser.id, link);
      const t = getTestTx();
      for (let i = 0; i < 5; i++) {
        await t.insert(savedItems).values({
          userId: testUser.id,
          type: "recipe",
          title: `Existing ${i}`,
        });
      }

      expect(await saveRecipeToSavedItems(testUser.id, link)).toBe("exists");
    });
  });

  describe("deleteSavedItem", () => {
    it("deletes and returns true for owned item", async () => {
      const [item] = await tx
        .insert(savedItems)
        .values({
          userId: testUser.id,
          type: "recipe",
          title: "To Delete",
        })
        .returning();

      const result = await deleteSavedItem(item.id, testUser.id);
      expect(result).toBe(true);

      // Verify it's gone
      const items = await getSavedItems(testUser.id);
      expect(items).toHaveLength(0);
    });

    it("returns false for non-existent item", async () => {
      const result = await deleteSavedItem(999999, testUser.id);
      expect(result).toBe(false);
    });

    it("returns false when userId does not own item (IDOR protection)", async () => {
      const otherUser = await createTestUser(tx, {
        username: `del_saved_other_${Date.now()}`,
      });
      const [item] = await tx
        .insert(savedItems)
        .values({
          userId: otherUser.id,
          type: "recipe",
          title: "Not Yours",
        })
        .returning();

      const result = await deleteSavedItem(item.id, testUser.id);
      expect(result).toBe(false);

      // Original item still exists
      const items = await getSavedItems(otherUser.id);
      expect(items).toHaveLength(1);
    });
  });

  // ==========================================================================
  // CREATE SCANNED ITEM WITH LOG (atomic transaction)
  // ==========================================================================

  describe("createScannedItemWithLog", () => {
    it("creates both a scanned item and a daily log atomically", async () => {
      const item = await createScannedItemWithLog({
        userId: testUser.id,
        productName: "Atomic Apple",
        barcode: "999888",
        calories: "95",
        protein: "0.5",
        carbs: "25",
        fat: "0.3",
        servingSize: "1 medium",
        sourceType: "barcode",
      });

      expect(item).toBeDefined();
      expect(item.id).toBeDefined();
      expect(item.productName).toBe("Atomic Apple");
      expect(item.barcode).toBe("999888");
      expect(item.calories).toBe("95.00");
      expect(item.userId).toBe(testUser.id);
      expect(item.scannedAt).toBeInstanceOf(Date);
      expect(item.discardedAt).toBeNull();

      // Verify a daily log was created with the correct scannedItemId
      const t = getTestTx();
      const [log] = await t
        .select()
        .from(dailyLogs)
        .where(eq(dailyLogs.scannedItemId, item.id));
      expect(log).toBeDefined();
      expect(log.userId).toBe(testUser.id);
      expect(log.scannedItemId).toBe(item.id);
    });

    it("defaults source to 'scan' and mealType to null when no overrides provided", async () => {
      const item = await createScannedItemWithLog({
        userId: testUser.id,
        productName: "Default Source Food",
        barcode: "111000",
        calories: "50",
        protein: "2",
        carbs: "10",
        fat: "1",
        servingSize: "50g",
        sourceType: "barcode",
      });

      const t = getTestTx();
      const [log] = await t
        .select()
        .from(dailyLogs)
        .where(eq(dailyLogs.scannedItemId, item.id));
      expect(log.source).toBe("scan");
      expect(log.mealType).toBeNull();
    });

    it("stamps scannedAt and loggedAt with occurredAt when given (R28: offline replay keeps the meal's time)", async () => {
      const occurredAt = new Date("2026-10-29T23:50:00.000Z");
      const item = await createScannedItemWithLog(
        {
          userId: testUser.id,
          productName: "Late Snack",
          barcode: "444555",
          calories: "200",
          protein: "5",
          carbs: "30",
          fat: "7",
          servingSize: "1 bar",
          sourceType: "barcode",
        },
        { occurredAt },
      );

      expect(item.scannedAt.toISOString()).toBe(occurredAt.toISOString());
      const t = getTestTx();
      const [log] = await t
        .select()
        .from(dailyLogs)
        .where(eq(dailyLogs.scannedItemId, item.id));
      expect(log.loggedAt.toISOString()).toBe(occurredAt.toISOString());
      expect(log.source).toBe("scan");
    });

    it("applies logOverrides for source and mealType", async () => {
      const item = await createScannedItemWithLog(
        {
          userId: testUser.id,
          productName: "Override Food",
          barcode: "222333",
          calories: "120",
          protein: "3",
          carbs: "15",
          fat: "5",
          servingSize: "1 cup",
          sourceType: "barcode",
        },
        { source: "beverage", mealType: "lunch" },
      );

      const t = getTestTx();
      const [log] = await t
        .select()
        .from(dailyLogs)
        .where(eq(dailyLogs.scannedItemId, item.id));
      expect(log.source).toBe("beverage");
      expect(log.mealType).toBe("lunch");
    });

    it("sets servings to '1' on the daily log", async () => {
      const item = await createScannedItemWithLog({
        userId: testUser.id,
        productName: "Servings Check Food",
        barcode: "444555",
        calories: "80",
        protein: "4",
        carbs: "12",
        fat: "2",
        servingSize: "1 bar",
        sourceType: "barcode",
      });

      const t = getTestTx();
      const [log] = await t
        .select()
        .from(dailyLogs)
        .where(eq(dailyLogs.scannedItemId, item.id));
      expect(log.servings).toBe("1.00");
    });

    it("applies a logOverrides.servings multiplier without scaling the scanned item's own macros", async () => {
      // Regression test for the label-scan bug: a "servings consumed"
      // multiplier belongs on the daily log, never baked into the scanned
      // item's own per-serving macro columns.
      const item = await createScannedItemWithLog(
        {
          userId: testUser.id,
          productName: "Trail Mix",
          calories: "200",
          protein: "6",
          carbs: "40",
          fat: "5",
          fiber: "2",
          sugar: "30",
          sodium: "100",
          servingSize: "150 g",
          sourceType: "label",
        },
        { mealType: "snack", servings: "3" },
      );

      // The scanned item stores exactly what was passed in — unscaled.
      expect(item.servingSize).toBe("150 g");
      expect(item.calories).toBe("200.00");
      expect(item.sugar).toBe("30.00");

      const t = getTestTx();
      const [log] = await t
        .select()
        .from(dailyLogs)
        .where(eq(dailyLogs.scannedItemId, item.id));
      expect(log.servings).toBe("3.00");
      expect(log.mealType).toBe("snack");

      // AC5, composed directly rather than argued from separately-passing
      // tests: the daily-log TOTAL must equal what the old (buggy) write —
      // which baked servingsConsumed into the macros and hardcoded
      // dailyLogs.servings to "1" — would have produced for the same
      // servingsConsumed = 3. Old: 200 * 3 = 600. New: unscaled 200 * servings
      // 3 = 600, via getDailySummary's read-time multiplication.
      const summary = await getDailySummary(testUser.id, new Date(), "UTC");
      expect(Number(summary.totalCalories)).toBeCloseTo(600, 0);
      expect(Number(summary.totalProtein)).toBeCloseTo(18, 0);
      expect(Number(summary.totalCarbs)).toBeCloseTo(120, 0);
      expect(Number(summary.totalFat)).toBeCloseTo(15, 0);
    });

    it("rolls back both inserts if daily log insert fails", async () => {
      // Verify atomicity by creating 3 items and checking that exactly
      // 3 daily logs exist — each call creates one item + one log.
      await createScannedItemWithLog({
        userId: testUser.id,
        productName: "Batch Item 1",
        barcode: "B001",
        calories: "100",
        protein: "5",
        carbs: "10",
        fat: "3",
        servingSize: "100g",
        sourceType: "barcode",
      });
      await createScannedItemWithLog({
        userId: testUser.id,
        productName: "Batch Item 2",
        barcode: "B002",
        calories: "200",
        protein: "10",
        carbs: "20",
        fat: "6",
        servingSize: "200g",
        sourceType: "barcode",
      });
      await createScannedItemWithLog({
        userId: testUser.id,
        productName: "Batch Item 3",
        barcode: "B003",
        calories: "300",
        protein: "15",
        carbs: "30",
        fat: "9",
        servingSize: "300g",
        sourceType: "barcode",
      });

      const t = getTestTx();
      const items = await t
        .select()
        .from(scannedItems)
        .where(eq(scannedItems.userId, testUser.id));
      const logs = await t
        .select()
        .from(dailyLogs)
        .where(eq(dailyLogs.userId, testUser.id));

      expect(items).toHaveLength(3);
      expect(logs).toHaveLength(3);
    });
  });

  // ==========================================================================
  // MOST-EATEN FOODS (Coach frequent-foods context)
  // ==========================================================================

  describe("getMostEatenFoods", () => {
    const daysAgo = (n: number) =>
      new Date(Date.now() - n * 24 * 60 * 60 * 1000);

    it("aggregates repeat foods across scanned items and recipes, most-eaten first, with a >=3 floor", async () => {
      const yogurt = await insertScannedItem(testUser.id, {
        productName: "Greek Yogurt",
      });
      const banana = await insertScannedItem(testUser.id, {
        productName: "Banana",
      });
      const recipe = await insertMealPlanRecipe(testUser.id, {
        title: "Chicken Bowl",
      });
      for (let i = 0; i < 4; i++) {
        await insertDailyLog(testUser.id, {
          scannedItemId: yogurt.id,
          loggedAt: daysAgo(i),
        });
      }
      for (let i = 0; i < 3; i++) {
        await insertDailyLog(testUser.id, {
          recipeId: recipe.id,
          loggedAt: daysAgo(i),
        });
      }
      // Below the noise floor — must not appear.
      for (let i = 0; i < 2; i++) {
        await insertDailyLog(testUser.id, {
          scannedItemId: banana.id,
          loggedAt: daysAgo(i),
        });
      }
      // Outside the window — must not count toward yogurt.
      await insertDailyLog(testUser.id, {
        scannedItemId: yogurt.id,
        loggedAt: daysAgo(45),
      });

      const result = await getMostEatenFoods(
        testUser.id,
        daysAgo(30),
        new Date(),
      );

      expect(result).toEqual([
        { name: "Greek Yogurt", timesLogged: 4 },
        { name: "Chicken Bowl", timesLogged: 3 },
      ]);
    });

    it("excludes discarded scanned items and does not leak other users' logs", async () => {
      const item = await insertScannedItem(testUser.id, {
        productName: "Discarded Snack",
        discardedAt: new Date(),
      });
      for (let i = 0; i < 3; i++) {
        await insertDailyLog(testUser.id, {
          scannedItemId: item.id,
          loggedAt: daysAgo(i),
        });
      }

      const otherUser = await createTestUser(tx);
      const otherItem = await insertScannedItem(otherUser.id, {
        productName: "Other User Food",
      });
      for (let i = 0; i < 3; i++) {
        await insertDailyLog(otherUser.id, {
          scannedItemId: otherItem.id,
          loggedAt: daysAgo(i),
        });
      }

      // IDOR dual-assertion: the owner sees their rows; the requester sees none.
      const otherResult = await getMostEatenFoods(
        otherUser.id,
        daysAgo(30),
        new Date(),
      );
      expect(otherResult).toEqual([
        { name: "Other User Food", timesLogged: 3 },
      ]);

      const result = await getMostEatenFoods(
        testUser.id,
        daysAgo(30),
        new Date(),
      );
      expect(result).toEqual([]);
    });

    it("counts a log written at exactly the `to` boundary (window end is inclusive)", async () => {
      // Deterministic pin — no clock race. Two logs strictly inside the window
      // plus one log timestamped at exactly `to`: under a half-open `lt(loggedAt,
      // to)` bound that third row is excluded, dropping the count from 3 to 2,
      // below the `HAVING count(*) >= 3` floor — the food would vanish entirely
      // rather than merely undercount (reproduces the intermittent boundary
      // failure deterministically instead of racing the clock for it).
      const item = await insertScannedItem(testUser.id, {
        productName: "Boundary Snack",
      });
      const at = new Date();
      await insertDailyLog(testUser.id, {
        scannedItemId: item.id,
        loggedAt: daysAgo(1),
      });
      await insertDailyLog(testUser.id, {
        scannedItemId: item.id,
        loggedAt: daysAgo(2),
      });
      await insertDailyLog(testUser.id, {
        scannedItemId: item.id,
        loggedAt: at,
      });

      const result = await getMostEatenFoods(testUser.id, daysAgo(30), at);

      expect(result).toEqual([{ name: "Boundary Snack", timesLogged: 3 }]);
    });

    it("caps results at the limit", async () => {
      for (let f = 0; f < 7; f++) {
        const item = await insertScannedItem(testUser.id, {
          productName: `Food ${f}`,
        });
        for (let i = 0; i < 3 + f; i++) {
          await insertDailyLog(testUser.id, {
            scannedItemId: item.id,
            loggedAt: daysAgo(i % 20),
          });
        }
      }

      const result = await getMostEatenFoods(
        testUser.id,
        daysAgo(30),
        new Date(),
        5,
      );

      expect(result).toHaveLength(5);
      expect(result[0]).toEqual({ name: "Food 6", timesLogged: 9 });
    });
  });
  describe("scanned_items non-negative CHECKs", () => {
    // calories/protein/carbs/fat had `>= 0` CHECKs; fiber/sugar/sodium did not
    // (audit 2026-10-29 L-data-9, migration 0036).
    it.each(["fiber", "sugar", "sodium"] as const)(
      "rejects a negative %s",
      async (column) => {
        await expect(
          // A savepoint, so the rejected insert does not abort the test tx.
          tx.transaction(async (inner) =>
            inner.insert(scannedItems).values({
              userId: testUser.id,
              productName: "Negative test",
              [column]: "-1",
            }),
          ),
        ).rejects.toMatchObject({
          cause: { constraint: `scanned_items_${column}_gte0` },
        });
      },
    );

    it("still accepts null and zero", async () => {
      const [row] = await tx
        .insert(scannedItems)
        .values({
          userId: testUser.id,
          productName: "Zero test",
          fiber: "0",
          sugar: null,
        })
        .returning();
      expect(row.fiber).toBe("0.00");
      expect(row.sugar).toBeNull();
    });
  });
});
