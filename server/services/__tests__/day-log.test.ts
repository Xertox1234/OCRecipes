import { describe, it, expect, vi, beforeEach } from "vitest";
import { coachBlockSchema } from "@shared/schemas/coach-blocks";
import { DAY_LOG_CARD_MAX_ROWS } from "@shared/schemas/day-log";
import { storage } from "../../storage";
import { cardTurnFlags } from "../coach-pro-chat/card-request";
import { validateBlocks } from "../coach-blocks";
import { buildDayLogBlock } from "../day-log";

vi.mock("../../storage", () => ({
  storage: {
    getDailySummary: vi.fn(),
    getDailyLogItems: vi.fn(),
    getUneatenPlannedMeals: vi.fn(),
  },
}));

// 03:30 UTC on the 27th is still the 26th in Los Angeles.
const ctx = {
  userId: "1",
  tz: "America/Los_Angeles",
  now: new Date("2026-11-27T03:30:00Z"),
  user: {
    dailyCalorieGoal: 2100,
    dailyProteinGoal: 140,
    dailyCarbsGoal: 230,
    dailyFatGoal: 70,
  },
};
const logged = {
  id: 7,
  mealPlanItemId: null,
  name: "Oat bar",
  mealType: "breakfast",
  servings: "2.00",
  calories: 400,
  protein: 20,
  carbs: 50,
  fat: null,
  loggedAt: new Date("2026-11-26T16:00:00Z"),
};
const planned = {
  id: 3,
  name: "Lentil soup",
  mealType: "dinner",
  servings: "1.00",
  calories: "300",
  forFamily: false,
};

describe("buildDayLogBlock", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(storage.getDailySummary).mockResolvedValue({
      totalCalories: 400,
      totalProtein: 20,
      totalCarbs: 50,
      totalFat: 0,
      itemCount: 1,
    });
    vi.mocked(storage.getDailyLogItems).mockResolvedValue([logged]);
    vi.mocked(storage.getUneatenPlannedMeals).mockResolvedValue([planned]);
  });

  it("is the user's local day: totals, goals, meals eaten and meals planned", async () => {
    const block = await buildDayLogBlock("today", ctx);
    expect(block).toEqual({
      type: "day_log",
      date: "2026-11-26",
      snapshot: {
        totals: { calories: 400, protein: 20, carbs: 50, fat: 0 },
        goals: { calories: 2100, protein: 140, carbs: 230, fat: 70 },
        items: [
          { ...logged, servings: 2, loggedAt: "2026-11-26T16:00:00.000Z" },
        ],
        planned: [{ ...planned, servings: 1, calories: 300 }],
      },
    });
    expect(storage.getUneatenPlannedMeals).toHaveBeenCalledWith(
      "1",
      "2026-11-26",
    );
  });

  it("trims a very long day instead of making a card that can't be saved", async () => {
    vi.mocked(storage.getDailyLogItems).mockResolvedValue(
      Array.from({ length: 200 }, (_, i) => ({
        ...logged,
        id: i + 1,
        name: "x".repeat(5000),
        calories: -5,
      })),
    );
    vi.mocked(storage.getUneatenPlannedMeals).mockResolvedValue(
      Array.from({ length: 200 }, (_, i) => ({
        ...planned,
        id: i + 1,
        name: "y".repeat(5000),
      })),
    );
    const block = await buildDayLogBlock("yesterday", ctx);
    expect(block.date).toBe("2026-11-25");
    expect(block.snapshot.items).toHaveLength(DAY_LOG_CARD_MAX_ROWS);
    expect(block.snapshot.items[0]!.name).toBe("x".repeat(200));
    expect(block.snapshot.planned).toHaveLength(DAY_LOG_CARD_MAX_ROWS);
    expect(block.snapshot.planned[0]!.name).toBe("y".repeat(200));
    expect(coachBlockSchema.safeParse(block).success).toBe(true);
  });

  // Half an emoji is refused by jsonb, and the whole reply would be lost.
  it("never cuts a long name in the middle of an emoji", async () => {
    vi.mocked(storage.getDailyLogItems).mockResolvedValue([
      { ...logged, name: `${"x".repeat(199)}😀 stew` },
    ]);
    vi.mocked(storage.getUneatenPlannedMeals).mockResolvedValue([
      { ...planned, name: `${"y".repeat(199)}😀 stew` },
    ]);
    const block = await buildDayLogBlock("today", ctx);
    expect(block.snapshot.items[0]!.name).toBe("x".repeat(199));
    expect(block.snapshot.planned[0]!.name).toBe("y".repeat(199));
  });

  it("is dropped when the model writes one itself", async () => {
    expect(validateBlocks([await buildDayLogBlock("today", ctx)])).toEqual([]);
  });
});

describe("the day log flag", () => {
  const flags = (cardKinds: ("day_log" | "day_progress")[]) =>
    cardTurnFlags(
      { writeCards: true, cardKinds },
      { pantryTracking: true, familyProfiles: false },
      false,
    );

  it("stays off for an app that draws only the older day card", () => {
    expect(flags(["day_progress"])).toMatchObject({
      dayProgressCard: true,
      dayLogCard: false,
    });
  });

  it("lets the Coach ask for the day's card in an app that draws only the day log", () => {
    expect(flags(["day_log"])).toMatchObject({
      dayProgressCard: true,
      dayLogCard: true,
    });
  });
});
