// Run with `npm test` (web/) or `npx vitest run src/lib/planner.test.ts`.
import { describe, expect, it } from "vitest";

import type { MealPlanItemWithRelations } from "@shared/types/meal-plan";

import {
  actionProblemText,
  addedText,
  addMenu,
  addStep,
  aiProblemText,
  audienceOptions,
  canEstimate,
  canChangeMeal,
  changedText,
  keptServingsNote,
  withoutRecipe,
  confirmControl,
  dayHeading,
  daySections,
  dayTotals,
  defaultAddAudience,
  entryRecipe,
  familyPlanningOn,
  imageSrc,
  isFoodList,
  isItemList,
  isRecipeDetail,
  isRecipeList,
  isRecord,
  isSuggestionReply,
  matchingRecipes,
  nextStep,
  paneFor,
  pickPeople,
  planFamily,
  planTier,
  rangeLabel,
  readSelection,
  recipeCountNote,
  recipesPath,
  recipeLine,
  remainingNote,
  ringFraction,
  selectionAfterMidnight,
  suggestionLine,
  windowStartFor,
  withAudience,
  withConfirmed,
  withoutItem,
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

  it("opens the add pane for a slot on a day that can be planned", () => {
    expect(
      paneFor({ kind: "slot", day: "2026-12-02", meal: "snack" }, items, {
        today: TODAY,
        plan: "free",
      }),
    ).toEqual({ kind: "add", day: "2026-12-02", meal: "snack" });
  });

  it("shows the day instead for a slot past the forward limit", () => {
    expect(
      paneFor({ kind: "slot", day: "2026-12-10", meal: "snack" }, items, {
        today: TODAY,
        plan: "free",
      }),
    ).toEqual({ kind: "day", day: "2026-12-10" });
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

// --- Slice S2: remove, who it's for, confirm as eaten -----------------------

describe("withoutItem", () => {
  it("takes one meal out and leaves the list it was given alone", () => {
    const list = [item({ id: 1 }), item({ id: 2 }), item({ id: 3 })];
    expect(withoutItem(list, 2).map((i) => i.id)).toEqual([1, 3]);
    expect(list).toHaveLength(3);
  });

  it("returns the same list when the meal is not in it", () => {
    const list = [item({ id: 1 })];
    expect(withoutItem(list, 9)).toBe(list);
  });
});

describe("withAudience", () => {
  it("changes who one meal is for", () => {
    const list = [item({ id: 1 }), item({ id: 2 })];
    const next = withAudience(list, 2, {
      audience: "profile",
      familyProfileId: 7,
    });
    expect(next[1]).toMatchObject({ audience: "profile", familyProfileId: 7 });
    expect(next[0]).toBe(list[0]);
    expect(list[1].audience).toBe("self");
  });

  it("returns the same list when the meal is not in it", () => {
    const list = [item({ id: 1 })];
    expect(
      withAudience(list, 9, { audience: "shared", familyProfileId: null }),
    ).toBe(list);
  });
});

describe("withConfirmed", () => {
  it("adds the meal to the day's eaten meals", () => {
    expect(withConfirmed({ confirmedMealPlanItemIds: [1] }, 2)).toEqual({
      confirmedMealPlanItemIds: [1, 2],
    });
  });

  it("starts the list when the day had none, and keeps other fields", () => {
    const summary: {
      totalCalories: number;
      confirmedMealPlanItemIds?: number[];
    } = { totalCalories: 5 };
    expect(withConfirmed(summary, 2)).toEqual({
      totalCalories: 5,
      confirmedMealPlanItemIds: [2],
    });
  });

  it("does not list a meal twice", () => {
    const summary = { confirmedMealPlanItemIds: [2] };
    expect(withConfirmed(summary, 2)).toBe(summary);
  });
});

describe("confirmControl", () => {
  const mine = item({ id: 1, audience: "self" });
  const none = new Set<number>();

  it("offers Confirm on the premium plan", () => {
    expect(confirmControl(mine, "premium", none)).toBe("confirm");
    expect(confirmControl(item({ audience: "shared" }), "premium", none)).toBe(
      "confirm",
    );
  });

  it("shows the control on the free plan, to open the upgrade note", () => {
    expect(confirmControl(mine, "free", none)).toBe("upgrade");
  });

  it("shows nothing premium while the plan is not known", () => {
    expect(confirmControl(mine, "loading", none)).toBe("none");
    expect(confirmControl(mine, "failed", none)).toBe("none");
  });

  it("shows nothing until the day's eaten meals are known", () => {
    expect(confirmControl(mine, "premium", undefined)).toBe("none");
  });

  it("never offers a family profile's own meal", () => {
    const theirs = item({ audience: "profile", familyProfileId: 7 });
    expect(confirmControl(theirs, "premium", none)).toBe("none");
    expect(confirmControl(theirs, "free", none)).toBe("none");
  });

  it("says Eaten once confirmed, on any plan", () => {
    const eaten = new Set([1]);
    expect(confirmControl(mine, "premium", eaten)).toBe("eaten");
    expect(confirmControl(mine, "free", eaten)).toBe("eaten");
    expect(confirmControl(mine, "loading", eaten)).toBe("eaten");
  });
});

describe("audienceOptions", () => {
  const family = {
    profiles: [
      { id: 7, name: "Ivy" },
      { id: 8, name: "Sam" },
    ],
    userAllergies: [],
  } as unknown as Parameters<typeof audienceOptions>[1];

  it("is empty without family planning: the control is not drawn", () => {
    expect(audienceOptions(item(), null)).toEqual([]);
  });

  it("lists Everyone, Just me and each profile, marking the current one", () => {
    const options = audienceOptions(
      item({ audience: "profile", familyProfileId: 8 }),
      family,
    );
    expect(options.map((o) => o.label)).toEqual([
      "Everyone",
      "Just me",
      "Ivy",
      "Sam",
    ]);
    expect(options.map((o) => o.selected)).toEqual([false, false, false, true]);
    expect(options[0].choice).toEqual({
      audience: "shared",
      familyProfileId: null,
    });
    expect(options[1].choice).toEqual({
      audience: "self",
      familyProfileId: null,
    });
    expect(options[2].choice).toEqual({
      audience: "profile",
      familyProfileId: 7,
    });
  });

  it("marks Just me for a meal of the person's own", () => {
    const options = audienceOptions(item({ audience: "self" }), family);
    expect(options.find((o) => o.selected)?.label).toBe("Just me");
  });
});

describe("actionProblemText", () => {
  const reply = (status: number, code?: string, error?: string) => ({
    status,
    body: status === 0 ? null : { code, error },
  });

  it("says Already marked as eaten for a second confirm", () => {
    expect(
      actionProblemText("confirm", reply(409, "ALREADY_CONFIRMED", "x")),
    ).toBe("Already marked as eaten");
  });

  it("explains why an eaten meal cannot move to someone else", () => {
    expect(
      actionProblemText("audience", reply(409, "ALREADY_CONFIRMED", "x")),
    ).toMatch(/already marked as eaten/);
  });

  it("points a premium refusal at the phone app", () => {
    for (const action of ["confirm", "audience"] as const) {
      expect(
        actionProblemText(action, reply(403, "PREMIUM_REQUIRED", "x")),
      ).toMatch(/Premium.*phone app/);
    }
  });

  it("says family planning is off", () => {
    expect(
      actionProblemText("audience", reply(409, "FAMILY_PLANNING_OFF", "x")),
    ).toMatch(/turned off/);
  });

  it("says a meal that is gone is gone", () => {
    expect(actionProblemText("remove", reply(404, "NOT_FOUND", "x"))).toMatch(
      /no longer in your plan/,
    );
  });

  it("asks to wait when there were too many tries", () => {
    expect(actionProblemText("remove", reply(429))).toMatch(/Wait/);
    expect(actionProblemText("confirm", reply(400, "RATE_LIMITED"))).toMatch(
      /Wait/,
    );
  });

  it("blames the connection when the request never arrived", () => {
    expect(actionProblemText("remove", reply(0))).toMatch(/connection/);
  });

  it("uses the server's own message for another refusal", () => {
    expect(
      actionProblemText(
        "confirm",
        reply(
          400,
          "VALIDATION_ERROR",
          "A meal planned for a family profile cannot be confirmed",
        ),
      ),
    ).toBe("A meal planned for a family profile cannot be confirmed");
  });

  it("uses its own words for a server fault, per action", () => {
    expect(actionProblemText("remove", reply(500, "INTERNAL", "boom"))).toBe(
      "We couldn’t remove this meal. Please try again.",
    );
    expect(actionProblemText("confirm", reply(500))).toBe(
      "We couldn’t mark this meal as eaten. Please try again.",
    );
    expect(actionProblemText("audience", reply(502))).toBe(
      "We couldn’t change who this meal is for. Please try again.",
    );
  });
});

// --- Adding a meal (slice S3) -----------------------------------------------

describe("addStep", () => {
  it("lets a free plan add up to day 7 and refuses day 8", () => {
    expect(addStep("2026-12-09", TODAY, "free")).toEqual({ allowed: true });
    const refused = addStep("2026-12-10", TODAY, "free");
    expect(refused.allowed).toBe(false);
    expect(refused).toMatchObject({
      reason: expect.stringContaining("phone app"),
    });
  });

  it("lets premium add up to day 90 and refuses day 91", () => {
    // The last block the arrows reach starts on day 88 and holds day 91.
    expect(addStep("2027-03-02", TODAY, "premium")).toEqual({ allowed: true });
    const refused = addStep("2027-03-03", TODAY, "premium");
    expect(refused).toMatchObject({
      allowed: false,
      reason: expect.stringContaining("90"),
    });
  });

  it("keeps to the free range while the plan is unknown, naming no plan", () => {
    expect(addStep("2026-12-09", TODAY, "loading")).toEqual({ allowed: true });
    expect(addStep("2026-12-10", TODAY, "loading")).toEqual({
      allowed: false,
      reason: null,
    });
    expect(addStep("2026-12-09", TODAY, "failed")).toEqual({ allowed: true });
    const failed = addStep("2026-12-10", TODAY, "failed");
    expect(failed.allowed).toBe(false);
    expect(JSON.stringify(failed)).not.toMatch(/upgrade|premium|free/i);
  });

  it("allows a day in the past and refuses a day that is not a date", () => {
    expect(addStep("2026-11-20", TODAY, "free")).toEqual({ allowed: true });
    expect(addStep("nonsense", TODAY, "premium")).toEqual({
      allowed: false,
      reason: null,
    });
  });
});

describe("matchingRecipes", () => {
  const recipes = [
    { id: 1, title: "Chicken Soup" },
    { id: 2, title: "Lentil soup" },
    { id: 3, title: "Pancakes" },
  ];

  it("returns the list itself for an empty search", () => {
    expect(matchingRecipes(recipes, "  ")).toBe(recipes);
  });

  it("matches part of a title, whatever the case", () => {
    expect(matchingRecipes(recipes, " SOUP ").map((r) => r.id)).toEqual([1, 2]);
    expect(matchingRecipes(recipes, "zzz")).toEqual([]);
  });
});

describe("recipeLine", () => {
  it("gives the calories and the total time when both are known", () => {
    expect(
      recipeLine({
        caloriesPerServing: "420.4",
        prepTimeMinutes: 10,
        cookTimeMinutes: 25,
      }),
    ).toBe("420 kcal · 35 min");
  });

  it("leaves out what is not known", () => {
    expect(
      recipeLine({
        caloriesPerServing: null,
        prepTimeMinutes: null,
        cookTimeMinutes: 20,
      }),
    ).toBe("20 min");
    expect(
      recipeLine({
        caloriesPerServing: null,
        prepTimeMinutes: null,
        cookTimeMinutes: null,
      }),
    ).toBe("");
  });
});

describe("recipeCountNote", () => {
  it("says nothing when every recipe is shown", () => {
    expect(recipeCountNote(12, 12, false)).toBeNull();
    expect(recipeCountNote(3, 3, true)).toBeNull();
  });

  it("says there are more recipes and to search for them", () => {
    expect(recipeCountNote(50, 73, false)).toBe(
      "Showing your 50 newest recipes of 73. Search to find the rest.",
    );
  });

  it("says how many matches are shown while searching", () => {
    expect(recipeCountNote(50, 73, true)).toBe(
      "Showing the 50 newest matches of 73. Type more to narrow them.",
    );
  });
});

describe("recipesPath", () => {
  it("has no query for nothing or blanks", () => {
    expect(recipesPath("")).toBe("/api/meal-plan/recipes");
    expect(recipesPath("   ")).toBe("/api/meal-plan/recipes");
  });

  it("sends the trimmed word, encoded", () => {
    expect(recipesPath(" mac & cheese 100% ")).toBe(
      "/api/meal-plan/recipes?q=mac%20%26%20cheese%20100%25",
    );
  });
});

describe("recipe reply shapes", () => {
  it("accepts a list of recipes with a total", () => {
    expect(isRecipeList({ items: [{ id: 1, title: "Soup" }], total: 1 })).toBe(
      true,
    );
    expect(isRecipeList({ items: [{ id: 1 }], total: 1 })).toBe(false);
    expect(isRecipeList([{ id: 1, title: "Soup" }])).toBe(false);
    expect(isRecipeList({ items: [], total: "1" })).toBe(false);
  });

  it("accepts one recipe only with its ingredients and allergens", () => {
    expect(isRecipeDetail({ id: 1, allergens: [], ingredients: [] })).toBe(
      true,
    );
    expect(isRecipeDetail({ id: 1, allergens: null, ingredients: [{}] })).toBe(
      true,
    );
    expect(isRecipeDetail({ id: 1, allergens: [] })).toBe(false);
    expect(isRecipeDetail({ id: 1, ingredients: [] })).toBe(false);
    expect(isRecipeDetail({ id: 1, allergens: "x", ingredients: [] })).toBe(
      false,
    );
  });
});

describe("defaultAddAudience", () => {
  const family = {
    profiles: [{ id: 7, name: "Ivy" }],
    userAllergies: [],
  } as unknown as Parameters<typeof defaultAddAudience>[1];

  it("is the person alone without family planning", () => {
    expect(defaultAddAudience({ kind: "all" }, null)).toEqual({
      audience: "self",
      familyProfileId: null,
    });
  });

  it("follows the phone: everyone, or the profile being looked at", () => {
    expect(defaultAddAudience({ kind: "all" }, family)).toEqual({
      audience: "shared",
      familyProfileId: null,
    });
    expect(
      defaultAddAudience({ kind: "profile", profileId: 7 }, family),
    ).toEqual({ audience: "profile", familyProfileId: 7 });
  });
});

describe("pickPeople", () => {
  const ivy = { id: 7, name: "Ivy", allergies: [] };
  const family = {
    profiles: [ivy],
    userAllergies: [{ name: "peanuts", severity: "severe" }],
  } as unknown as Parameters<typeof pickPeople>[1];
  const shared = { audience: "shared" as const, familyProfileId: null };

  it("uses the family and the choice when family planning is on", () => {
    expect(pickPeople(shared, family, undefined)).toEqual({
      choice: shared,
      family,
    });
  });

  it("checks the person's own allergies without family planning", () => {
    const allergies = [{ name: "milk", severity: "mild" }] as Parameters<
      typeof pickPeople
    >[2];
    expect(pickPeople(shared, null, allergies)).toEqual({
      choice: { audience: "self", familyProfileId: null },
      family: { profiles: [], userAllergies: allergies },
    });
  });

  it("is unknown while the person's allergies have not loaded", () => {
    expect(pickPeople(shared, null, undefined)).toBeNull();
  });
});

describe("adding: words", () => {
  const reply = (status: number, code?: string, error?: string) => ({
    status,
    body: status === 0 ? null : { code, error },
  });

  it("says the recipe is gone for a 404, not the meal", () => {
    expect(actionProblemText("add", reply(404, "NOT_FOUND", "x"))).toBe(
      "This recipe is no longer in your recipes.",
    );
  });

  it("uses its own words for a server fault", () => {
    expect(actionProblemText("add", reply(500))).toBe(
      "We couldn’t add this to your plan. Please try again.",
    );
  });

  it("announces what was added, with the note when there is one", () => {
    expect(addedText("Soup", "dinner", null)).toBe("Added Soup to Dinner");
    expect(addedText("Soup", "dinner", "Allergens not checked")).toBe(
      "Added Soup to Dinner. Allergens not checked.",
    );
  });
});

// --- Simple Entry and Suggest a meal (slice S4) -----------------------------

describe("addMenu (Simple Entry and Suggest a meal are Premium)", () => {
  it("draws nothing premium while the plan is unknown", () => {
    expect(addMenu("loading")).toBe("hidden");
    expect(addMenu("failed")).toBe("hidden");
  });
  it("shows the rows to a free account, where they explain the upgrade", () => {
    expect(addMenu("free")).toBe("upgrade");
  });
  it("opens them for Premium", () => {
    expect(addMenu("premium")).toBe("open");
  });
});

describe("canEstimate", () => {
  it("needs the three characters a saved recipe title needs", () => {
    expect(canEstimate("  ab ")).toBe(false);
    expect(canEstimate("egg")).toBe(true);
  });
  it("stops at the title's two hundred", () => {
    expect(canEstimate("a".repeat(200))).toBe(true);
    expect(canEstimate("a".repeat(201))).toBe(false);
  });
});

describe("entryRecipe", () => {
  it("is a quick entry of one serving carrying the adjusted totals", () => {
    expect(
      entryRecipe("  Bacon and eggs ", {
        calories: 420,
        protein: 28,
        carbs: 2,
        fat: 33,
      }),
    ).toEqual({
      title: "Bacon and eggs",
      sourceType: "quick_entry",
      caloriesPerServing: "420",
      proteinPerServing: "28",
      carbsPerServing: "2",
      fatPerServing: "33",
      servings: 1,
    });
  });
});

describe("suggestionLine", () => {
  const base = {
    calories: 420,
    prepTimeMinutes: 25,
    difficulty: "Easy" as const,
  };
  it("gives energy, time and difficulty", () => {
    expect(suggestionLine(base)).toBe("420 kcal · 25 min · Easy");
  });
  it("leaves out a time that is not known", () => {
    expect(suggestionLine({ ...base, prepTimeMinutes: 0 })).toBe(
      "420 kcal · Easy",
    );
  });
});

describe("remainingNote", () => {
  it("counts what is left of the day's suggestions", () => {
    expect(remainingNote(3)).toBe("3 new suggestions left today");
    expect(remainingNote(1)).toBe("1 new suggestion left today");
    expect(remainingNote(0)).toBe("No new suggestions left today");
  });
});

describe("aiProblemText", () => {
  const reply = (status: number, code?: string, error?: string) => ({
    status,
    body: status === 0 ? null : { code, error },
  });

  it("says the connection failed when nothing arrived", () => {
    expect(aiProblemText("estimate", reply(0))).toMatch(/connection/);
  });
  it("points a free account at the phone app", () => {
    expect(
      aiProblemText("estimate", reply(403, "PREMIUM_REQUIRED", "x")),
    ).toMatch(/Premium.*phone app/);
  });
  it("says where to allow AI features: the web has no such switch", () => {
    expect(
      aiProblemText("suggest", reply(403, "AI_SHARING_REQUIRED", "x")),
    ).toMatch(/Allow AI features in the OCRecipes phone app/);
  });
  it("says so when AI is switched off on our side", () => {
    expect(
      aiProblemText("suggest", reply(503, "AI_NOT_CONFIGURED", "x")),
    ).toMatch(/isn’t available right now/);
  });
  it("tells the day's limit from a suggestion still on its way", () => {
    expect(
      aiProblemText(
        "suggest",
        reply(429, "DAILY_LIMIT_REACHED", "Daily AI suggestion limit reached"),
      ),
    ).toMatch(/used today’s/);
    expect(
      aiProblemText(
        "suggest",
        reply(
          429,
          "DAILY_LIMIT_REACHED",
          "A suggestion is already being generated",
        ),
      ),
    ).toMatch(/already on its way/);
  });
  it("asks for a pause on any other 429", () => {
    expect(aiProblemText("estimate", reply(429))).toMatch(/Wait a minute/);
  });
  it("falls back to words for the thing that was tried", () => {
    expect(aiProblemText("estimate", reply(500))).toMatch(/simpler/);
    expect(aiProblemText("extra", reply(500))).toMatch(/Try another/);
    expect(aiProblemText("suggest", reply(500))).toMatch(/suggestions/);
  });
});

describe("what the AI routes sent", () => {
  const food = {
    name: "bacon",
    quantity: 3,
    unit: "slices",
    calories: 129,
    protein: 9,
    carbs: 0,
    fat: 10,
    servingSize: "3 slices (24 g)",
  };
  it("takes a list of foods, with nutrition that may be missing", () => {
    expect(isFoodList({ items: [food] })).toBe(true);
    expect(isFoodList({ items: [{ ...food, calories: null }] })).toBe(true);
    expect(isFoodList({ items: [] })).toBe(true);
  });
  it("refuses foods without a name or an amount", () => {
    expect(isFoodList({ items: [{ ...food, name: 5 }] })).toBe(false);
    expect(isFoodList({ items: [{ ...food, quantity: "3" }] })).toBe(false);
    expect(isFoodList({ items: [{ ...food, calories: "129" }] })).toBe(false);
    expect(isFoodList([food])).toBe(false);
  });

  const suggestion = {
    title: "Lentil soup",
    description: "Warm",
    calories: 400,
    protein: 20,
    carbs: 50,
    fat: 10,
    prepTimeMinutes: 30,
    difficulty: "Easy",
    ingredients: [{ name: "lentils" }],
    instructions: ["Simmer"],
    dietTags: [],
  };
  it("takes suggestions with the count left today", () => {
    expect(
      isSuggestionReply({ suggestions: [suggestion], remainingToday: 9 }),
    ).toBe(true);
  });
  it("refuses a suggestion that could not be saved or checked", () => {
    const bad = (change: object) =>
      isSuggestionReply({
        suggestions: [{ ...suggestion, ...change }],
        remainingToday: 9,
      });
    expect(bad({ title: undefined })).toBe(false);
    expect(bad({ calories: "400" })).toBe(false);
    expect(bad({ ingredients: undefined })).toBe(false);
    expect(bad({ ingredients: [{ name: 1 }] })).toBe(false);
    expect(isSuggestionReply({ suggestions: [suggestion] })).toBe(false);
  });
});

describe("Change this meal (slice S5)", () => {
  const meal = { id: 7 };

  it("is offered only once the day's eaten meals are known and this is not one", () => {
    expect(canChangeMeal(meal, new Set())).toBe(true);
    expect(canChangeMeal(meal, new Set([7]))).toBe(false);
    expect(canChangeMeal(meal, undefined)).toBe(false);
  });

  it("says what the meal changed to, with the allergen note when there is one", () => {
    expect(changedText("Lentil soup", null)).toBe("Changed to Lentil soup");
    expect(changedText("Lentil soup", "Allergens not checked")).toBe(
      "Changed to Lentil soup. Allergens not checked.",
    );
  });

  it("says the servings stay only when there is more than one way to read the numbers", () => {
    expect(keptServingsNote("1")).toBeNull();
    expect(keptServingsNote(null)).toBeNull();
    expect(keptServingsNote("2.00")).toBe(
      "This meal stays at 2 servings on the plan.",
    );
    expect(keptServingsNote("0.50")).toBe(
      "This meal stays at 0.5 servings on the plan.",
    );
  });

  const reply = (status: number, code?: string, error?: string) => ({
    status,
    body: status === 0 ? null : { code, error },
  });

  it("explains why an eaten meal cannot be changed", () => {
    expect(
      actionProblemText("change", reply(409, "ALREADY_CONFIRMED", "x")),
    ).toBe("This meal is already marked as eaten, so it can’t be changed.");
  });

  it("tells a meal that is gone from a recipe that is gone", () => {
    expect(
      actionProblemText("change", reply(404, "NOT_FOUND", "Item not found")),
    ).toBe("This meal is no longer in your plan.");
    expect(
      actionProblemText("change", reply(404, "NOT_FOUND", "Recipe not found")),
    ).toBe("This recipe is no longer in your recipes.");
  });

  it("has its own words for a failure with no reason", () => {
    expect(actionProblemText("change", reply(500))).toBe(
      "We couldn’t change this meal. Please try again.",
    );
  });

  it("leaves the meal's own recipe out of the list, and out of the count", () => {
    const list = { items: [{ id: 1 }, { id: 2 }], total: 60 };
    expect(withoutRecipe(list, 2)).toEqual({ items: [{ id: 1 }], total: 59 });
    // Not among the loaded ones: nothing to leave out.
    expect(withoutRecipe(list, 9)).toEqual(list);
  });
});
