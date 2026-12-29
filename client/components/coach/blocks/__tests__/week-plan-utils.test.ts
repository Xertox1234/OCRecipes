import type { WeekPlanMeal } from "@shared/schemas/week-plan";
import { weekCardDays } from "../week-plan-utils";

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
const card = (...meals: Partial<WeekPlanMeal>[]) =>
  weekCardDays(meals.map(meal), TODAY);
const only = (over: Partial<WeekPlanMeal>) => card(over).days[0].meals[0];

describe("weekCardDays", () => {
  it("has nothing to show when no meal is left to eat", () => {
    const none = { days: [], summary: null, pictures: [] };
    expect(card()).toEqual(none);
    expect(card({ eaten: true })).toEqual(none);
    expect(card({ plannedDate: "2026-12-21" })).toEqual(none);
    // For one family member: the full week shows it.
    expect(card({ audience: "profile", familyProfileId: 4 })).toEqual(none);
  });

  it("has each day with a meal, by its name, with its count", () => {
    const { days, summary } = card(
      { id: 1, mealType: "breakfast" },
      { id: 2 },
      { id: 3, plannedDate: "2026-12-23" },
      { id: 4, plannedDate: "2026-12-25" },
    );
    expect(days.map(({ title, count }) => [title, count])).toEqual([
      ["Today", "2"],
      ["Tomorrow", "1"],
      ["Friday", "1"],
    ]);
    expect(summary).toBe("4 meals over 3 days");
    expect(card({}).summary).toBe("1 meal over 1 day");
  });

  it("counts what is left to eat, and keeps what was eaten in its day", () => {
    const { days, summary } = card(
      { id: 1, mealType: "breakfast", eaten: true },
      { id: 2 },
      { id: 3, plannedDate: "2026-12-23" },
    );
    expect(days[0].count).toBe("1 of 2 left");
    expect(days[0].meals.map((m) => m.id)).toEqual([1, 2]);
    expect(summary).toBe("2 meals over 2 days");
    const eaten = card({ eaten: true }, { id: 3, plannedDate: "2026-12-23" });
    expect(eaten.days[0].count).toBe("All eaten");
    expect(eaten.summary).toBe("1 meal over 1 day");
  });

  it("has the pictures of the next three meals to eat with one", () => {
    expect(
      card(
        { id: 1, imageUrl: "/eaten.jpg", eaten: true },
        { id: 2, imageUrl: "/a.jpg" },
        { id: 3, imageUrl: null },
        // The same dish again is one picture.
        { id: 7, imageUrl: "/a.jpg" },
        { id: 4, imageUrl: "/b.jpg", plannedDate: "2026-12-23" },
        { id: 5, imageUrl: "/c.jpg", plannedDate: "2026-12-24" },
        { id: 6, imageUrl: "/d.jpg", plannedDate: "2026-12-25" },
      ).pictures,
    ).toEqual(["/a.jpg", "/b.jpg", "/c.jpg"]);
  });

  it("gives calories and time, and says them in full", () => {
    expect(only({})).toMatchObject({
      name: "Lemon salmon",
      detail: "Dinner · 520 cal · 25 min",
      spoken: "Dinner, Lemon salmon, 520 calories, 25 minutes",
    });
  });

  it("leaves out what isn't known rather than show a zero", () => {
    expect(only({ calories: null }).detail).toBe("Dinner · 25 min");
    expect(only({ calories: null, minutes: null })).toMatchObject({
      detail: "Dinner",
      spoken: "Dinner, Lemon salmon",
    });
  });

  it("says who a meal is for, and that it was eaten", () => {
    const { meals } = card({ audience: "shared", eaten: true }, { id: 2 })
      .days[0];
    expect(meals[0]).toMatchObject({
      detail: "Dinner · 520 cal · 25 min · for everyone · eaten",
      spoken:
        "Dinner, Lemon salmon, 520 calories, 25 minutes, for everyone, eaten",
    });
  });
});
