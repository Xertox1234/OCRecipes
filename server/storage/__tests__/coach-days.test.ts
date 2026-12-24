import {
  describe,
  it,
  expect,
  beforeEach,
  afterEach,
  afterAll,
  vi,
} from "vitest";
import { ZodError } from "zod";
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
  dailyLogs,
  groceryLists,
  mealPlanItems,
  mealPlanRecipes,
  savedItems,
  scannedItems,
} from "@shared/schema";

vi.mock("../../db", () => ({
  get db() {
    return getTestTx();
  },
}));

const { getCoachDays } = await import("../coach-days");

// No clock changes there, so a new time zone rule can't move these midnights.
const TZ = "America/Phoenix";

let tx: NodePgDatabase<typeof schema>;
let user: schema.User;

/** A chat with one message at each time. */
async function chat(
  at: string[],
  { userId = user.id, type = "coach", role = "user" } = {},
) {
  const [c] = await tx
    .insert(chatConversations)
    .values({ userId, title: "c", type: type as "coach" })
    .returning();
  await tx.insert(chatMessages).values(
    at.map((t) => ({
      conversationId: c.id,
      role,
      content: "hi",
      createdAt: new Date(t),
    })),
  );
}

async function food(
  at: string,
  mealType: string | null,
  { userId = user.id, discarded = false } = {},
) {
  const [item] = await tx
    .insert(scannedItems)
    .values({
      userId,
      productName: "Eggs",
      discardedAt: discarded ? new Date() : null,
    })
    .returning();
  await tx.insert(dailyLogs).values({
    userId,
    scannedItemId: item.id,
    mealType,
    loggedAt: new Date(at),
  });
  return item;
}

/** A recipe and an activity saved, two meals planned and a list made. */
async function saveAndPlan(userId: string, at: string) {
  const createdAt = new Date(at);
  const save = { userId, title: "Chili", createdAt };
  await tx.insert(savedItems).values([
    { ...save, type: "recipe" },
    { ...save, type: "activity" },
  ]);
  const [item] = await tx
    .insert(scannedItems)
    .values({ userId, productName: "Eggs" })
    .returning();
  const plan = {
    userId,
    scannedItemId: item.id,
    mealType: "dinner",
    createdAt,
  };
  await tx.insert(mealPlanItems).values([
    { ...plan, plannedDate: "2026-12-14" },
    { ...plan, plannedDate: "2027-01-03" },
  ]);
  await tx.insert(groceryLists).values({
    userId,
    title: "This week",
    dateRangeStart: "2026-12-14",
    dateRangeEnd: "2026-12-20",
    createdAt,
  });
}

const day = (date: string, rest: object = {}) => ({
  date,
  chat: false,
  meals: 0,
  recipes: 0,
  planned: 0,
  lists: 0,
  ...rest,
});

describe("getCoachDays", () => {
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

  it("has nothing for a month with nothing", async () => {
    expect(await getCoachDays(user.id, "2026-12", TZ)).toEqual([]);
  });

  it("puts each thing on the day it was where the phone is, months apart", async () => {
    // Midnight in Phoenix is 07:00 UTC.
    await chat([
      "2026-12-01T06:59:59Z",
      "2026-12-01T07:00:00Z",
      "2026-12-16T06:59:59Z",
      "2027-01-01T06:59:59Z",
      "2027-01-01T07:00:00Z",
    ]);
    await food("2026-12-16T07:00:00Z", "dinner");
    expect(await getCoachDays(user.id, "2026-12", TZ)).toEqual([
      day("2026-12-01", { chat: true }),
      day("2026-12-15", { chat: true }),
      day("2026-12-16", { meals: 1 }),
      day("2026-12-31", { chat: true }),
    ]);
  });

  it("counts meals, not foods, and leaves out what the day log does", async () => {
    await food("2026-12-10T15:00:00Z", "breakfast");
    await food("2026-12-10T15:01:00Z", "breakfast");
    await food("2026-12-10T20:00:00Z", "lunch");
    await food("2026-12-10T21:00:00Z", null);
    await food("2026-12-10T22:00:00Z", null);
    await food("2026-12-11T15:00:00Z", "lunch", { discarded: true });
    expect(await getCoachDays(user.id, "2026-12", TZ)).toEqual([
      day("2026-12-10", { meals: 3 }),
    ]);
  });

  it("counts recipes saved, meals planned and lists made on that day", async () => {
    await saveAndPlan(user.id, "2026-12-10T20:00:00Z");
    expect(await getCoachDays(user.id, "2026-12", TZ)).toEqual([
      day("2026-12-10", { recipes: 1, planned: 2, lists: 1 }),
    ]);
  });

  it("counts a logged recipe as a meal", async () => {
    const [recipe] = await tx
      .insert(mealPlanRecipes)
      .values({ userId: user.id, title: "Chili" })
      .returning();
    await tx.insert(dailyLogs).values({
      userId: user.id,
      recipeId: recipe.id,
      mealType: "dinner",
      loggedAt: new Date("2026-12-10T20:00:00Z"),
    });
    expect(await getCoachDays(user.id, "2026-12", TZ)).toEqual([
      day("2026-12-10", { meals: 1 }),
    ]);
  });

  it("keeps to midnight when the clocks change", async () => {
    // New York goes from UTC-4 to UTC-5 on 1 November: that day has 25 hours.
    await chat(["2026-11-02T04:59:59Z"]);
    await food("2026-11-02T05:00:00Z", "dinner");
    expect(await getCoachDays(user.id, "2026-11", "America/New_York")).toEqual([
      day("2026-11-01", { chat: true }),
      day("2026-11-02", { meals: 1 }),
    ]);
  });

  it("marks only days the Coach chat can open at", async () => {
    await chat(["2026-12-05T20:00:00Z"], { type: "recipe" });
    await chat(["2026-12-06T20:00:00Z"], { role: "system" });
    await chat(["2026-12-07T20:00:00Z"], { role: "assistant" });
    expect(await getCoachDays(user.id, "2026-12", TZ)).toEqual([
      day("2026-12-07", { chat: true }),
    ]);
  });

  it("never shows another user's days", async () => {
    const other = await createTestUser(tx);
    await chat(["2026-12-05T20:00:00Z"], { userId: other.id });
    await food("2026-12-05T20:00:00Z", "lunch", { userId: other.id });
    await saveAndPlan(other.id, "2026-12-05T20:00:00Z");
    expect(await getCoachDays(user.id, "2026-12", TZ)).toEqual([]);
  });

  it("calls a row it can't read our own error, not the caller's", async () => {
    const execute = vi.spyOn(tx, "execute").mockResolvedValueOnce({
      rows: [{ kind: "meals", day: 5, n: "2" }],
      command: "SELECT",
      rowCount: 1,
      oid: 0,
      fields: [],
    });
    const read = getCoachDays(user.id, "2026-12", TZ);
    await expect(read).rejects.toThrow(/coach days/);
    // The route answers a ZodError with 400 and logs nothing.
    await expect(read).rejects.not.toBeInstanceOf(ZodError);
    execute.mockRestore();
  });
});
