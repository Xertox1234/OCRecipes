import { dayLogHead, dayLogRows } from "../day-log-utils";
import type { DayLogItem, DayPlannedMeal } from "@shared/schemas/day-log";

const totals = { calories: 1155.4, protein: 60, carbs: 145, fat: 38 };
const goals = { calories: 2100, protein: 130, carbs: 230, fat: 70 };

const item = (over: Partial<DayLogItem> = {}): DayLogItem => ({
  id: 1,
  mealPlanItemId: null,
  name: "Yogurt bowl",
  mealType: "breakfast",
  servings: 1,
  calories: 410,
  protein: 20,
  carbs: 50,
  fat: 12,
  loggedAt: "2026-12-22T08:00:00.000Z",
  ...over,
});
const meal = (over: Partial<DayPlannedMeal> = {}): DayPlannedMeal => ({
  id: 9,
  name: "Lemon salmon",
  mealType: "dinner",
  servings: 1,
  calories: 520,
  forFamily: false,
  ...over,
});

describe("dayLogHead", () => {
  it("shows calories against the goal and how full the bar is", () => {
    const head = dayLogHead(totals, goals);
    expect(head.calories).toBe("1,155");
    expect(head.goal).toBe("of 2,100");
    expect(head.fraction).toBeCloseTo(0.55, 2);
    expect(head.spoken).toBe("1,155 of 2,100 calories");
  });

  it("gives each macro its goal", () => {
    expect(dayLogHead(totals, goals).macros[0]).toEqual({
      key: "protein",
      label: "Protein",
      value: 60,
      unit: "/ 130 g",
      spokenUnit: "of 130 grams",
    });
  });

  it("shows the amount alone when there is no goal", () => {
    const head = dayLogHead(totals, { ...goals, calories: 0, fat: 0 });
    expect(head.goal).toBeNull();
    expect(head.fraction).toBe(0);
    expect(head.spoken).toBe("1,155 calories");
    expect(head.macros[2]).toMatchObject({ unit: "g", spokenUnit: "grams" });
  });

  it("fills the bar and says nothing more when over the goal", () => {
    const head = dayLogHead({ ...totals, calories: 2500 }, goals);
    expect(head.fraction).toBe(1);
    expect(head.spoken).toBe("2,500 of 2,100 calories");
  });
});

describe("dayLogRows", () => {
  it("lists logged meals first, then planned ones marked planned", () => {
    const rows = dayLogRows([item()], [meal()], true);
    expect(rows).toEqual([
      {
        key: "log-1",
        planItemId: null,
        name: "Yogurt bowl",
        caption: "Breakfast",
        calories: "410",
        spoken: "Breakfast, Yogurt bowl, 410 calories",
        action: null,
      },
      {
        key: "plan-9",
        planItemId: 9,
        name: "Lemon salmon",
        caption: "Dinner · planned, 520 cal",
        calories: null,
        spoken: "Dinner, planned, Lemon salmon, 520 calories",
        action: "log",
      },
    ]);
  });

  it("offers Undo for a meal logged from the plan, in the same row", () => {
    const [row] = dayLogRows([item({ mealPlanItemId: 9 })], [], true);
    expect(row).toMatchObject({
      key: "plan-9",
      planItemId: 9,
      action: "undo",
    });
  });

  it("has no Log it for a family member's meal", () => {
    const [row] = dayLogRows([], [meal({ forFamily: true })], true);
    expect(row.action).toBeNull();
    expect(row.caption).toBe("Dinner · planned for family, 520 cal");
  });

  it("offers nothing on a card that only shows", () => {
    const rows = dayLogRows([item({ mealPlanItemId: 3 })], [meal()], false);
    expect(rows.map((r) => r.action)).toEqual([null, null]);
  });

  it("copes with a missing name, meal and calories", () => {
    const [logged, planned] = dayLogRows(
      [item({ name: null, mealType: null, calories: null })],
      [meal({ calories: null })],
      true,
    );
    expect(logged).toMatchObject({
      name: "Logged food",
      caption: null,
      calories: null,
      spoken: "Logged food",
    });
    expect(planned.caption).toBe("Dinner · planned");
  });
});
