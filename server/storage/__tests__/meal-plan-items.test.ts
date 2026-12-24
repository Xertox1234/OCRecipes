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
  mealPlanRecipes,
  mealPlanItems,
  scannedItems,
  dailyLogs,
  familyProfiles,
  recipeIngredients,
} from "@shared/schema";
import { eq } from "drizzle-orm";

vi.mock("../../db", () => ({
  get db() {
    return getTestTx();
  },
}));

const {
  getMealPlanItems,
  getMealPlanItemSummaries,
  getMealPlanItemById,
  addMealPlanItem,
  removeMealPlanItem,
  reorderMealPlanItems,
  createMealPlanConfirmLog,
  deleteMealPlanConfirmLog,
  getConfirmedMealPlanItemIds,
  getUneatenPlannedMeals,
  updateMealPlanItemAudience,
  isMealPlanItemConfirmed,
  changeMealPlanItemSource,
} = await import("../meal-plan-items");

let tx: NodePgDatabase<typeof schema>;
let testUser: schema.User;

async function createRecipe(
  userId: string,
  overrides: Partial<schema.InsertMealPlanRecipe> = {},
): Promise<schema.MealPlanRecipe> {
  const [r] = await tx
    .insert(mealPlanRecipes)
    .values({
      userId,
      title: "Test Recipe",
      instructions: ["Step 1"],
      ...overrides,
    })
    .returning();
  return r;
}

async function createScannedItem(
  userId: string,
  overrides: Partial<schema.InsertScannedItem> = {},
): Promise<schema.ScannedItem> {
  const [s] = await tx
    .insert(scannedItems)
    .values({
      userId,
      productName: "Test Item",
      ...overrides,
    })
    .returning();
  return s;
}

/** addMealPlanItem for fixtures: it returns undefined when the recipe isn't the user's live one. */
async function addItem(
  ...args: Parameters<typeof addMealPlanItem>
): Promise<NonNullable<Awaited<ReturnType<typeof addMealPlanItem>>>> {
  const item = await addMealPlanItem(...args);
  if (!item) throw new Error("fixture: addMealPlanItem refused the recipe");
  return item;
}

/** One self, one shared and one profile meal on 2026-05-15; returns the profile id too. */
async function seedAudienceMeals(userId: string) {
  const [profile] = await tx
    .insert(familyProfiles)
    .values({ userId, name: "Sam" })
    .returning();
  const recipe = await createRecipe(userId);
  const mk = (audience: "self" | "shared" | "profile") =>
    addItem({
      userId,
      recipeId: recipe.id,
      plannedDate: "2026-05-15",
      mealType: "dinner",
      audience,
      familyProfileId: audience === "profile" ? profile.id : null,
    });
  const self = await mk("self");
  const shared = await mk("shared");
  const forProfile = await mk("profile");
  return { profile, self, shared, forProfile };
}

describe("meal-plan-items storage", () => {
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

  describe("addMealPlanItem", () => {
    it("inserts and returns a meal plan item", async () => {
      const recipe = await createRecipe(testUser.id);
      const item = await addItem({
        userId: testUser.id,
        recipeId: recipe.id,
        plannedDate: "2026-05-15",
        mealType: "breakfast",
      });
      expect(item!.id).toBeGreaterThan(0);
      expect(item!.userId).toBe(testUser.id);
      expect(item!.recipeId).toBe(recipe.id);
      expect(item!.mealType).toBe("breakfast");
    });

    // The route checks the recipe first; a soft delete committing in between
    // used to leave a plan item on a deleted recipe (the FK no longer refuses
    // it), still counted by planned totals and grocery lists.
    it("refuses a recipe that has been soft-deleted", async () => {
      const recipe = await createRecipe(testUser.id);
      await tx
        .update(mealPlanRecipes)
        .set({ deletedAt: new Date() })
        .where(eq(mealPlanRecipes.id, recipe.id));

      const item = await addMealPlanItem({
        userId: testUser.id,
        recipeId: recipe.id,
        plannedDate: "2026-05-15",
        mealType: "lunch",
      });

      expect(item).toBeUndefined();
      const rows = await tx
        .select()
        .from(mealPlanItems)
        .where(eq(mealPlanItems.recipeId, recipe.id));
      expect(rows).toHaveLength(0);
    });

    // A Coach write-card save passes its own transaction: the live-recipe
    // check must run there too, not only on the default path.
    it("refuses a soft-deleted recipe when the caller passes its transaction", async () => {
      const recipe = await createRecipe(testUser.id);
      await tx
        .update(mealPlanRecipes)
        .set({ deletedAt: new Date() })
        .where(eq(mealPlanRecipes.id, recipe.id));

      const item = await addMealPlanItem(
        {
          userId: testUser.id,
          recipeId: recipe.id,
          plannedDate: "2026-05-15",
          mealType: "lunch",
        },
        tx,
      );

      expect(item).toBeUndefined();
    });

    it("inserts through the caller's transaction for a live recipe", async () => {
      const recipe = await createRecipe(testUser.id);
      const item = await addMealPlanItem(
        {
          userId: testUser.id,
          recipeId: recipe.id,
          plannedDate: "2026-05-15",
          mealType: "lunch",
        },
        tx,
      );
      expect(item?.recipeId).toBe(recipe.id);
    });

    it("refuses another user's recipe", async () => {
      const other = await createTestUser(tx);
      const recipe = await createRecipe(other.id);

      const item = await addMealPlanItem({
        userId: testUser.id,
        recipeId: recipe.id,
        plannedDate: "2026-05-15",
        mealType: "lunch",
      });

      expect(item).toBeUndefined();
    });
  });

  describe("getMealPlanItemSummaries", () => {
    it("returns narrow recipe / scanned-item rows with no heavy columns", async () => {
      const recipe = await createRecipe(testUser.id, {
        title: "Pasta",
        caloriesPerServing: "500",
        proteinPerServing: "20",
        carbsPerServing: "60",
        fatPerServing: "10",
      });
      const scanned = await createScannedItem(testUser.id, {
        productName: "Cheese",
        calories: "100",
      });
      await addMealPlanItem({
        userId: testUser.id,
        recipeId: recipe.id,
        plannedDate: "2026-05-15",
        mealType: "dinner",
      });
      await addMealPlanItem({
        userId: testUser.id,
        scannedItemId: scanned.id,
        plannedDate: "2026-05-15",
        mealType: "lunch",
      });

      const items = await getMealPlanItemSummaries(
        testUser.id,
        "2026-05-15",
        "2026-05-15",
      );
      expect(items).toHaveLength(2);
      const withRecipe = items.find((i) => i.recipeId === recipe.id);
      expect(withRecipe?.recipe).toEqual({
        id: recipe.id,
        title: "Pasta",
        caloriesPerServing: "500.00",
        proteinPerServing: "20.00",
        carbsPerServing: "60.00",
        fatPerServing: "10.00",
      });
      expect(withRecipe?.recipe).not.toHaveProperty("instructions");
      const withScanned = items.find((i) => i.scannedItemId === scanned.id);
      expect(withScanned?.scannedItem).toEqual({
        id: scanned.id,
        productName: "Cheese",
        calories: "100.00",
        protein: null,
        carbs: null,
        fat: null,
      });
    });

    it("excludes other users' items and soft-deleted / discarded relations", async () => {
      const other = await createTestUser(tx);
      const otherRecipe = await createRecipe(other.id, { title: "Theirs" });
      await addMealPlanItem({
        userId: other.id,
        recipeId: otherRecipe.id,
        plannedDate: "2026-05-15",
        mealType: "dinner",
      });
      const gone = await createRecipe(testUser.id, { title: "Gone" });
      await addMealPlanItem({
        userId: testUser.id,
        recipeId: gone.id,
        plannedDate: "2026-05-15",
        mealType: "lunch",
      });
      await tx
        .update(mealPlanRecipes)
        .set({ deletedAt: new Date() })
        .where(eq(mealPlanRecipes.id, gone.id));

      const items = await getMealPlanItemSummaries(
        testUser.id,
        "2026-05-15",
        "2026-05-15",
      );
      expect(items).toHaveLength(1);
      expect(items[0].recipe).toBeNull();
    });
  });

  describe("getMealPlanItems", () => {
    it("returns empty array for a date range with no items", async () => {
      const items = await getMealPlanItems(
        testUser.id,
        "2026-05-15",
        "2026-05-22",
      );
      expect(items).toEqual([]);
    });

    it("returns items in the range with attached recipe / scannedItem", async () => {
      const recipe = await createRecipe(testUser.id, { title: "Pasta" });
      const scanned = await createScannedItem(testUser.id, {
        productName: "Cheese",
      });
      await addMealPlanItem({
        userId: testUser.id,
        recipeId: recipe.id,
        plannedDate: "2026-05-15",
        mealType: "dinner",
      });
      await addMealPlanItem({
        userId: testUser.id,
        scannedItemId: scanned.id,
        plannedDate: "2026-05-16",
        mealType: "lunch",
      });

      const items = await getMealPlanItems(
        testUser.id,
        "2026-05-15",
        "2026-05-22",
      );
      expect(items).toHaveLength(2);
      const withRecipe = items.find((i) => i.recipeId === recipe.id);
      expect(withRecipe?.recipe?.title).toBe("Pasta");
      const withScanned = items.find((i) => i.scannedItemId === scanned.id);
      expect(withScanned?.scannedItem?.productName).toBe("Cheese");
    });

    // A recipe saved with no ingredients is stored as `allergens: []`, which
    // reads as "checked, none found". Nothing was checked, so the plan screen
    // gets null ("not checked") for it instead.
    it("returns null allergens for a recipe with no ingredients", async () => {
      const recipe = await createRecipe(testUser.id, { allergens: [] });
      await addItem({
        userId: testUser.id,
        recipeId: recipe.id,
        plannedDate: "2026-05-15",
        mealType: "dinner",
      });
      const [item] = await getMealPlanItems(
        testUser.id,
        "2026-05-15",
        "2026-05-22",
      );
      expect(item.recipe?.allergens).toBeNull();
    });

    it("keeps an empty allergen list for a recipe with ingredients (control)", async () => {
      const recipe = await createRecipe(testUser.id, { allergens: [] });
      await tx
        .insert(recipeIngredients)
        .values({ recipeId: recipe.id, name: "rice" });
      await addItem({
        userId: testUser.id,
        recipeId: recipe.id,
        plannedDate: "2026-05-15",
        mealType: "dinner",
      });
      const [item] = await getMealPlanItems(
        testUser.id,
        "2026-05-15",
        "2026-05-22",
      );
      expect(item.recipe?.allergens).toEqual([]);
    });

    it("excludes items outside the date range", async () => {
      const recipe = await createRecipe(testUser.id);
      await addMealPlanItem({
        userId: testUser.id,
        recipeId: recipe.id,
        plannedDate: "2026-04-01",
        mealType: "lunch",
      });
      const items = await getMealPlanItems(
        testUser.id,
        "2026-05-15",
        "2026-05-22",
      );
      expect(items).toHaveLength(0);
    });

    it("scopes by userId", async () => {
      const otherUser = await createTestUser(tx);
      const recipe = await createRecipe(otherUser.id);
      await addMealPlanItem({
        userId: otherUser.id,
        recipeId: recipe.id,
        plannedDate: "2026-05-15",
        mealType: "lunch",
      });
      const items = await getMealPlanItems(
        testUser.id,
        "2026-05-15",
        "2026-05-22",
      );
      expect(items).toEqual([]);
    });

    it("returns scannedItem as null when the item has been soft-deleted", async () => {
      const scanned = await createScannedItem(testUser.id, {
        discardedAt: new Date(),
      });
      await addMealPlanItem({
        userId: testUser.id,
        scannedItemId: scanned.id,
        plannedDate: "2026-05-15",
        mealType: "lunch",
      });
      const items = await getMealPlanItems(
        testUser.id,
        "2026-05-15",
        "2026-05-22",
      );
      expect(items).toHaveLength(1);
      expect(items[0].scannedItem).toBeNull();
    });
  });

  describe("getMealPlanItemById", () => {
    it("returns undefined when the item does not exist", async () => {
      const result = await getMealPlanItemById(999999, testUser.id);
      expect(result).toBeUndefined();
    });

    it("returns undefined when the item belongs to another user", async () => {
      const otherUser = await createTestUser(tx);
      const recipe = await createRecipe(otherUser.id);
      const item = await addItem({
        userId: otherUser.id,
        recipeId: recipe.id,
        plannedDate: "2026-05-15",
        mealType: "lunch",
      });
      const result = await getMealPlanItemById(item.id, testUser.id);
      expect(result).toBeUndefined();
      // Dual-assertion: the foreign row must still exist.
      const rows = await tx
        .select()
        .from(mealPlanItems)
        .where(eq(mealPlanItems.id, item.id));
      expect(rows).toHaveLength(1);
    });

    it("returns the item with recipe attached when owned by the user", async () => {
      const recipe = await createRecipe(testUser.id, { title: "Mine" });
      const item = await addItem({
        userId: testUser.id,
        recipeId: recipe.id,
        plannedDate: "2026-05-15",
        mealType: "lunch",
      });
      const result = await getMealPlanItemById(item.id, testUser.id);
      expect(result?.id).toBe(item.id);
      expect(result?.recipe?.title).toBe("Mine");
      expect(result?.scannedItem).toBeNull();
    });
  });

  describe("removeMealPlanItem", () => {
    it("returns false when the item does not exist", async () => {
      const result = await removeMealPlanItem(999999, testUser.id);
      expect(result).toBe(false);
    });

    it("deletes the row and returns true when owned", async () => {
      const recipe = await createRecipe(testUser.id);
      const item = await addItem({
        userId: testUser.id,
        recipeId: recipe.id,
        plannedDate: "2026-05-15",
        mealType: "lunch",
      });
      const result = await removeMealPlanItem(item.id, testUser.id);
      expect(result).toBe(true);
      const rows = await tx
        .select()
        .from(mealPlanItems)
        .where(eq(mealPlanItems.id, item.id));
      expect(rows).toHaveLength(0);
    });

    it("does not delete items owned by another user", async () => {
      const otherUser = await createTestUser(tx);
      const recipe = await createRecipe(otherUser.id);
      const item = await addItem({
        userId: otherUser.id,
        recipeId: recipe.id,
        plannedDate: "2026-05-15",
        mealType: "lunch",
      });
      const result = await removeMealPlanItem(item.id, testUser.id);
      expect(result).toBe(false);
      // Dual-assertion IDOR check: the row must still exist after the
      // unauthorized delete attempt.
      const rows = await tx
        .select()
        .from(mealPlanItems)
        .where(eq(mealPlanItems.id, item.id));
      expect(rows).toHaveLength(1);
    });
  });

  describe("reorderMealPlanItems", () => {
    it("is a no-op for empty input", async () => {
      await expect(
        reorderMealPlanItems(testUser.id, []),
      ).resolves.toBeUndefined();
    });

    it("updates sortOrder for owned items only", async () => {
      const recipe = await createRecipe(testUser.id);
      const a = await addItem({
        userId: testUser.id,
        recipeId: recipe.id,
        plannedDate: "2026-05-15",
        mealType: "lunch",
        sortOrder: 0,
      });
      const b = await addItem({
        userId: testUser.id,
        recipeId: recipe.id,
        plannedDate: "2026-05-15",
        mealType: "lunch",
        sortOrder: 1,
      });

      await reorderMealPlanItems(testUser.id, [
        { id: a.id, sortOrder: 10 },
        { id: b.id, sortOrder: 5 },
      ]);

      const [aAfter] = await tx
        .select()
        .from(mealPlanItems)
        .where(eq(mealPlanItems.id, a.id));
      const [bAfter] = await tx
        .select()
        .from(mealPlanItems)
        .where(eq(mealPlanItems.id, b.id));
      expect(aAfter.sortOrder).toBe(10);
      expect(bAfter.sortOrder).toBe(5);
    });

    it("does not touch items owned by other users", async () => {
      const otherUser = await createTestUser(tx);
      const recipe = await createRecipe(otherUser.id);
      const other = await addItem({
        userId: otherUser.id,
        recipeId: recipe.id,
        plannedDate: "2026-05-15",
        mealType: "lunch",
        sortOrder: 0,
      });

      await reorderMealPlanItems(testUser.id, [
        { id: other.id, sortOrder: 999 },
      ]);

      const [otherAfter] = await tx
        .select()
        .from(mealPlanItems)
        .where(eq(mealPlanItems.id, other.id));
      expect(otherAfter.sortOrder).toBe(0);
    });
  });

  describe("deleteMealPlanConfirmLog", () => {
    const logsOf = (itemId: number) =>
      tx
        .select({ source: dailyLogs.source })
        .from(dailyLogs)
        .where(eq(dailyLogs.mealPlanItemId, itemId));

    async function planLunch() {
      const recipe = await createRecipe(testUser.id);
      const item = await addItem({
        userId: testUser.id,
        recipeId: recipe.id,
        plannedDate: "2026-05-15",
        mealType: "lunch",
      });
      return { recipe, item };
    }

    it("takes back a Log it, keeps the plan, and lets it be logged again", async () => {
      const { item } = await planLunch();
      const first = await createMealPlanConfirmLog(item.id, testUser.id);
      expect(first.status).toBe("created");

      expect(await deleteMealPlanConfirmLog(item.id, testUser.id)).toBe(true);
      expect(await logsOf(item.id)).toEqual([]);
      const kept = await tx
        .select({ id: mealPlanItems.id })
        .from(mealPlanItems)
        .where(eq(mealPlanItems.id, item.id));
      expect(kept).toHaveLength(1);

      const again = await createMealPlanConfirmLog(item.id, testUser.id);
      expect(again.status).toBe("created");
    });

    it("says false when there is nothing to take back", async () => {
      const { item } = await planLunch();
      expect(await deleteMealPlanConfirmLog(item.id, testUser.id)).toBe(false);
    });

    it("leaves another user's log alone", async () => {
      const { item } = await planLunch();
      await createMealPlanConfirmLog(item.id, testUser.id);
      const other = await createTestUser(tx);
      expect(await deleteMealPlanConfirmLog(item.id, other.id)).toBe(false);
      expect(await logsOf(item.id)).toHaveLength(1);
    });

    it("leaves a log that didn't come from Log it", async () => {
      const { recipe, item } = await planLunch();
      await tx.insert(dailyLogs).values({
        userId: testUser.id,
        recipeId: recipe.id,
        source: "scan",
        mealPlanItemId: item.id,
      });
      expect(await deleteMealPlanConfirmLog(item.id, testUser.id)).toBe(false);
      expect(await logsOf(item.id)).toHaveLength(1);
    });
  });

  describe("getUneatenPlannedMeals", () => {
    const DAY = "2026-05-15";
    async function plan(over: Record<string, unknown> = {}) {
      const recipe = await createRecipe(testUser.id);
      await tx
        .update(mealPlanRecipes)
        .set({ title: "Lentil soup", caloriesPerServing: "300" })
        .where(eq(mealPlanRecipes.id, recipe.id));
      const item = await addItem({
        userId: testUser.id,
        recipeId: recipe.id,
        plannedDate: DAY,
        mealType: "dinner",
        servings: "2",
        ...over,
      });
      return { recipe, item };
    }

    it("lists the day's planned meals by name, with the calories for the servings planned", async () => {
      const { item } = await plan();
      await plan({ plannedDate: "2026-05-16" });
      const meals = await getUneatenPlannedMeals(testUser.id, DAY);
      expect(meals).toHaveLength(1);
      expect(meals[0]).toMatchObject({
        id: item.id,
        name: "Lentil soup",
        mealType: "dinner",
        forFamily: false,
      });
      expect(Number(meals[0]!.servings)).toBe(2);
      expect(Number(meals[0]!.calories)).toBe(600);
    });

    it("leaves out a meal already logged, whatever day it was logged on", async () => {
      const { item } = await plan();
      // Logged now, months away from the day it was planned for.
      await createMealPlanConfirmLog(item.id, testUser.id);
      expect(await getUneatenPlannedMeals(testUser.id, DAY)).toEqual([]);
      await deleteMealPlanConfirmLog(item.id, testUser.id);
      expect(await getUneatenPlannedMeals(testUser.id, DAY)).toHaveLength(1);
    });

    it("leaves out a meal whose recipe was deleted", async () => {
      const { recipe } = await plan();
      await tx
        .update(mealPlanRecipes)
        .set({ deletedAt: new Date() })
        .where(eq(mealPlanRecipes.id, recipe.id));
      expect(await getUneatenPlannedMeals(testUser.id, DAY)).toEqual([]);
    });

    it("never lists another user's meals", async () => {
      await plan();
      const other = await createTestUser(tx);
      expect(await getUneatenPlannedMeals(other.id, DAY)).toEqual([]);
    });
  });

  describe("getConfirmedMealPlanItemIds", () => {
    it("returns empty array when no confirmed logs exist for the day", async () => {
      const ids = await getConfirmedMealPlanItemIds(
        testUser.id,
        new Date(),
        "UTC",
      );
      expect(ids).toEqual([]);
    });

    it("returns mealPlanItemIds for meal_plan_confirm logs on the given day", async () => {
      const recipe = await createRecipe(testUser.id);
      const item = await addItem({
        userId: testUser.id,
        recipeId: recipe.id,
        plannedDate: "2026-05-15",
        mealType: "lunch",
      });
      // Insert a dailyLog confirming this meal-plan item.
      await tx.insert(dailyLogs).values({
        userId: testUser.id,
        recipeId: recipe.id,
        source: "meal_plan_confirm",
        mealPlanItemId: item.id,
        loggedAt: new Date(),
      });

      const ids = await getConfirmedMealPlanItemIds(
        testUser.id,
        new Date(),
        "UTC",
      );
      expect(ids).toContain(item.id);
    });

    it("excludes logs from a different source", async () => {
      const recipe = await createRecipe(testUser.id);
      const item = await addItem({
        userId: testUser.id,
        recipeId: recipe.id,
        plannedDate: "2026-05-15",
        mealType: "lunch",
      });
      await tx.insert(dailyLogs).values({
        userId: testUser.id,
        recipeId: recipe.id,
        source: "scan",
        mealPlanItemId: item.id,
        loggedAt: new Date(),
      });
      const ids = await getConfirmedMealPlanItemIds(
        testUser.id,
        new Date(),
        "UTC",
      );
      expect(ids).not.toContain(item.id);
    });
  });

  describe("audience", () => {
    it("getMealPlanItems hides profile meals by default and shows them when asked", async () => {
      await seedAudienceMeals(testUser.id);
      const byDefault = await getMealPlanItems(
        testUser.id,
        "2026-05-15",
        "2026-05-15",
      );
      expect(byDefault.map((i) => i.audience).sort()).toEqual([
        "self",
        "shared",
      ]);
      const all = await getMealPlanItems(
        testUser.id,
        "2026-05-15",
        "2026-05-15",
        { includeProfileMeals: true },
      );
      expect(all).toHaveLength(3);
    });

    it("getMealPlanItemSummaries never returns profile meals", async () => {
      await seedAudienceMeals(testUser.id);
      const rows = await getMealPlanItemSummaries(
        testUser.id,
        "2026-05-15",
        "2026-05-15",
      );
      expect(rows).toHaveLength(2);
      expect(rows.some((r) => r.audience === "profile")).toBe(false);
    });

    it("updateMealPlanItemAudience changes the audience for the owner", async () => {
      const { self, profile } = await seedAudienceMeals(testUser.id);
      const updated = await updateMealPlanItemAudience(
        self.id,
        testUser.id,
        "profile",
        profile.id,
      );
      expect(updated).toMatchObject({
        audience: "profile",
        familyProfileId: profile.id,
      });
      const back = await updateMealPlanItemAudience(
        self.id,
        testUser.id,
        "shared",
        null,
      );
      expect(back).toMatchObject({ audience: "shared", familyProfileId: null });
    });

    it("updateMealPlanItemAudience returns undefined for the wrong user and leaves the row", async () => {
      const { self } = await seedAudienceMeals(testUser.id);
      const other = await createTestUser(tx);
      const result = await updateMealPlanItemAudience(
        self.id,
        other.id,
        "shared",
        null,
      );
      expect(result).toBeUndefined();
      const [row] = await tx
        .select()
        .from(mealPlanItems)
        .where(eq(mealPlanItems.id, self.id));
      expect(row.audience).toBe("self");
    });
  });

  describe("isMealPlanItemConfirmed", () => {
    it("is true only for the owner's confirmed item", async () => {
      const recipe = await createRecipe(testUser.id);
      const item = await addItem({
        userId: testUser.id,
        recipeId: recipe.id,
        plannedDate: "2026-05-15",
        mealType: "lunch",
      });
      expect(await isMealPlanItemConfirmed(item.id, testUser.id)).toBe(false);
      await tx.insert(dailyLogs).values({
        userId: testUser.id,
        recipeId: recipe.id,
        source: "meal_plan_confirm",
        mealPlanItemId: item.id,
        loggedAt: new Date(),
      });
      expect(await isMealPlanItemConfirmed(item.id, testUser.id)).toBe(true);
      const other = await createTestUser(tx);
      expect(await isMealPlanItemConfirmed(item.id, other.id)).toBe(false);
    });
  });

  describe("changeMealPlanItemSource", () => {
    /** A dinner for a family profile, 2 servings, third in its slot. */
    async function seedMeal() {
      const [profile] = await tx
        .insert(familyProfiles)
        .values({ userId: testUser.id, name: "Sam" })
        .returning();
      const recipe = await createRecipe(testUser.id, { title: "Old dish" });
      const item = await addItem({
        userId: testUser.id,
        recipeId: recipe.id,
        plannedDate: "2026-05-15",
        mealType: "dinner",
        servings: "2",
        sortOrder: 3,
        audience: "profile",
        familyProfileId: profile.id,
      });
      return { recipe, item, profile };
    }

    async function readItem(id: number) {
      const [row] = await tx
        .select()
        .from(mealPlanItems)
        .where(eq(mealPlanItems.id, id));
      return row;
    }

    it("points the meal at another saved recipe and keeps everything else", async () => {
      const { item, profile } = await seedMeal();
      const next = await createRecipe(testUser.id, { title: "New dish" });

      const result = await changeMealPlanItemSource(item.id, testUser.id, {
        recipeId: next.id,
      });

      expect(result.status).toBe("changed");
      const row = await readItem(item.id);
      expect(row).toMatchObject({
        id: item.id,
        recipeId: next.id,
        scannedItemId: null,
        plannedDate: "2026-05-15",
        mealType: "dinner",
        servings: "2.00",
        sortOrder: 3,
        audience: "profile",
        familyProfileId: profile.id,
      });
      expect(row.createdAt).toEqual(item.createdAt);
    });

    it("points the meal at a scanned item, clearing the recipe", async () => {
      const { item } = await seedMeal();
      const scanned = await createScannedItem(testUser.id);

      const result = await changeMealPlanItemSource(item.id, testUser.id, {
        scannedItemId: scanned.id,
      });

      expect(result.status).toBe("changed");
      expect(await readItem(item.id)).toMatchObject({
        recipeId: null,
        scannedItemId: scanned.id,
        servings: "2.00",
      });
    });

    it("saves a new recipe with its ingredients and points the meal at it", async () => {
      const { item } = await seedMeal();

      const result = await changeMealPlanItemSource(item.id, testUser.id, {
        recipe: {
          userId: testUser.id,
          title: "Peanut noodles",
          instructions: ["Boil", "Toss"],
        },
        ingredients: [{ name: "peanut butter", quantity: "1/2", unit: "cup" }],
      });

      if (result.status !== "changed") throw new Error(result.status);
      expect(result.createdRecipe?.title).toBe("Peanut noodles");
      expect(result.createdRecipe?.allergens?.map((a) => a.id)).toContain(
        "peanuts",
      );
      const row = await readItem(item.id);
      expect(row.recipeId).toBe(result.createdRecipe?.id);
      const ings = await tx
        .select()
        .from(recipeIngredients)
        .where(eq(recipeIngredients.recipeId, row.recipeId!));
      expect(ings).toHaveLength(1);
      expect(ings[0].quantity).toBe("0.50");
    });

    it("refuses another user's meal and leaves it alone", async () => {
      const { item, recipe } = await seedMeal();
      const other = await createTestUser(tx);
      const theirs = await createRecipe(other.id);

      const result = await changeMealPlanItemSource(item.id, other.id, {
        recipeId: theirs.id,
      });

      expect(result.status).toBe("not_found");
      expect((await readItem(item.id)).recipeId).toBe(recipe.id);
    });

    it("refuses another user's recipe, a soft-deleted one, and another user's scanned item", async () => {
      const { item, recipe } = await seedMeal();
      const other = await createTestUser(tx);
      const theirs = await createRecipe(other.id);
      const gone = await createRecipe(testUser.id, { deletedAt: new Date() });
      const theirScan = await createScannedItem(other.id);
      const discarded = await createScannedItem(testUser.id, {
        discardedAt: new Date(),
      });

      for (const source of [
        { recipeId: theirs.id },
        { recipeId: gone.id },
        { scannedItemId: theirScan.id },
        { scannedItemId: discarded.id },
      ]) {
        const result = await changeMealPlanItemSource(
          item.id,
          testUser.id,
          source,
        );
        expect(result.status).toBe("source_not_found");
      }
      expect((await readItem(item.id)).recipeId).toBe(recipe.id);
    });

    it("refuses a confirmed meal before saving the new recipe", async () => {
      const recipe = await createRecipe(testUser.id, { title: "Old dish" });
      const item = await addItem({
        userId: testUser.id,
        recipeId: recipe.id,
        plannedDate: "2026-05-15",
        mealType: "dinner",
      });
      await tx.insert(dailyLogs).values({
        userId: testUser.id,
        recipeId: recipe.id,
        source: "meal_plan_confirm",
        mealPlanItemId: item.id,
        loggedAt: new Date(),
      });

      const result = await changeMealPlanItemSource(item.id, testUser.id, {
        recipe: { userId: testUser.id, title: "Never saved" },
        ingredients: [],
      });

      expect(result.status).toBe("confirmed");
      expect((await readItem(item.id)).recipeId).toBe(recipe.id);
      const saved = await tx
        .select()
        .from(mealPlanRecipes)
        .where(eq(mealPlanRecipes.title, "Never saved"));
      expect(saved).toHaveLength(0);
    });

    it("rolls the new recipe back when the change fails after it was saved", async () => {
      const { item, recipe } = await seedMeal();

      await expect(
        changeMealPlanItemSource(item.id, testUser.id, {
          recipe: { userId: testUser.id, title: "Half saved" },
          // Out of range for an integer column: fails after the recipe insert.
          ingredients: [{ name: "rice", displayOrder: 3_000_000_000 }],
        }),
      ).rejects.toThrow();

      const saved = await tx
        .select()
        .from(mealPlanRecipes)
        .where(eq(mealPlanRecipes.title, "Half saved"));
      expect(saved).toHaveLength(0);
      expect((await readItem(item.id)).recipeId).toBe(recipe.id);
    });
  });
});
