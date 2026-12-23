import type { WeekPlanMeal } from "@shared/schemas/week-plan";
import type { FamilyProfile } from "@shared/schema";
import { fullWeekDays, weekRange } from "../full-week-utils";

const TODAY = "2026-12-22";
const meal = (over: Partial<WeekPlanMeal>): WeekPlanMeal => ({
  id: 1,
  plannedDate: TODAY,
  mealType: "dinner",
  name: "Lemon salmon",
  servings: 1,
  calories: 1520,
  recipeId: 7,
  imageUrl: null,
  minutes: 25,
  audience: "self",
  familyProfileId: null,
  eaten: false,
  ...over,
});
const only = (over: Partial<WeekPlanMeal>, profiles: FamilyProfile[] = []) =>
  fullWeekDays([meal(over)], TODAY, profiles)[0].meals[0];

describe("fullWeekDays", () => {
  it("lists today and the next six days, planned or not", () => {
    const days = fullWeekDays([], TODAY, []);
    expect(days.map((d) => `${d.weekday} ${d.day}`)).toEqual([
      "Tue 22",
      "Wed 23",
      "Thu 24",
      "Fri 25",
      "Sat 26",
      "Sun 27",
      "Mon 28",
    ]);
    expect(days.map((d) => d.isToday)).toEqual([
      true,
      ...Array<boolean>(6).fill(false),
    ]);
    expect(days[0].spoken).toBe("Today, Tuesday, December 22");
    expect(days[3].spoken).toBe("Friday, December 25");
  });

  it("keeps each day's meals in the server's order", () => {
    const days = fullWeekDays(
      [
        meal({ id: 1, mealType: "lunch" }),
        meal({ id: 2 }),
        meal({ id: 3, plannedDate: "2026-12-24" }),
      ],
      TODAY,
      [],
    );
    expect(days.map((d) => d.meals.map((m) => m.id))).toEqual([
      [1, 2],
      [],
      [3],
      [],
      [],
      [],
      [],
    ]);
  });

  it("crosses a month and a year", () => {
    const days = fullWeekDays([], "2026-12-29", []);
    expect(days[3].date).toBe("2027-01-01");
    expect(days[3].day).toBe("1");
  });

  it("says what each meal is", () => {
    expect(only({})).toMatchObject({
      detail: "Dinner · 1,520 cal",
      note: null,
      spoken: "Dinner, Lemon salmon, 1,520 calories",
    });
    expect(only({ calories: null }).detail).toBe("Dinner");
  });

  it("says who a meal is for, and when it is eaten", () => {
    const ivy = { id: 9, name: "Ivy" } as FamilyProfile;
    expect(only({ audience: "shared", eaten: true })).toMatchObject({
      note: "for everyone · eaten",
      spoken: "Dinner, Lemon salmon, 1,520 calories, for everyone, eaten",
    });
    const hers = { audience: "profile", familyProfileId: 9 } as const;
    expect(only(hers, [ivy]).note).toBe("for Ivy");
    // Never shown as the user's own.
    expect(only(hers).note).toBe("for a family member");
  });
});

describe("weekRange", () => {
  it("names the month once, or both", () => {
    expect(weekRange(TODAY)).toBe("Dec 22 to 28");
    expect(weekRange("2026-12-29")).toBe("Dec 29 to Jan 4");
  });
});
