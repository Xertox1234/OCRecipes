import type { WeekPlanMeal } from "@shared/schemas/week-plan";
import { weekCardMeals } from "../week-plan-utils";

const TODAY = "2026-12-22"; // a Tuesday
const meal = (over: Partial<WeekPlanMeal>): WeekPlanMeal => ({
  id: 1,
  plannedDate: TODAY,
  mealType: "dinner",
  name: "Lemon salmon",
  servings: 1,
  calories: 520.4,
  recipeId: 7,
  imageUrl: null,
  minutes: 25,
  audience: "self",
  familyProfileId: null,
  eaten: false,
  ...over,
});
const hero = (over: Partial<WeekPlanMeal>) =>
  weekCardMeals([meal(over)], TODAY).hero!;

describe("weekCardMeals", () => {
  it("has no meals when none are left to eat", () => {
    expect(weekCardMeals([], TODAY)).toEqual({ hero: null, next: [] });
    expect(weekCardMeals([meal({ eaten: true })], TODAY).hero).toBeNull();
  });

  it.each([
    [TODAY, "dinner", "Tonight"],
    [TODAY, "lunch", "Lunch today"],
    ["2026-12-23", "dinner", "Tomorrow"],
    ["2026-12-23", "snack", "Snack tomorrow"],
    ["2026-12-25", "dinner", "Friday"],
    ["2026-12-25", "breakfast", "Breakfast Friday"],
  ])("names the time of a meal on %s, %s", (plannedDate, mealType, when) => {
    expect(hero({ plannedDate, mealType }).when).toBe(when);
  });

  it("gives calories and time, and says them in full", () => {
    expect(hero({})).toMatchObject({
      name: "Lemon salmon",
      detail: "520 cal · 25 min",
      spoken: "Tonight, Lemon salmon, 520 calories, 25 minutes",
    });
  });

  it("leaves out what isn't known rather than show a zero", () => {
    expect(hero({ calories: null }).detail).toBe("25 min");
    expect(hero({ calories: null, minutes: null })).toMatchObject({
      detail: null,
      spoken: "Tonight, Lemon salmon",
    });
  });

  it("says when a meal is for the household", () => {
    expect(hero({ audience: "shared" })).toMatchObject({
      detail: "520 cal · 25 min · for everyone",
      spoken: "Tonight, Lemon salmon, 520 calories, 25 minutes, for everyone",
    });
  });
});
