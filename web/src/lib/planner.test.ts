// Run with `npm test` (web/) or `npx vitest run src/lib/planner.test.ts`.
import { describe, expect, it } from "vitest";

import type { MealPlanItemWithRelations } from "@shared/types/meal-plan";

import {
  dayHeading,
  daySections,
  dayTotals,
  familyPlanningOn,
  imageSrc,
  isItemList,
  isRecord,
  nextStep,
  paneFor,
  planFamily,
  planTier,
  rangeLabel,
  readSelection,
  ringFraction,
  selectionAfterMidnight,
  windowStartFor,
  writeSelection,
  type Selection,
} from "./planner";

const TODAY = new Date(2026, 11, 2); // Wed, Dec 2, 2026 (local)
const day = (n: number) => new Date(2026, 11, n);

let nextId = 1;
function item(
  over: Partial<MealPlanItemWithRelations> & {
    calories?: number;
    title?: string;
  } = {},
): MealPlanItemWithRelations {
  const { calories = 400, title = "Soup", ...rest } = over;
  const id = rest.id ?? nextId++;
  return {
    id,
    userId: "u1",
    recipeId: 10,
    scannedItemId: null,
    plannedDate: "2026-12-02",
    mealType: "dinner",
    servings: "1",
    sortOrder: 0,
    audience: "self",
    familyProfileId: null,
    createdAt: new Date(0),
    recipe: {
      title,
      imageUrl: null,
      caloriesPerServing: String(calories),
      proteinPerServing: "10",
      carbsPerServing: "20",
      fatPerServing: "5",
      allergens: [],
    },
    scannedItem: null,
    ...rest,
  } as unknown as MealPlanItemWithRelations;
}

describe("readSelection", () => {
  it("is today when the address says nothing", () => {
    expect(readSelection("", TODAY)).toEqual({
      kind: "day",
      day: "2026-12-02",
    });
  });

  it("reads a day", () => {
    expect(readSelection("?day=2026-12-04", TODAY)).toEqual({
      kind: "day",
      day: "2026-12-04",
    });
  });

  it("reads an empty slot", () => {
    expect(readSelection("?day=2026-12-04&meal=dinner", TODAY)).toEqual({
      kind: "slot",
      day: "2026-12-04",
      meal: "dinner",
    });
  });

  it("reads a planned meal, which wins over a slot", () => {
    expect(readSelection("?day=2026-12-04&meal=lunch&item=123", TODAY)).toEqual(
      { kind: "item", day: "2026-12-04", itemId: 123 },
    );
  });

  it("falls back to today for a day that is not a real date", () => {
    for (const bad of ["2026-02-30", "tomorrow", "2026-12-4", ""]) {
      expect(readSelection(`?day=${bad}`, TODAY)).toEqual({
        kind: "day",
        day: "2026-12-02",
      });
    }
  });

  it("ignores a meal the grid has no row for and an item that is not a whole number", () => {
    expect(readSelection("?day=2026-12-04&meal=brunch", TODAY)).toEqual({
      kind: "day",
      day: "2026-12-04",
    });
    for (const bad of ["abc", "-4", "0", "1.5", "12abc"]) {
      expect(readSelection(`?day=2026-12-04&item=${bad}`, TODAY)).toEqual({
        kind: "day",
        day: "2026-12-04",
      });
    }
  });
});

describe("writeSelection", () => {
  it("leaves the address clean for today", () => {
    expect(writeSelection({ kind: "day", day: "2026-12-02" }, TODAY)).toBe("");
  });

  it("round-trips every kind of selection", () => {
    const all: Selection[] = [
      { kind: "day", day: "2026-12-02" },
      { kind: "day", day: "2026-12-09" },
      { kind: "slot", day: "2026-12-02", meal: "snack" },
      { kind: "slot", day: "2026-11-30", meal: "breakfast" },
      { kind: "item", day: "2026-12-02", itemId: 7 },
      { kind: "item", day: "2027-01-03", itemId: 991 },
    ];
    for (const selection of all) {
      expect(readSelection(writeSelection(selection, TODAY), TODAY)).toEqual(
        selection,
      );
    }
  });

  it("keeps the day beside a planned meal, so a reload shows the same days", () => {
    expect(
      writeSelection({ kind: "item", day: "2026-12-09", itemId: 7 }, TODAY),
    ).toBe("?day=2026-12-09&item=7");
  });
});

describe("windowStartFor", () => {
  it("starts on today for today and the three days after", () => {
    for (const n of [2, 3, 4, 5]) {
      expect(windowStartFor(day(n), TODAY)).toEqual(TODAY);
    }
  });

  it("steps four days at a time, forward and back", () => {
    expect(windowStartFor(day(6), TODAY)).toEqual(day(6));
    expect(windowStartFor(day(9), TODAY)).toEqual(day(6));
    expect(windowStartFor(day(10), TODAY)).toEqual(day(10));
    expect(windowStartFor(day(1), TODAY)).toEqual(new Date(2026, 10, 28));
    expect(windowStartFor(new Date(2026, 10, 28), TODAY)).toEqual(
      new Date(2026, 10, 28),
    );
    expect(windowStartFor(new Date(2026, 10, 27), TODAY)).toEqual(
      new Date(2026, 10, 24),
    );
  });

  it("is not thrown off by a clock change between the two days", () => {
    // US clocks go forward on Mar 14, 2027: that local day has 23 hours.
    const today = new Date(2027, 2, 12);
    expect(windowStartFor(new Date(2027, 2, 16), today)).toEqual(
      new Date(2027, 2, 16),
    );
    expect(windowStartFor(new Date(2027, 2, 15), today)).toEqual(today);
  });
});

describe("planTier", () => {
  it("is premium only for an active premium plan, as on the phone", () => {
    expect(planTier({ tier: "premium", isActive: true })).toBe("premium");
    expect(planTier({ tier: "premium", isActive: false })).toBe("free");
    expect(planTier({ tier: "free", isActive: true })).toBe("free");
  });
});

describe("nextStep", () => {
  it("lets a free plan reach day 7 and no further", () => {
    expect(nextStep(TODAY, TODAY, "free")).toEqual({ allowed: true });
    const blocked = nextStep(day(6), TODAY, "free");
    expect(blocked.allowed).toBe(false);
    expect(blocked).toMatchObject({
      reason: expect.stringContaining("phone app"),
    });
  });

  it("lets premium go 90 days ahead and then says why it stops", () => {
    expect(nextStep(day(6), TODAY, "premium")).toEqual({ allowed: true });
    const far = windowStartFor(new Date(2027, 1, 28), TODAY); // day 88
    const blocked = nextStep(far, TODAY, "premium");
    expect(blocked.allowed).toBe(false);
    expect(blocked).toMatchObject({ reason: expect.stringContaining("90") });
  });

  it("names no plan and no upgrade while the plan is unknown", () => {
    const loading = nextStep(day(6), TODAY, "loading");
    expect(loading).toEqual({ allowed: false, reason: null });
    const failed = nextStep(day(6), TODAY, "failed");
    expect(failed.allowed).toBe(false);
    expect(JSON.stringify(failed)).not.toMatch(/upgrade|premium|free/i);
    // The free range still works while unknown.
    expect(nextStep(TODAY, TODAY, "loading")).toEqual({ allowed: true });
  });

  it("always lets someone in the past come forward", () => {
    expect(nextStep(new Date(2026, 10, 20), TODAY, "free")).toEqual({
      allowed: true,
    });
  });
});

describe("rangeLabel", () => {
  it("writes the month once when the days share it", () => {
    expect(rangeLabel([day(2), day(3), day(4), day(5)])).toBe(
      "Dec 2 – 5, 2026",
    );
  });

  it("writes both months, and both years, when they differ", () => {
    expect(rangeLabel([new Date(2026, 10, 30), day(3)])).toBe(
      "Nov 30 – Dec 3, 2026",
    );
    expect(rangeLabel([day(30), new Date(2027, 0, 2)])).toBe(
      "Dec 30, 2026 – Jan 2, 2027",
    );
  });
});

describe("dayHeading", () => {
  it("names today, tomorrow and yesterday; other days by weekday", () => {
    expect(dayHeading("2026-12-02", TODAY)).toEqual({
      title: "Today",
      detail: "Wednesday, Dec 2",
    });
    expect(dayHeading("2026-12-03", TODAY).title).toBe("Tomorrow");
    expect(dayHeading("2026-12-01", TODAY).title).toBe("Yesterday");
    expect(dayHeading("2026-12-05", TODAY)).toEqual({
      title: "Saturday",
      detail: "Dec 5",
    });
  });
});

describe("paneFor", () => {
  const salmon = item({ id: 1, title: "Salmon", sortOrder: 0 });
  const bokChoy = item({ id: 2, title: "Bok choy", sortOrder: 1 });
  const lunch = item({ id: 3, title: "Salad", mealType: "lunch" });
  const items = [bokChoy, lunch, salmon];

  it("shows the day for a day header", () => {
    expect(paneFor({ kind: "day", day: "2026-12-02" }, items)).toEqual({
      kind: "day",
      day: "2026-12-02",
    });
  });

  it("shows the meal for a planned meal, with the slot's other meals", () => {
    const pane = paneFor({ kind: "item", day: "2026-12-02", itemId: 1 }, items);
    expect(pane).toEqual({
      kind: "meal",
      day: "2026-12-02",
      item: salmon,
      meal: "dinner",
      others: [bokChoy],
    });
  });

  it("falls back to the day for a meal type the planner does not draw", () => {
    const odd = item({ id: 7, mealType: "dessert" });
    expect(
      paneFor({ kind: "item", day: "2026-12-02", itemId: 7 }, [odd]),
    ).toEqual({ kind: "day", day: "2026-12-02" });
  });

  it("falls back to the day when the meal is not there", () => {
    // Removed since the link was made, someone else's link, or the wrong day.
    expect(
      paneFor({ kind: "item", day: "2026-12-02", itemId: 99 }, items),
    ).toEqual({ kind: "day", day: "2026-12-02" });
    expect(
      paneFor({ kind: "item", day: "2026-12-03", itemId: 1 }, items),
    ).toEqual({ kind: "day", day: "2026-12-03" });
    expect(
      paneFor({ kind: "item", day: "2026-12-02", itemId: 1 }, undefined),
    ).toEqual({ kind: "day", day: "2026-12-02" });
  });

  it("shows the day for an empty slot until the add menu is built", () => {
    expect(
      paneFor({ kind: "slot", day: "2026-12-02", meal: "snack" }, items),
    ).toEqual({ kind: "day", day: "2026-12-02" });
  });
});

describe("daySections", () => {
  it("lists the four meals in the phone's day order, each sorted", () => {
    const b = item({ id: 5, mealType: "dinner", sortOrder: 1 });
    const a = item({ id: 6, mealType: "dinner", sortOrder: 0 });
    const other = item({ id: 7, plannedDate: "2026-12-03" });
    const sections = daySections([b, a, other], "2026-12-02");
    expect(sections.map((section) => section.meal)).toEqual([
      "breakfast",
      "lunch",
      "dinner",
      "snack",
    ]);
    expect(sections[2].items).toEqual([a, b]);
    expect(sections[2].summary).toEqual({ itemCount: 2, totalCalories: 800 });
    expect(sections[0].items).toEqual([]);
  });
});

describe("dayTotals", () => {
  it("adds the day's meals and leaves out a family profile's own meal", () => {
    const mine = item({ calories: 300 });
    const shared = item({ calories: 500, audience: "shared" });
    const ivys = item({
      calories: 190,
      audience: "profile",
      familyProfileId: 4,
    });
    const tomorrow = item({ calories: 999, plannedDate: "2026-12-03" });
    expect(dayTotals([mine, shared, ivys, tomorrow], "2026-12-02")).toEqual({
      calories: 800,
      protein: 20,
      carbs: 40,
      fat: 10,
    });
  });
});

describe("ringFraction", () => {
  it("is the share of the goal, never past a full ring", () => {
    expect(ringFraction(500, 2000)).toBe(0.25);
    expect(ringFraction(2600, 2000)).toBe(1);
    expect(ringFraction(0, 2000)).toBe(0);
  });

  it("is empty when there is no usable goal", () => {
    expect(ringFraction(500, 0)).toBe(0);
    expect(ringFraction(500, Number.NaN)).toBe(0);
  });
});

describe("planFamily", () => {
  const profile = { id: 4, name: "Ivy", allergies: [] };
  const on = { familyProfiles: true };
  const diet = { familyPlanningEnabled: true, allergies: [] };

  it("is on only with the plan flag, the switch and at least one profile", () => {
    expect(planFamily(on, diet, [profile as never])).toEqual({
      profiles: [profile],
      userAllergies: [],
    });
    expect(
      planFamily({ familyProfiles: false }, diet, [profile as never]),
    ).toBe(null);
    expect(
      planFamily(on, { ...diet, familyPlanningEnabled: false }, [
        profile as never,
      ]),
    ).toBe(null);
    expect(planFamily(on, diet, [])).toBe(null);
  });

  it("asks for profiles only when the plan flag and the switch are both on", () => {
    expect(familyPlanningOn(on, diet)).toBe(true);
    expect(familyPlanningOn({ familyProfiles: false }, diet)).toBe(false);
    expect(familyPlanningOn(on, { allergies: [] })).toBe(false);
    expect(familyPlanningOn(undefined, diet)).toBe(false);
    expect(familyPlanningOn(on, null)).toBe(false);
  });

  it("is off while the plan or the profile is not known yet", () => {
    expect(planFamily(undefined, diet, [profile as never])).toBe(null);
    expect(planFamily(on, undefined, [profile as never])).toBe(null);
    expect(planFamily(on, null, [profile as never])).toBe(null);
    expect(planFamily(on, diet, undefined)).toBe(null);
  });
});

describe("imageSrc", () => {
  it("keeps a full https address", () => {
    expect(imageSrc("https://img.ocrecipes.com/recipe-images/a.jpg")).toBe(
      "https://img.ocrecipes.com/recipe-images/a.jpg",
    );
  });

  it("shows no picture for nothing, a bare path, or anything not https", () => {
    for (const bad of [
      null,
      undefined,
      "",
      "/api/recipe-images/a.jpg",
      "//evil.example/a.jpg",
      "http://img.ocrecipes.com/a.jpg",
      "javascript:alert(1)",
      "data:image/png;base64,AAAA",
    ]) {
      expect(imageSrc(bad)).toBe(null);
    }
  });
});

describe("reply shapes", () => {
  it("takes a list of meals and nothing else as the plan", () => {
    expect(isItemList([])).toBe(true);
    expect(isItemList([item()])).toBe(true);
    for (const body of [null, undefined, "x", { items: [] }, [null], [{}]]) {
      expect(isItemList(body)).toBe(false);
    }
  });

  it("takes only a plain object as a record", () => {
    expect(isRecord({})).toBe(true);
    for (const body of [null, undefined, "x", 3, []]) {
      expect(isRecord(body)).toBe(false);
    }
  });
});

describe("selectionAfterMidnight", () => {
  const was = day(2);
  const now = day(3);

  it("moves a pane that was showing today to the new today", () => {
    expect(
      selectionAfterMidnight({ kind: "day", day: "2026-12-02" }, was, now),
    ).toEqual({ kind: "day", day: "2026-12-03" });
  });

  it("leaves a chosen day or meal alone", () => {
    const other: Selection = { kind: "day", day: "2026-12-05" };
    expect(selectionAfterMidnight(other, was, now)).toBe(other);
    const meal: Selection = { kind: "item", day: "2026-12-02", itemId: 1 };
    expect(selectionAfterMidnight(meal, was, now)).toBe(meal);
  });
});
