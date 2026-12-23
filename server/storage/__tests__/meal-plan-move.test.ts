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
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import type * as schema from "@shared/schema";
import { familyProfiles, mealPlanItems, mealPlanRecipes } from "@shared/schema";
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

const { moveMealPlanItem } = await import("../meal-plan-move");
const { createMealPlanFromSuggestions } = await import(
  "../meal-plan-recipes-crud"
);
const {
  addMealPlanItem,
  createMealPlanConfirmLog,
  deleteMealPlanConfirmLog,
  getMealPlanItems,
  getMealPlanItemSummaries,
  getUneatenPlannedMeals,
} = await import("../meal-plan-items");

const THURSDAY = "2026-05-14";
const FRIDAY = "2026-05-15";

let tx: NodePgDatabase<typeof schema>;
let user: schema.User;

async function plan(
  overrides: Partial<typeof mealPlanItems.$inferInsert> = {},
): Promise<schema.MealPlanItem> {
  const userId = overrides.userId ?? user.id;
  const [recipe] = await tx
    .insert(mealPlanRecipes)
    .values({ userId, title: "Stew" })
    .returning();
  const [item] = await tx
    .insert(mealPlanItems)
    .values({
      userId,
      recipeId: recipe.id,
      plannedDate: THURSDAY,
      mealType: "dinner",
      ...overrides,
    })
    .returning();
  return item;
}

async function read(id: number) {
  const [row] = await tx
    .select()
    .from(mealPlanItems)
    .where(eq(mealPlanItems.id, id));
  return row;
}

describe("moveMealPlanItem", () => {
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

  it("moves the meal to an empty day and keeps everything else", async () => {
    const [profile] = await tx
      .insert(familyProfiles)
      .values({ userId: user.id, name: "Sam" })
      .returning();
    const item = await plan({
      servings: "2",
      sortOrder: 3,
      audience: "profile",
      familyProfileId: profile.id,
    });

    const result = await moveMealPlanItem(item.id, user.id, FRIDAY);

    const expected = { ...item, plannedDate: FRIDAY, sortOrder: 0 };
    expect(result).toEqual({ status: "moved", item: expected });
    expect(await read(item.id)).toEqual(expected);
  });

  it("goes after the meals already in that slot, even with a lower id", async () => {
    const item = await plan();
    const first = await plan({ plannedDate: FRIDAY, sortOrder: 0 });
    const second = await plan({ plannedDate: FRIDAY, sortOrder: 4 });
    // Neither another slot nor another user's day counts.
    await plan({ plannedDate: FRIDAY, mealType: "lunch", sortOrder: 9 });
    const other = await createTestUser(tx);
    await plan({ userId: other.id, plannedDate: FRIDAY, sortOrder: 9 });

    await moveMealPlanItem(item.id, user.id, FRIDAY);

    expect((await read(item.id)).sortOrder).toBe(5);
    expect(await read(first.id)).toEqual(first);
    expect(await read(second.id)).toEqual(second);
  });

  it("is listed after them everywhere, even when it was planned first", async () => {
    const item = await plan({ createdAt: new Date("2026-05-01T10:00:00Z") });
    const there = await plan({
      plannedDate: FRIDAY,
      createdAt: new Date("2026-05-02T10:00:00Z"),
    });

    await moveMealPlanItem(item.id, user.id, FRIDAY);

    const ids = (rows: { id: number }[]) => rows.map((r) => r.id);
    const inOrder = [there.id, item.id];
    expect
      .soft(ids(await getMealPlanItems(user.id, FRIDAY, FRIDAY)))
      .toEqual(inOrder);
    expect
      .soft(ids(await getMealPlanItemSummaries(user.id, FRIDAY, FRIDAY)))
      .toEqual(inOrder);
    expect
      .soft(ids(await getUneatenPlannedMeals(user.id, FRIDAY)))
      .toEqual(inOrder);
  });

  it("a meal added later goes last, whichever way it is added", async () => {
    const moved = await plan();
    const there = await plan({ plannedDate: FRIDAY });
    await moveMealPlanItem(moved.id, user.id, FRIDAY);

    const slot = { userId: user.id, plannedDate: FRIDAY, mealType: "dinner" };
    const added = await addMealPlanItem({ ...slot, recipeId: there.recipeId });
    const [suggested] = await createMealPlanFromSuggestions([
      {
        recipe: { userId: user.id, title: "Suggested stew" },
        ingredients: [],
        planItem: slot,
      },
    ]);

    const rows = await getMealPlanItems(user.id, FRIDAY, FRIDAY);
    expect(rows.map((row) => row.id)).toEqual([
      there.id,
      moved.id,
      added?.id,
      suggested.mealPlanItemId,
    ]);
  });

  it("lists the day from breakfast to snack, each in its own order", async () => {
    const snack = await plan({ mealType: "snack" });
    const dinner = await plan();
    const second = await plan({ mealType: "breakfast", sortOrder: 1 });
    const first = await plan({ mealType: "breakfast", sortOrder: 0 });
    const lunch = await plan({ mealType: "lunch" });

    const inOrder = [first.id, second.id, lunch.id, dinner.id, snack.id];
    const uneaten = await getUneatenPlannedMeals(user.id, THURSDAY);
    expect(uneaten.map((row) => row.id)).toEqual(inOrder);
    const rows = await getMealPlanItems(user.id, THURSDAY, THURSDAY);
    expect(rows.map((row) => row.id)).toEqual(inOrder);
  });

  it("leaves a meal already on that day as it is", async () => {
    const item = await plan({ sortOrder: 0 });
    await plan({ sortOrder: 1 });

    expect(await moveMealPlanItem(item.id, user.id, THURSDAY)).toEqual({
      status: "moved",
      item,
    });
    expect(await read(item.id)).toEqual(item);
  });

  it("refuses a logged meal until the log is undone", async () => {
    const item = await plan();
    await createMealPlanConfirmLog(item.id, user.id);

    expect(await moveMealPlanItem(item.id, user.id, FRIDAY)).toEqual({
      status: "confirmed",
    });
    expect(await read(item.id)).toEqual(item);

    await deleteMealPlanConfirmLog(item.id, user.id);
    expect((await moveMealPlanItem(item.id, user.id, FRIDAY)).status).toBe(
      "moved",
    );
  });

  it("does not find another user's meal", async () => {
    const other = await createTestUser(tx);
    const theirs = await plan({ userId: other.id });

    expect(await moveMealPlanItem(theirs.id, user.id, FRIDAY)).toEqual({
      status: "not_found",
    });
    expect(await read(theirs.id)).toEqual(theirs);
  });
});
