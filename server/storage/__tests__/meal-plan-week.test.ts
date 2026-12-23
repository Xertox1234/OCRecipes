import {
  describe,
  it,
  expect,
  beforeEach,
  afterEach,
  afterAll,
  vi,
} from "vitest";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import type * as schema from "@shared/schema";
import {
  dailyLogs,
  familyProfiles,
  mealPlanItems,
  mealPlanRecipes,
  scannedItems,
} from "@shared/schema";
import {
  setupTestTransaction,
  rollbackTestTransaction,
  closeTestPool,
  createTestUser,
  getTestTx,
} from "../../../test/db-test-utils";

vi.mock("../../db", () => ({
  get db() {
    return getTestTx();
  },
}));

const { getPlannedMealsInRange } = await import("../meal-plan-week");

const MONDAY = "2026-12-21";
const TUESDAY = "2026-12-22";
const SUNDAY = "2026-12-27";

let tx: NodePgDatabase<typeof schema>;
let user: schema.User;

async function plan(
  title: string,
  item: Partial<typeof mealPlanItems.$inferInsert> = {},
  recipe: Partial<typeof mealPlanRecipes.$inferInsert> = {},
): Promise<schema.MealPlanItem> {
  const userId = item.userId ?? user.id;
  const [saved] = await tx
    .insert(mealPlanRecipes)
    .values({ userId, title, ...recipe })
    .returning();
  const [row] = await tx
    .insert(mealPlanItems)
    .values({
      userId,
      recipeId: saved.id,
      plannedDate: MONDAY,
      mealType: "dinner",
      ...item,
    })
    .returning();
  return row;
}

const read = (includeProfileMeals = false) =>
  getPlannedMealsInRange(user.id, MONDAY, SUNDAY, { includeProfileMeals });
const names = async (includeProfileMeals = false) =>
  (await read(includeProfileMeals)).map((m) => m.name);

describe("getPlannedMealsInRange", () => {
  beforeEach(async () => {
    tx = await setupTestTransaction();
    user = await createTestUser(tx);
  });
  afterEach(async () => {
    await rollbackTestTransaction();
  });
  afterAll(async () => {
    await closeTestPool();
  });

  it("gives a recipe's picture, times and calories for the servings planned", async () => {
    const item = await plan(
      "Lemon salmon",
      { servings: "2" },
      {
        imageUrl: "https://img.test/salmon.jpg",
        prepTimeMinutes: 10,
        cookTimeMinutes: 15,
        caloriesPerServing: "260",
      },
    );
    const [meal, ...rest] = await read();
    expect(rest).toEqual([]);
    expect(meal).toMatchObject({
      id: item.id,
      plannedDate: MONDAY,
      mealType: "dinner",
      name: "Lemon salmon",
      recipeId: item.recipeId,
      imageUrl: "https://img.test/salmon.jpg",
      prepTimeMinutes: 10,
      cookTimeMinutes: 15,
      audience: "self",
      familyProfileId: null,
      eaten: false,
    });
    expect(Number(meal.servings)).toBe(2);
    expect(Number(meal.calories)).toBe(520);
  });

  const planScan = async (scan: Partial<typeof scannedItems.$inferInsert>) => {
    const [row] = await tx
      .insert(scannedItems)
      .values({
        userId: user.id,
        productName: "Oat bar",
        calories: "190",
        ...scan,
      })
      .returning();
    await tx.insert(mealPlanItems).values({
      userId: user.id,
      scannedItemId: row.id,
      plannedDate: MONDAY,
      mealType: "snack",
    });
  };

  it("gives a scanned food its name, picture and calories, with no recipe", async () => {
    await planScan({ imageUrl: "https://img.test/oat-bar.jpg" });
    const [meal] = await read();
    expect(meal).toMatchObject({
      name: "Oat bar",
      recipeId: null,
      imageUrl: "https://img.test/oat-bar.jpg",
    });
    expect(Number(meal.calories)).toBe(190);
  });

  it("leaves out a meal whose scan was discarded", async () => {
    await planScan({ discardedAt: new Date() });
    expect(await names()).toEqual([]);
  });

  it("lists both end days, by day and then breakfast to snack", async () => {
    await plan("Sunday dinner", { plannedDate: SUNDAY });
    await plan("Snack", { mealType: "snack" });
    await plan("Second dinner", { sortOrder: 1 });
    await plan("First dinner", { sortOrder: 0 });
    await plan("Breakfast", { mealType: "breakfast" });
    await plan("Day before", { plannedDate: "2026-12-20" });
    await plan("Day after", { plannedDate: "2026-12-28" });
    expect(await names()).toEqual([
      "Breakfast",
      "First dinner",
      "Second dinner",
      "Snack",
      "Sunday dinner",
    ]);
  });

  it("marks a meal eaten whatever day it was logged on", async () => {
    const eaten = await plan("Eaten a day late");
    await plan("Still to eat", { plannedDate: TUESDAY });
    await tx.insert(dailyLogs).values({
      userId: user.id,
      recipeId: eaten.recipeId,
      mealPlanItemId: eaten.id,
      source: "meal_plan_confirm",
      loggedAt: new Date(`${TUESDAY}T18:00:00Z`),
    });
    expect((await read()).map((m) => [m.name, m.eaten])).toEqual([
      ["Eaten a day late", true],
      ["Still to eat", false],
    ]);
  });

  it("leaves out one family member's meals unless asked", async () => {
    const [profile] = await tx
      .insert(familyProfiles)
      .values({ userId: user.id, name: "Sam" })
      .returning();
    await plan("For everyone", { audience: "shared" });
    await plan("For Sam", {
      audience: "profile",
      familyProfileId: profile.id,
      sortOrder: 1,
    });
    expect(await names()).toEqual(["For everyone"]);
    // The default, for a caller that says nothing.
    const unasked = await getPlannedMealsInRange(user.id, MONDAY, SUNDAY);
    expect(unasked.map((m) => m.name)).toEqual(["For everyone"]);
    expect(
      (await read(true)).map((m) => [m.audience, m.familyProfileId]),
    ).toEqual([
      ["shared", null],
      ["profile", profile.id],
    ]);
  });

  it("never gives another user's meals", async () => {
    const other = await createTestUser(tx);
    await plan("Theirs", { userId: other.id });
    expect(await names()).toEqual([]);
  });

  it("leaves out a meal whose recipe was deleted", async () => {
    await plan("Gone", {}, { deletedAt: new Date() });
    expect(await names()).toEqual([]);
  });
});
