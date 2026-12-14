import { beforeEach, describe, expect, it } from "vitest";

import type { FamilyProfile } from "@shared/schema";
import type { MealPlanItemWithRelations } from "@shared/types/meal-plan";
import { toLocalDateString } from "@shared/lib/date";

import {
  type GridDay,
  GRID_MEAL_TYPES,
  addDays,
  buildWeekGrid,
  countPlannedSlots,
  countTotalSlots,
  getDayWindow,
  formatSheetDayLabel,
  getCellAccessibilityLabel,
  getDayHeaderAccessibilityLabel,
  getInitialColumnIndex,
  getPantryPlanStartDate,
  getWeekDates,
  isBeyondForwardLimit,
  isDayBeyondForwardLimit,
  parseLocalDateString,
} from "../grid";

let nextId = 1;

/** Only the fields the grid logic reads. */
function makeItem(
  overrides: Record<string, unknown> = {},
): MealPlanItemWithRelations {
  return {
    id: nextId++,
    userId: "user-1",
    recipeId: null,
    scannedItemId: null,
    plannedDate: "2026-11-17",
    mealType: "dinner",
    servings: "1",
    sortOrder: 0,
    createdAt: new Date(),
    recipe: null,
    scannedItem: null,
    ...overrides,
  } as MealPlanItemWithRelations;
}

function recipe(title: string, calories: number, imageUrl: string | null) {
  return { id: 1, title, caloriesPerServing: String(calories), imageUrl };
}

// Monday 16 November 2026; its week runs Sunday 15 to Saturday 21.
const today = new Date(2026, 10, 16);

// Everything the code under test produces is built in `beforeEach`, never at
// file scope: the mutation runner attributes a mutant to the tests that run
// it, and work done while the file loads belongs to no test, so a mutant in
// it would look uncaught however good the assertions are.
let week: Date[];
let nextWeek: Date[];
let lastWeek: Date[];
let days: GridDay[];
let nextWeekDays: GridDay[];

const items: MealPlanItemWithRelations[] = [
  // Listed out of order on purpose: the lower sortOrder must still win.
  makeItem({
    sortOrder: 1,
    recipeId: 2,
    recipe: recipe("Stir fry", 540, "https://img/stir-fry.jpg"),
  }),
  makeItem({
    sortOrder: 0,
    recipeId: 1,
    recipe: recipe("Tacos", 610, "https://img/tacos.jpg"),
  }),
  makeItem({
    plannedDate: "2026-11-18",
    mealType: "snack",
    scannedItemId: 5,
    scannedItem: {
      id: 5,
      productName: "Greek yogurt",
      calories: "120",
      imageUrl: "https://img/yogurt.jpg",
    },
  }),
  // Orphan: neither recipe nor scanned item.
  makeItem({ plannedDate: "2026-11-19", mealType: "lunch" }),
  // Outside the visible week.
  makeItem({
    plannedDate: "2026-11-25",
    recipeId: 3,
    recipe: recipe("Next week's soup", 300, null),
  }),
];

beforeEach(() => {
  week = getWeekDates(today);
  nextWeek = getWeekDates(new Date(2026, 10, 24));
  lastWeek = getWeekDates(new Date(2026, 10, 10));
  days = buildWeekGrid(items, week, today);
  nextWeekDays = buildWeekGrid(items, nextWeek, today);
});

describe("getWeekDates", () => {
  it("returns the seven local days of the week, Sunday first", () => {
    expect(getWeekDates(new Date(2026, 10, 18)).map(toLocalDateString)).toEqual(
      [
        "2026-11-15",
        "2026-11-16",
        "2026-11-17",
        "2026-11-18",
        "2026-11-19",
        "2026-11-20",
        "2026-11-21",
      ],
    );
  });

  it("crosses a year boundary", () => {
    const dates = getWeekDates(new Date(2026, 11, 31)).map(toLocalDateString);
    expect(dates[0]).toBe("2026-12-27");
    expect(dates[6]).toBe("2027-01-02");
  });

  it("anchors a Sunday to itself", () => {
    const dates = getWeekDates(new Date(2026, 10, 15));
    expect(dates[0].getDay()).toBe(0);
    expect(toLocalDateString(dates[0])).toBe("2026-11-15");
  });

  it("returns local midnights whatever time the anchor carries", () => {
    const dates = getWeekDates(new Date(2026, 10, 18, 23, 59));
    expect(dates.every((d) => d.getHours() === 0 && d.getMinutes() === 0)).toBe(
      true,
    );
  });
});

describe("addDays", () => {
  it("moves by whole days without changing its input", () => {
    const start = new Date(2026, 10, 30);
    expect(toLocalDateString(addDays(start, 2))).toBe("2026-12-02");
    expect(toLocalDateString(addDays(start, -7))).toBe("2026-11-23");
    expect(toLocalDateString(start)).toBe("2026-11-30");
  });
});

describe("buildWeekGrid", () => {
  it("lists the grid's meals with snack before dinner", () => {
    expect(GRID_MEAL_TYPES).toEqual(["breakfast", "lunch", "snack", "dinner"]);
  });

  it("returns one day per date and marks today", () => {
    expect(days).toHaveLength(7);
    expect(days.map((d) => d.dateStr)).toEqual(week.map(toLocalDateString));
    expect(days.map((d) => d.isToday)).toEqual([
      false,
      true,
      false,
      false,
      false,
      false,
      false,
    ]);
  });

  it("shows the lowest sortOrder first and counts the rest", () => {
    const cell = days[2].cells.dinner;
    expect(cell.title).toBe("Tacos");
    expect(cell.imageUrl).toBe("https://img/tacos.jpg");
    expect(cell.extraCount).toBe(1);
    expect(cell.items.map((i) => i.recipe?.title)).toEqual([
      "Tacos",
      "Stir fry",
    ]);
  });

  it("sums the calories of every item in a slot", () => {
    expect(days[2].cells.dinner.calories).toBe(610 + 540);
    expect(days[2].calories).toBe(1150);
  });

  it("multiplies calories by the item's servings", () => {
    const grid = buildWeekGrid(
      [makeItem({ servings: "2", recipe: recipe("Tacos", 610, null) })],
      week,
      today,
    );
    expect(grid[2].cells.dinner.calories).toBe(1220);
  });

  it("titles a scanned item by its product name, with no image", () => {
    const cell = days[3].cells.snack;
    expect(cell.title).toBe("Greek yogurt");
    expect(cell.imageUrl).toBeNull();
    expect(cell.calories).toBe(120);
  });

  it("shows an orphan as Unknown item with no calories", () => {
    const cell = days[4].cells.lunch;
    expect(cell.title).toBe("Unknown item");
    expect(cell.calories).toBe(0);
    expect(cell.extraCount).toBe(0);
  });

  it("gives an empty slot an empty cell", () => {
    expect(days[0].cells.breakfast).toEqual({
      items: [],
      title: null,
      imageUrl: null,
      extraCount: 0,
      calories: 0,
      userCalories: 0,
    });
  });

  it("ignores items dated outside the week", () => {
    expect(days.reduce((sum, d) => sum + d.calories, 0)).toBe(1150 + 120);
    expect(nextWeekDays[3].cells.dinner.title).toBe("Next week's soup");
  });

  it("ignores an item with an unknown meal type", () => {
    const grid = buildWeekGrid(
      [makeItem({ mealType: "brunch", recipe: recipe("Eggs", 300, null) })],
      week,
      today,
    );
    expect(countPlannedSlots(grid)).toBe(0);
  });

  it("returns an empty week while items are still undefined", () => {
    const empty = buildWeekGrid(undefined, week, today);
    expect(empty).toHaveLength(7);
    expect(empty.every((d) => d.calories === 0)).toBe(true);
  });
});

describe("countPlannedSlots", () => {
  it("counts filled cells, not items", () => {
    expect(countPlannedSlots(days)).toBe(3);
  });
});

describe("isBeyondForwardLimit", () => {
  it("allows exactly the limit and refuses one day more", () => {
    expect(isBeyondForwardLimit(new Date(2026, 10, 23), today, 7)).toBe(false);
    expect(isBeyondForwardLimit(new Date(2026, 10, 24), today, 7)).toBe(true);
  });

  it("never limits moving into the past", () => {
    expect(isBeyondForwardLimit(new Date(2026, 9, 1), today, 7)).toBe(false);
  });
});

describe("isDayBeyondForwardLimit", () => {
  // today is Monday 16 Nov; today + 7 is Monday 23 Nov, whose grid week runs
  // Sunday 22 to Saturday 28.
  it("allows every day of the furthest week the grid can show", () => {
    expect(isDayBeyondForwardLimit(new Date(2026, 10, 28), today, 7)).toBe(
      false,
    );
  });

  it("refuses the first day of the week after it", () => {
    expect(isDayBeyondForwardLimit(new Date(2026, 10, 29), today, 7)).toBe(
      true,
    );
  });

  it("never limits moving into the past", () => {
    expect(isDayBeyondForwardLimit(new Date(2026, 9, 1), today, 7)).toBe(false);
  });
});

describe("getInitialColumnIndex", () => {
  it("opens on today's column when today is in the week", () => {
    expect(getInitialColumnIndex(days)).toBe(1);
  });

  it("opens on the first column otherwise", () => {
    expect(getInitialColumnIndex(nextWeekDays)).toBe(0);
  });
});

describe("accessibility labels", () => {
  it("describes a slot with several items", () => {
    expect(getCellAccessibilityLabel(days[2], "dinner")).toBe(
      "Tuesday dinner, Tacos and 1 more, 1,150 calories",
    );
  });

  it("describes a slot with one item", () => {
    expect(getCellAccessibilityLabel(days[3], "snack")).toBe(
      "Wednesday snack, Greek yogurt, 120 calories",
    );
  });

  it("describes an empty slot as an add button", () => {
    expect(getCellAccessibilityLabel(days[0], "breakfast")).toBe(
      "Sunday breakfast, empty, add a meal",
    );
  });

  it("describes a day header, naming today", () => {
    expect(getDayHeaderAccessibilityLabel(days[1])).toBe(
      "Today, Monday November 16, 0 calories planned",
    );
    expect(getDayHeaderAccessibilityLabel(days[2])).toBe(
      "Tuesday November 17, 1,150 calories planned",
    );
  });
});

describe("getPantryPlanStartDate", () => {
  it("starts a future week on its Sunday", () => {
    expect(getPantryPlanStartDate(nextWeek, today)).toBe("2026-11-22");
  });

  it("leaves the current week to the screen's own default", () => {
    expect(getPantryPlanStartDate(week, today)).toBeUndefined();
  });

  it("leaves a past week to the screen's own default", () => {
    expect(getPantryPlanStartDate(lastWeek, today)).toBeUndefined();
  });
});

describe("parseLocalDateString", () => {
  it("reads a YYYY-MM-DD string as that local day", () => {
    const date = parseLocalDateString("2026-11-19");
    expect(date && toLocalDateString(date)).toBe("2026-11-19");
    expect(date?.getHours()).toBe(0);
  });

  it("refuses anything that is not a real calendar day in that shape", () => {
    expect(parseLocalDateString(undefined)).toBeNull();
    expect(parseLocalDateString("")).toBeNull();
    expect(parseLocalDateString("2026-02-30")).toBeNull();
    expect(parseLocalDateString("2026-13-01")).toBeNull();
    expect(parseLocalDateString("19/11/2026")).toBeNull();
    expect(parseLocalDateString("2026-11-19T00:00:00Z")).toBeNull();
    expect(parseLocalDateString(20261119)).toBeNull();
  });
});

describe("formatSheetDayLabel", () => {
  it("names the local day a sheet is adding to", () => {
    expect(formatSheetDayLabel("2026-11-17")).toBe("Tue, Nov 17");
  });

  it("returns nothing for a value that is not a real date", () => {
    expect(formatSheetDayLabel("2026-02-30")).toBe("");
  });
});

describe("cases the first pass left unpinned", () => {
  it("breaks a sortOrder tie by id, lowest first", () => {
    const grid = buildWeekGrid(
      [
        makeItem({
          id: 902,
          sortOrder: 0,
          recipe: recipe("Second", 100, null),
        }),
        makeItem({ id: 901, sortOrder: 0, recipe: recipe("First", 100, null) }),
      ],
      week,
      today,
    );
    expect(grid[2].cells.dinner.items.map((i) => i.id)).toEqual([901, 902]);
    expect(grid[2].cells.dinner.title).toBe("First");
  });

  it("treats a missing sortOrder as 0", () => {
    const grid = buildWeekGrid(
      [
        makeItem({ id: 911, sortOrder: 1, recipe: recipe("Later", 100, null) }),
        makeItem({
          id: 912,
          sortOrder: null,
          recipe: recipe("Unset", 100, null),
        }),
      ],
      week,
      today,
    );
    expect(grid[2].cells.dinner.title).toBe("Unset");
  });

  it("refuses a date with anything before or after it", () => {
    expect(parseLocalDateString("x2026-11-19")).toBeNull();
    expect(parseLocalDateString("2026-11-19x")).toBeNull();
    expect(parseLocalDateString(" 2026-11-19")).toBeNull();
  });

  it("leaves the pantry start to the screen for a week that starts today", () => {
    // Sunday 15 November is the first day of its own week.
    const sunday = new Date(2026, 10, 15);
    expect(
      getPantryPlanStartDate(getWeekDates(sunday), sunday),
    ).toBeUndefined();
  });

  it("has no pantry start for an empty list of days", () => {
    expect(getPantryPlanStartDate([], today)).toBeUndefined();
  });
});

describe("profile meals in the grid", () => {
  const mixed = [
    makeItem({
      id: 101,
      recipeId: 1,
      recipe: recipe("Tacos", 600, null),
    }),
    makeItem({
      id: 102,
      audience: "profile",
      familyProfileId: 7,
      recipeId: 2,
      recipe: recipe("Fish fingers", 300, null),
    }),
  ];
  const profileOnly = [
    makeItem({
      id: 103,
      plannedDate: "2026-11-18",
      mealType: "lunch",
      audience: "profile",
      familyProfileId: 7,
      recipeId: 3,
      recipe: recipe("Pasta", 400, null),
    }),
  ];

  it("keeps a profile meal out of the day's calories but in its cell", () => {
    const grid = buildWeekGrid(mixed, getWeekDates(today), today);
    expect(grid[2].cells.dinner.calories).toBe(900);
    expect(grid[2].calories).toBe(600);
  });

  it("counts a slot holding only a profile meal as planned", () => {
    const grid = buildWeekGrid(profileOnly, getWeekDates(today), today);
    expect(grid[3].calories).toBe(0);
    expect(countPlannedSlots(grid)).toBe(1);
  });
});

describe("family markers in the grid", () => {
  const ivy = {
    id: 7,
    name: "Ivy",
    allergies: [{ name: "peanuts", severity: "severe" }],
  } as unknown as FamilyProfile;
  const family = { profiles: [ivy], userAllergies: [] };
  const peanut = recipe("Satay", 300, null);
  const withPeanuts = {
    ...peanut,
    allergens: [{ id: "peanuts", viaDerived: false, possible: false }],
  };
  const grid = (list: MealPlanItemWithRelations[], withFamily = true) =>
    buildWeekGrid(
      list,
      getWeekDates(today),
      today,
      withFamily ? family : undefined,
    );

  it("adds no family info without a family", () => {
    const shared = makeItem({
      audience: "shared",
      recipeId: 1,
      recipe: { ...recipe("Tacos", 600, null), allergens: [] },
    });
    expect(grid([shared], false)[2].cells.dinner.family).toBeUndefined();
  });

  it("labels a shared meal's cell for everyone", () => {
    const shared = makeItem({
      audience: "shared",
      recipeId: 1,
      recipe: { ...recipe("Tacos", 600, null), allergens: [] },
    });
    const days = grid([shared]);
    expect(days[2].cells.dinner.family?.badge).toEqual({ kind: "shared" });
    expect(getCellAccessibilityLabel(days[2], "dinner")).toBe(
      "Tuesday dinner, Tacos, 600 calories, for everyone",
    );
  });

  it("labels a profile meal's cell with the name and warns on a clash", () => {
    const meal = makeItem({
      audience: "profile",
      familyProfileId: 7,
      recipeId: 1,
      recipe: withPeanuts,
    });
    const days = grid([meal]);
    expect(days[2].cells.dinner.family).toEqual({
      badge: { kind: "profile", initial: "I" },
      audienceLabel: "for Ivy",
      warning: true,
    });
    expect(getCellAccessibilityLabel(days[2], "dinner")).toBe(
      "Tuesday dinner, Satay, 300 calories, for Ivy, allergen warning",
    );
  });

  it("leaves a self meal's label as it was", () => {
    const own = makeItem({
      audience: "self",
      recipeId: 1,
      recipe: { ...recipe("Tacos", 600, null), allergens: [] },
    });
    expect(getCellAccessibilityLabel(grid([own])[2], "dinner")).toBe(
      "Tuesday dinner, Tacos, 600 calories",
    );
  });
});

describe("getDayWindow", () => {
  it("returns that many local midnights starting on the anchor's own day", () => {
    // A Wednesday afternoon: no snap back to Sunday.
    const window = getDayWindow(new Date(2026, 10, 18, 14, 30), 4);
    expect(window.map(toLocalDateString)).toEqual([
      "2026-11-18",
      "2026-11-19",
      "2026-11-20",
      "2026-11-21",
    ]);
    for (const day of window) {
      expect(day.getHours()).toBe(0);
      expect(day.getMinutes()).toBe(0);
    }
  });

  it("crosses a month boundary", () => {
    const window = getDayWindow(new Date(2026, 10, 29), 4);
    expect(window.map(toLocalDateString)).toEqual([
      "2026-11-29",
      "2026-11-30",
      "2026-12-01",
      "2026-12-02",
    ]);
  });

  it("does not change its anchor", () => {
    const anchor = new Date(2026, 10, 18, 14, 30);
    getDayWindow(anchor, 4);
    expect(anchor.getHours()).toBe(14);
  });
});

describe("a four-day grid", () => {
  it("opens on today and counts its planned slots out of 16", () => {
    const fourDays = buildWeekGrid(items, getDayWindow(today, 4), today);
    expect(fourDays.map((day) => day.dateStr)).toEqual([
      "2026-11-16",
      "2026-11-17",
      "2026-11-18",
      "2026-11-19",
    ]);
    expect(fourDays.map((day) => day.isToday)).toEqual([
      true,
      false,
      false,
      false,
    ]);
    // Tuesday dinner, Wednesday snack, Thursday lunch.
    expect(countPlannedSlots(fourDays)).toBe(3);
    expect(countTotalSlots(fourDays)).toBe(16);
  });

  it("marks no day as today when the window has moved past it", () => {
    const later = buildWeekGrid(
      items,
      getDayWindow(addDays(today, 4), 4),
      today,
    );
    expect(later.some((day) => day.isToday)).toBe(false);
  });
});

describe("countTotalSlots", () => {
  it("is four slots for each day shown", () => {
    expect(countTotalSlots(days)).toBe(28);
    expect(countTotalSlots([])).toBe(0);
  });
});
