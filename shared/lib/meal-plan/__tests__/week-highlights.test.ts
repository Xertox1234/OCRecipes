import { describe, it, expect } from "vitest";
import type { WeekPlanMeal } from "../../../schemas/week-plan";
import { weekHighlights } from "../week-highlights";

const TODAY = "2026-12-22";
let id = 0;
const meal = (
  day: number,
  mealType: string,
  name: string,
  over: Partial<WeekPlanMeal> = {},
): WeekPlanMeal => ({
  id: ++id,
  plannedDate: `2026-12-${day}`,
  mealType,
  name,
  servings: 1,
  calories: 500,
  recipeId: null,
  imageUrl: null,
  minutes: null,
  audience: "self",
  familyProfileId: null,
  eaten: false,
  ...over,
});
const names = (meals: WeekPlanMeal[]) => {
  const { hero, next } = weekHighlights(meals, TODAY);
  return [hero?.name ?? null, ...next.map((m) => m.name)];
};

describe("weekHighlights", () => {
  it("leads with tonight's dinner, then the next three days' dinners", () => {
    expect(
      names([
        meal(22, "lunch", "Soup"),
        meal(22, "dinner", "Salmon"),
        meal(23, "dinner", "Tacos"),
        meal(24, "breakfast", "Oats"),
        meal(24, "dinner", "Curry"),
        meal(26, "dinner", "Pizza"),
        meal(27, "dinner", "Stew"),
      ]),
    ).toEqual(["Salmon", "Tacos", "Curry", "Pizza"]);
  });

  it("uses a day's first uneaten meal when no dinner is planned", () => {
    expect(
      names([
        meal(22, "breakfast", "Oats", { eaten: true }),
        meal(22, "lunch", "Soup"),
        meal(22, "snack", "Apple"),
      ]),
    ).toEqual(["Soup"]);
  });

  it("moves on to the next day once dinner is eaten", () => {
    expect(
      names([
        meal(22, "dinner", "Salmon", { eaten: true }),
        meal(22, "snack", "Apple"),
        meal(23, "dinner", "Tacos"),
      ]),
    ).toEqual(["Tacos"]);
  });

  it("shows the second of two dinners while it is still to eat", () => {
    expect(
      names([
        meal(22, "dinner", "Salmon", { eaten: true }),
        meal(22, "dinner", "Salad"),
      ]),
    ).toEqual(["Salad"]);
  });

  it("passes over a meal planned for one family member", () => {
    expect(
      names([
        meal(22, "lunch", "Soup"),
        meal(22, "dinner", "Sam's pasta", {
          audience: "profile",
          familyProfileId: 2,
        }),
        meal(23, "dinner", "Tacos", { audience: "shared" }),
      ]),
    ).toEqual(["Soup", "Tacos"]);
  });

  it("ignores days already gone, as a saved card opened later has", () => {
    expect(
      names([meal(21, "dinner", "Old"), meal(23, "dinner", "Tacos")]),
    ).toEqual(["Tacos"]);
  });

  it("has nothing to lead with when nothing is left to eat", () => {
    expect(weekHighlights([], TODAY)).toEqual({ hero: null, next: [] });
    expect(names([meal(22, "dinner", "Salmon", { eaten: true })])).toEqual([
      null,
    ]);
  });
});
