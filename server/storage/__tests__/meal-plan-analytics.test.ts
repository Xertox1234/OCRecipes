import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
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
  recipeIngredients,
  dailyLogs,
  scannedItems,
  familyProfiles,
} from "@shared/schema";

vi.mock("../../db", () => ({
  get db() {
    return getTestTx();
  },
}));

const {
  getPlannedNutritionSummary,
  getMealPlanIngredientsForDateRange,
  getFrequentRecipesForMealType,
  getPopularPicksByMealType,
} = await import("../meal-plan-analytics");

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

async function createProfile(userId: string): Promise<schema.FamilyProfile> {
  const [p] = await tx
    .insert(familyProfiles)
    .values({ userId, name: "Ivy" })
    .returning();
  return p;
}

describe("meal-plan-analytics storage", () => {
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

  describe("getPlannedNutritionSummary", () => {
    it("returns zeros when no items are planned for the date", async () => {
      const summary = await getPlannedNutritionSummary(
        testUser.id,
        "2026-05-15",
        [],
      );
      expect(Number(summary.plannedCalories)).toBe(0);
      expect(Number(summary.plannedProtein)).toBe(0);
      expect(Number(summary.plannedCarbs)).toBe(0);
      expect(Number(summary.plannedFat)).toBe(0);
      expect(Number(summary.plannedItemCount)).toBe(0);
    });

    it("sums macros from recipe-backed meal plan items, scaled by servings", async () => {
      const recipe = await createRecipe(testUser.id, {
        caloriesPerServing: "400",
        proteinPerServing: "30",
        carbsPerServing: "40",
        fatPerServing: "10",
      });
      await tx.insert(mealPlanItems).values({
        userId: testUser.id,
        recipeId: recipe.id,
        plannedDate: "2026-05-15",
        mealType: "lunch",
        servings: "2",
      });
      const summary = await getPlannedNutritionSummary(
        testUser.id,
        "2026-05-15",
        [],
      );
      expect(Number(summary.plannedCalories)).toBe(800);
      expect(Number(summary.plannedProtein)).toBe(60);
      expect(Number(summary.plannedItemCount)).toBe(1);
    });

    it("leaves a family profile's own meal out of the user's planned nutrition", async () => {
      const self = await createRecipe(testUser.id, {
        caloriesPerServing: "500",
      });
      const shared = await createRecipe(testUser.id, {
        caloriesPerServing: "600",
      });
      const kids = await createRecipe(testUser.id, {
        caloriesPerServing: "400",
      });
      const profile = await createProfile(testUser.id);
      await tx.insert(mealPlanItems).values([
        {
          userId: testUser.id,
          recipeId: self.id,
          plannedDate: "2026-05-15",
          mealType: "lunch",
        },
        {
          userId: testUser.id,
          recipeId: shared.id,
          plannedDate: "2026-05-15",
          mealType: "dinner",
          servings: "1",
          audience: "shared",
        },
        {
          userId: testUser.id,
          recipeId: kids.id,
          plannedDate: "2026-05-15",
          mealType: "dinner",
          audience: "profile",
          familyProfileId: profile.id,
        },
      ]);
      const summary = await getPlannedNutritionSummary(
        testUser.id,
        "2026-05-15",
        [],
      );
      expect(Number(summary.plannedCalories)).toBe(1100);
      expect(Number(summary.plannedItemCount)).toBe(2);
    });

    it("does not count a plan item whose recipe was soft-deleted", async () => {
      const recipe = await createRecipe(testUser.id, {
        caloriesPerServing: "400",
      });
      await tx.insert(mealPlanItems).values({
        userId: testUser.id,
        recipeId: recipe.id,
        plannedDate: "2026-05-15",
        mealType: "lunch",
      });
      await tx
        .update(mealPlanRecipes)
        .set({ deletedAt: new Date() })
        .where(eq(mealPlanRecipes.id, recipe.id));

      const summary = await getPlannedNutritionSummary(
        testUser.id,
        "2026-05-15",
        [],
      );
      expect(Number(summary.plannedCalories)).toBe(0);
      expect(Number(summary.plannedItemCount)).toBe(0);
    });

    it("excludes items already confirmed via the confirmedIds parameter", async () => {
      const recipe = await createRecipe(testUser.id, {
        caloriesPerServing: "500",
      });
      const [item] = await tx
        .insert(mealPlanItems)
        .values({
          userId: testUser.id,
          recipeId: recipe.id,
          plannedDate: "2026-05-15",
          mealType: "lunch",
          servings: "1",
        })
        .returning();
      const summary = await getPlannedNutritionSummary(
        testUser.id,
        "2026-05-15",
        [item.id],
      );
      expect(Number(summary.plannedCalories)).toBe(0);
      expect(Number(summary.plannedItemCount)).toBe(0);
    });

    it("excludes soft-deleted scanned items from the sum", async () => {
      const [scanned] = await tx
        .insert(scannedItems)
        .values({
          userId: testUser.id,
          productName: "Discarded Snack",
          calories: "200",
          discardedAt: new Date(),
        })
        .returning();
      await tx.insert(mealPlanItems).values({
        userId: testUser.id,
        scannedItemId: scanned.id,
        plannedDate: "2026-05-15",
        mealType: "snack",
        servings: "1",
      });
      const summary = await getPlannedNutritionSummary(
        testUser.id,
        "2026-05-15",
        [],
      );
      // Item count still 1 (row exists), but calories should be 0 because
      // the left-join discards the scanned item.
      expect(Number(summary.plannedCalories)).toBe(0);
    });

    // `mealPlanItems.servings` is nullable at the DDL level (`.default("1")`
    // with no `.notNull()`), and `CHECK (servings > 0)` does NOT reject NULL —
    // SQL evaluates it to `unknown`, and a CHECK passes on anything that is not
    // `false`. Without a COALESCE on the multiplier, `macro * NULL` is NULL,
    // `SUM()` skips NULLs, and the outer `COALESCE(SUM(...), 0)` absorbs the
    // gap: the row silently contributes ZERO calories with no error anywhere.
    // Fail safe toward the column's own default (1 = unscaled) instead.
    it("treats a NULL servings multiplier as 1 rather than dropping the item's macros", async () => {
      const recipe = await createRecipe(testUser.id, {
        caloriesPerServing: "400",
        proteinPerServing: "30",
        carbsPerServing: "40",
        fatPerServing: "10",
      });
      const [item] = await tx
        .insert(mealPlanItems)
        .values({
          userId: testUser.id,
          recipeId: recipe.id,
          plannedDate: "2026-05-15",
          mealType: "lunch",
          servings: null,
        })
        .returning();

      // Guard against a vacuous test: if Drizzle collapsed the explicit `null`
      // into the column DEFAULT ("1"), the assertions below would pass with or
      // without the COALESCE and prove nothing.
      expect(item.servings).toBeNull();

      const summary = await getPlannedNutritionSummary(
        testUser.id,
        "2026-05-15",
        [],
      );
      expect(Number(summary.plannedCalories)).toBe(400);
      expect(Number(summary.plannedProtein)).toBe(30);
      expect(Number(summary.plannedCarbs)).toBe(40);
      expect(Number(summary.plannedFat)).toBe(10);
      expect(Number(summary.plannedItemCount)).toBe(1);
    });
  });

  describe("getMealPlanIngredientsForDateRange", () => {
    it("returns empty when no meal plan items in range", async () => {
      const ings = await getMealPlanIngredientsForDateRange(
        testUser.id,
        "2026-05-15",
        "2026-05-22",
      );
      expect(ings).toEqual([]);
    });

    it("returns ingredients from recipes referenced by meal plan items in range", async () => {
      const recipe = await createRecipe(testUser.id);
      await tx.insert(recipeIngredients).values([
        { recipeId: recipe.id, name: "flour", displayOrder: 0 },
        { recipeId: recipe.id, name: "sugar", displayOrder: 1 },
      ]);
      await tx.insert(mealPlanItems).values({
        userId: testUser.id,
        recipeId: recipe.id,
        plannedDate: "2026-05-16",
        mealType: "dinner",
      });

      const ings = await getMealPlanIngredientsForDateRange(
        testUser.id,
        "2026-05-15",
        "2026-05-22",
      );
      const names = ings.map((i) => i.name).sort();
      expect(names).toEqual(["flour", "sugar"]);
    });

    it("skips meals already eaten, only when asked", async () => {
      const names = ["flour", "rice"];
      for (const name of names) {
        const recipe = await createRecipe(testUser.id);
        await tx
          .insert(recipeIngredients)
          .values({ recipeId: recipe.id, name, displayOrder: 0 });
        const [item] = await tx
          .insert(mealPlanItems)
          .values({
            userId: testUser.id,
            recipeId: recipe.id,
            plannedDate: "2026-05-16",
            mealType: "dinner",
          })
          .returning();
        if (name === "flour") {
          await tx.insert(dailyLogs).values({
            userId: testUser.id,
            recipeId: recipe.id,
            mealPlanItemId: item.id,
            servings: "1",
          });
        }
      }
      const shopFor = async (options?: { skipEaten: boolean }) =>
        (
          await getMealPlanIngredientsForDateRange(
            testUser.id,
            "2026-05-15",
            "2026-05-22",
            undefined,
            options,
          )
        )
          .map((i) => i.name)
          .sort();
      expect(await shopFor()).toEqual(names);
      expect(await shopFor({ skipEaten: true })).toEqual(["rice"]);
    });

    it("skips a soft-deleted recipe's ingredients", async () => {
      const recipe = await createRecipe(testUser.id);
      await tx
        .insert(recipeIngredients)
        .values([{ recipeId: recipe.id, name: "flour", displayOrder: 0 }]);
      await tx.insert(mealPlanItems).values({
        userId: testUser.id,
        recipeId: recipe.id,
        plannedDate: "2026-05-16",
        mealType: "dinner",
      });
      await tx
        .update(mealPlanRecipes)
        .set({ deletedAt: new Date() })
        .where(eq(mealPlanRecipes.id, recipe.id));

      const ings = await getMealPlanIngredientsForDateRange(
        testUser.id,
        "2026-05-15",
        "2026-05-22",
      );
      expect(ings).toEqual([]);
    });

    // Grocery rule (owner, 2026-11-08): whole batches by servings —
    // ceil(total planned servings / recipe yield). Each batch repeats the
    // recipe's ingredient rows so generateGroceryItems sums them.
    async function planRecipe(
      servingsPerItem: string[],
      recipeServings: number,
    ) {
      const recipe = await createRecipe(testUser.id, {
        servings: recipeServings,
      });
      await tx
        .insert(recipeIngredients)
        .values({ recipeId: recipe.id, name: "rice", displayOrder: 0 });
      await tx.insert(mealPlanItems).values(
        servingsPerItem.map((servings, i) => ({
          userId: testUser.id,
          recipeId: recipe.id,
          plannedDate: `2026-05-1${6 + i}`,
          mealType: "dinner",
          servings,
        })),
      );
    }

    it("counts one batch when planned servings fit in the recipe's yield (leftovers)", async () => {
      await planRecipe(["1", "1"], 2);
      const ings = await getMealPlanIngredientsForDateRange(
        testUser.id,
        "2026-05-15",
        "2026-05-22",
      );
      expect(ings.map((i) => i.name)).toEqual(["rice"]);
    });

    it("counts one batch per yield's worth of planned servings", async () => {
      await planRecipe(["2", "2"], 2);
      const ings = await getMealPlanIngredientsForDateRange(
        testUser.id,
        "2026-05-15",
        "2026-05-22",
      );
      expect(ings.map((i) => i.name)).toEqual(["rice", "rice"]);
    });

    it("rounds partial batches up", async () => {
      await planRecipe(["3"], 2);
      const ings = await getMealPlanIngredientsForDateRange(
        testUser.id,
        "2026-05-15",
        "2026-05-22",
      );
      expect(ings).toHaveLength(2);
    });
  });

  describe("getMealPlanIngredientsForDateRange family portions", () => {
    const range = ["2026-05-15", "2026-05-22"] as const;

    async function planAudience(
      audience: "self" | "shared" | "profile",
      recipeYield = 4,
    ) {
      const recipe = await createRecipe(testUser.id, {
        servings: recipeYield,
      });
      await tx
        .insert(recipeIngredients)
        .values({ recipeId: recipe.id, name: "rice", displayOrder: 0 });
      const profile =
        audience === "profile" ? await createProfile(testUser.id) : null;
      await tx.insert(mealPlanItems).values({
        userId: testUser.id,
        recipeId: recipe.id,
        plannedDate: "2026-05-16",
        mealType: "dinner",
        servings: "1",
        audience,
        familyProfileId: profile?.id ?? null,
      });
    }

    const count = async (family?: { active: boolean; profileCount: number }) =>
      (await getMealPlanIngredientsForDateRange(testUser.id, ...range, family))
        .length;

    it("shared meal, inactive: one batch", async () => {
      await planAudience("shared");
      expect(await count({ active: false, profileCount: 4 })).toBe(1);
      expect(await count()).toBe(1);
    });

    it("shared meal, active with 3 profiles: 4 portions, one batch", async () => {
      await planAudience("shared");
      expect(await count({ active: true, profileCount: 3 })).toBe(1);
    });

    it("shared meal, active with 4 profiles: 5 portions, two batches", async () => {
      await planAudience("shared");
      expect(await count({ active: true, profileCount: 4 })).toBe(2);
    });

    it("self meal is unchanged whatever family says", async () => {
      await planAudience("self");
      expect(await count({ active: true, profileCount: 7 })).toBe(1);
    });

    it("profile meal is included when active and absent when inactive", async () => {
      await planAudience("profile");
      expect(await count({ active: true, profileCount: 1 })).toBe(1);
      expect(await count({ active: false, profileCount: 1 })).toBe(0);
      expect(await count()).toBe(0);
    });
  });

  describe("getFrequentRecipesForMealType", () => {
    it("returns empty when no items match", async () => {
      const recipes = await getFrequentRecipesForMealType(
        testUser.id,
        "breakfast",
      );
      expect(recipes).toEqual([]);
    });

    it("returns recipes ordered by usage frequency for the meal type", async () => {
      const recipeA = await createRecipe(testUser.id, { title: "Eggs" });
      const recipeB = await createRecipe(testUser.id, { title: "Oats" });
      // recipeA used twice, recipeB once.
      await tx.insert(mealPlanItems).values([
        {
          userId: testUser.id,
          recipeId: recipeA.id,
          plannedDate: "2026-05-15",
          mealType: "breakfast",
        },
        {
          userId: testUser.id,
          recipeId: recipeA.id,
          plannedDate: "2026-05-16",
          mealType: "breakfast",
        },
        {
          userId: testUser.id,
          recipeId: recipeB.id,
          plannedDate: "2026-05-17",
          mealType: "breakfast",
        },
      ]);
      const result = await getFrequentRecipesForMealType(
        testUser.id,
        "breakfast",
      );
      expect(result.map((r) => r.id)).toEqual([recipeA.id, recipeB.id]);
    });
  });

  describe("getFrequentRecipesForMealType (family)", () => {
    it("ignores a family profile's own meals", async () => {
      const mine = await createRecipe(testUser.id, { title: "Eggs" });
      const kids = await createRecipe(testUser.id, { title: "Nuggets" });
      const profile = await createProfile(testUser.id);
      await tx.insert(mealPlanItems).values([
        {
          userId: testUser.id,
          recipeId: mine.id,
          plannedDate: "2026-05-15",
          mealType: "breakfast",
        },
        ...["2026-05-16", "2026-05-17", "2026-05-18"].map((d) => ({
          userId: testUser.id,
          recipeId: kids.id,
          plannedDate: d,
          mealType: "breakfast",
          audience: "profile" as const,
          familyProfileId: profile.id,
        })),
      ]);
      const result = await getFrequentRecipesForMealType(
        testUser.id,
        "breakfast",
      );
      expect(result.map((r) => r.id)).toEqual([mine.id]);
    });
  });

  describe("getPopularPicksByMealType", () => {
    // Popular picks count every user's rows by design, and each test's
    // transaction still sees rows a dev session has committed. So every
    // fixture title carries this run's id, the query reads past its default
    // top 5, and the assertions look only at this run's picks.
    const RUN_ID = randomUUID().slice(0, 8);
    const run = (title: string) => `${title} ${RUN_ID}`;
    async function picksOfThisRun() {
      const picks = await getPopularPicksByMealType(
        testUser.id,
        "dinner",
        10_000,
      );
      return picks.filter((p) => p.title.endsWith(` ${RUN_ID}`));
    }
    it("leaves out planned recipes that are not AI suggestions", async () => {
      const otherUser = await createTestUser(tx);
      const recipe = await createRecipe(otherUser.id, {
        title: run("Home Cooked"),
      });
      await tx.insert(mealPlanItems).values({
        userId: otherUser.id,
        recipeId: recipe.id,
        plannedDate: "2026-05-15",
        mealType: "dinner",
      });
      const picks = await picksOfThisRun();
      expect(picks).toEqual([]);
    });

    it("returns ai_suggestion recipes used by other users, grouped by recipe contents", async () => {
      const otherUser = await createTestUser(tx);
      const recipe = await createRecipe(otherUser.id, {
        title: run("Popular Bowl"),
        sourceType: "ai_suggestion",
        caloriesPerServing: "500",
      });
      await tx.insert(mealPlanItems).values({
        userId: otherUser.id,
        recipeId: recipe.id,
        plannedDate: "2026-05-15",
        mealType: "dinner",
      });

      const picks = await picksOfThisRun();
      expect(picks).toHaveLength(1);
      expect(picks[0].title).toBe(run("Popular Bowl"));
      expect(picks[0].pickCount).toBe(1);
    });

    it("returns the ingredients and steps of the newest saved copy, and nothing else of that row", async () => {
      const userA = await createTestUser(tx);
      const userB = await createTestUser(tx);
      const older = await createRecipe(userA.id, {
        title: run("Popular Bowl"),
        sourceType: "ai_suggestion",
        instructions: ["Old step"],
      });
      const newer = await createRecipe(userB.id, {
        title: run("Popular Bowl"),
        sourceType: "ai_suggestion",
        instructions: ["Cook rice", "Add toppings"],
      });
      await tx.insert(recipeIngredients).values([
        { recipeId: older.id, name: "old thing", displayOrder: 0 },
        {
          recipeId: newer.id,
          name: "rice",
          quantity: "1.50",
          unit: "cup",
          displayOrder: 0,
        },
        { recipeId: newer.id, name: "salt", displayOrder: 1 },
      ]);
      for (const r of [older, newer]) {
        await tx.insert(mealPlanItems).values({
          userId: r.userId,
          recipeId: r.id,
          plannedDate: "2026-05-15",
          mealType: "dinner",
        });
      }

      const picks = await picksOfThisRun();
      expect(picks).toHaveLength(1);
      expect(picks[0].instructions).toEqual(["Cook rice", "Add toppings"]);
      expect(picks[0].ingredients).toEqual([
        { name: "rice", quantity: "1.5", unit: "cup" },
        { name: "salt" },
      ]);
      expect(JSON.stringify(picks[0])).not.toContain(userA.id);
      expect(JSON.stringify(picks[0])).not.toContain(userB.id);
    });

    it("gives two picks that share a title each their own copy's steps", async () => {
      const userA = await createTestUser(tx);
      const userB = await createTestUser(tx);
      const light = await createRecipe(userA.id, {
        title: run("Bowl"),
        sourceType: "ai_suggestion",
        caloriesPerServing: "400",
        instructions: ["Light step"],
      });
      const hearty = await createRecipe(userB.id, {
        title: run("Bowl"),
        sourceType: "ai_suggestion",
        caloriesPerServing: "800",
        instructions: ["Hearty step"],
      });
      for (const r of [light, hearty]) {
        await tx.insert(mealPlanItems).values({
          userId: r.userId,
          recipeId: r.id,
          plannedDate: "2026-05-15",
          mealType: "dinner",
        });
      }

      const picks = await picksOfThisRun();
      expect(picks).toHaveLength(2);
      const byCalories = Object.fromEntries(
        picks.map((p) => [Number(p.calories), p.instructions]),
      );
      expect(byCalories[400]).toEqual(["Light step"]);
      expect(byCalories[800]).toEqual(["Hearty step"]);
    });

    it("still finds an older copy with steps behind many newer empty copies", async () => {
      const users = [];
      for (let i = 0; i < 7; i++) users.push(await createTestUser(tx));
      const usable = await createRecipe(users[0].id, {
        title: run("Crowded Bowl"),
        sourceType: "ai_suggestion",
        instructions: ["The real step"],
      });
      await tx.insert(mealPlanItems).values({
        userId: usable.userId,
        recipeId: usable.id,
        plannedDate: "2026-05-15",
        mealType: "dinner",
      });
      for (const u of users.slice(1)) {
        await createRecipe(u.id, {
          title: run("Crowded Bowl"),
          sourceType: "ai_suggestion",
          instructions: [],
        });
      }

      const picks = await picksOfThisRun();
      expect(picks).toHaveLength(1);
      expect(picks[0].instructions).toEqual(["The real step"]);
    });

    it("returns empty ingredients and steps when no saved copy has any", async () => {
      const otherUser = await createTestUser(tx);
      const recipe = await createRecipe(otherUser.id, {
        title: run("Bare Pick"),
        sourceType: "ai_suggestion",
        instructions: [],
      });
      await tx.insert(mealPlanItems).values({
        userId: otherUser.id,
        recipeId: recipe.id,
        plannedDate: "2026-05-15",
        mealType: "dinner",
      });
      const picks = await picksOfThisRun();
      expect(picks).toHaveLength(1);
      expect(picks[0].ingredients).toEqual([]);
      expect(picks[0].instructions).toEqual([]);
    });

    it("excludes the requesting user's own ai_suggestion picks", async () => {
      const recipe = await createRecipe(testUser.id, {
        title: run("Own AI Recipe"),
        sourceType: "ai_suggestion",
      });
      await tx.insert(mealPlanItems).values({
        userId: testUser.id,
        recipeId: recipe.id,
        plannedDate: "2026-05-15",
        mealType: "dinner",
      });
      const picks = await picksOfThisRun();
      expect(picks).toEqual([]);
    });
  });
});
