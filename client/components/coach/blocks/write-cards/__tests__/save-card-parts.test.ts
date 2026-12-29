import { afterEach, describe, expect, it, vi } from "vitest";

import type {
  FoodCardPayload,
  PantryCardPayload,
  PlanCardPayload,
  WriteCardBlock,
  WriteCardKind,
  WriteCardPayload,
} from "@shared/schemas/coach-write-cards";
import {
  rowSaysItAll,
  saveCardRow,
  saveCardStart,
  slideState,
} from "../save-card-parts";

const block = (
  kind: WriteCardKind,
  payload: WriteCardPayload,
): WriteCardBlock => ({
  type: "write_card",
  cardId: "7a2c3b9e-1a2b-4c3d-8e9f-0a1b2c3d4e5f",
  kind,
  status: "live",
  payload,
});
const item = (name: string, calories: number, count = 1) => ({
  name,
  unitLabel: "piece",
  perUnit: { calories, protein: 1, carbs: 1, fat: 1 },
  count,
  source: "lookup" as const,
});
const food = (
  items: FoodCardPayload["items"],
  over: Partial<FoodCardPayload> = {},
) => block("food", { items, mealType: "breakfast", day: "today", ...over });
const change = (over: Partial<PantryCardPayload["rows"][number]>) => ({
  action: "add" as const,
  name: "eggs",
  quantity: null,
  unit: null,
  itemId: null,
  held: null,
  all: false,
  expiresInDays: null,
  ...over,
});
const pantry = (...rows: PantryCardPayload["rows"]) =>
  block("pantry", { rows });
const meal = (
  title: string,
  over: Partial<PlanCardPayload["rows"][number]> = {},
) => ({
  plannedDate: "2026-12-30",
  mealType: "dinner" as const,
  recipe: { source: "mine" as const, id: 1, title, calories: 500, protein: 30 },
  alternatives: [],
  alreadyPlanned: null,
  ...over,
});
const plan = (
  rows: PlanCardPayload["rows"],
  over: Partial<PlanCardPayload> = {},
) => block("plan", { rows, shoppingListId: null, ...over });
const shopping = {
  lists: [{ id: 5, title: "Weekly shop" }],
  defaultListId: 5,
  newListName: "Meals",
  ingredients: {},
};
const grocery = (names: string[], defaultListId: number | null = 5) =>
  block("grocery", {
    items: names.map((name) => ({
      name,
      quantity: null,
      unit: null,
      ticked: true,
    })),
    lists: [{ id: 5, title: "Weekly shop" }],
    defaultListId,
    newListName: "Groceries",
  });

const eggs = food([item("large eggs", 100, 2), item("toast", 140)]);

describe("a food card's row", () => {
  afterEach(() => vi.restoreAllMocks());

  it("names each food with its count, and says calories, meal and day", () => {
    expect(saveCardRow(eggs, {})).toEqual({
      title: "2 large eggs, 1 toast",
      detail: "340 cal · Breakfast · Today",
    });
    expect(rowSaysItAll(eggs, {})).toBe(true);
    expect(saveCardStart(eggs)).toEqual({ start: "row", needsSeen: [] });
  });

  it("follows the edits", () => {
    expect(
      saveCardRow(eggs, {
        counts: [3, 0],
        mealType: "lunch",
        day: "yesterday",
      }),
    ).toEqual({
      title: "3 large eggs",
      detail: "300 cal · Lunch · Yesterday",
    });
  });

  it("writes a big number as the rest of the app does", () => {
    const big = [item("pizza", 1200)];
    expect(saveCardRow(food(big), {}).detail).toMatch(/^1,200 cal/);
    expect(saveCardRow(food(big, { fromPhoto: true }), {}).detail).toMatch(
      /^About 900 to 1,500 cal/,
    );
  });

  it("writes it the same on a phone that groups with a dot", () => {
    // The row reads the number back out of these words.
    vi.spyOn(Number.prototype, "toLocaleString").mockImplementation(function (
      this: number,
      locale,
      options,
    ) {
      return new Intl.NumberFormat(locale ?? "de-DE", options).format(this);
    });
    expect((1200).toLocaleString()).toBe("1.200");
    const big = [item("pizza", 1200)];
    expect(saveCardRow(food(big), {}).detail).toMatch(/^1,200 cal/);
    expect(saveCardRow(food(big, { fromPhoto: true }), {}).detail).toMatch(
      /^About 900 to 1,500 cal/,
    );
  });

  it("says nothing is selected when every food is out", () => {
    expect(saveCardRow(eggs, { counts: [0, 0] }).title).toBe(
      "Nothing selected",
    );
    expect(rowSaysItAll(eggs, { counts: [0, 0] })).toBe(false);
  });

  it.each([
    ["five foods", ["porridge", "blueberries", "honey", "walnuts", "milk"]],
    ["one long name", ["a".repeat(60)]],
  ])("starts at Foods with %s", (_, names) => {
    const long = food(names.map((n) => item(n, 50)));
    expect(rowSaysItAll(long, {})).toBe(false);
    expect(saveCardStart(long)).toEqual({
      start: { part: "foods" },
      needsSeen: ["foods"],
    });
  });

  it("names as many as fit, and says how many more", () => {
    const five = ["porridge", "blueberries", "honey", "walnuts", "milk"];
    expect(saveCardRow(food(five.map((n) => item(n, 50))), {}).title).toBe(
      "1 porridge, 1 blueberries, 1 honey and 2 more",
    );
    // Never cut in the middle of a name.
    const long = food([item("a".repeat(60), 50), item("toast", 90)]);
    expect(saveCardRow(long, {}).title).toBe(`1 ${"a".repeat(60)} and 1 more`);
  });

  it("counts 44 characters as enough, and 45 as too many", () => {
    // "1 " comes before the name.
    expect(rowSaysItAll(food([item("a".repeat(42), 50)]), {})).toBe(true);
    expect(rowSaysItAll(food([item("a".repeat(43), 50)]), {})).toBe(false);
  });

  it("gives a photo's calories as a range, and says where it is from", () => {
    const photo = food(
      [
        { ...item("Burger", 500), confidence: 1 },
        { ...item("Fries", 300), confidence: 0.5 },
      ],
      { fromPhoto: true, mealType: "lunch" },
    );
    expect(saveCardRow(photo, {})).toEqual({
      title: "Burger, Fries",
      detail: "About 680 to 930 cal · Lunch · Today\nEstimated from your photo",
    });
    // No range for nothing.
    expect(saveCardRow(photo, { counts: [0, 0] })).toEqual({
      title: "Nothing selected",
      detail: "Lunch · Today\nEstimated from your photo",
    });
  });
});

describe("a pantry card", () => {
  it("is a row when it only adds or uses some", () => {
    const b = pantry(change({}), change({ action: "use", name: "milk" }));
    expect(saveCardRow(b, {}).title).toBe("Add eggs, use milk");
    expect(saveCardStart(b)).toEqual({ start: "row", needsSeen: [] });
  });

  it("says how much", () => {
    const b = pantry(
      change({ quantity: "12.00" }),
      change({
        action: "use",
        name: "milk",
        quantity: "1",
        unit: "L",
        held: "2",
      }),
    );
    expect(saveCardRow(b, {}).title).toBe(
      "Add eggs (12), use milk (1 L of 2 L)",
    );
  });

  it.each([
    ["removes something", change({ action: "remove", name: "ham" })],
    ["uses the last of something", change({ action: "use", all: true })],
  ])("starts open when it %s", (_, row) => {
    const b = pantry(row);
    expect(rowSaysItAll(b, {})).toBe(false);
    expect(saveCardStart(b)).toEqual({
      start: { part: "changes" },
      needsSeen: ["changes"],
    });
  });
});

describe("a plan card", () => {
  const day = new Date("2026-12-30T12:00:00").toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
  });

  it("is a row when the row can name its meals", () => {
    const b = plan([meal("Bean chili")]);
    expect(saveCardRow(b, {})).toEqual({
      title: "Bean chili",
      detail: `Dinner ${day}`,
    });
    expect(saveCardStart(b)).toEqual({ start: "row", needsSeen: [] });
  });

  it("says when it adds the shopping too, and to which list", () => {
    const b = plan([meal("Bean chili")], { shopping });
    expect(saveCardRow(b, {}).detail).toBe(
      `Dinner ${day} · Adds the shopping too, to Weekly shop`,
    );
    expect(saveCardRow(b, { shoppingListId: "new" }).detail).toBe(
      `Dinner ${day} · Adds the shopping too, to a new list, Meals`,
    );
    expect(saveCardRow(b, { addShopping: false }).detail).toBe(`Dinner ${day}`);
  });

  it("says so for the user's own list, once it is ticked", () => {
    const b = plan([meal("Bean chili")], { shoppingListId: 5 });
    expect(saveCardRow(b, {}).detail).toBe(`Dinner ${day}`);
    expect(saveCardRow(b, { addShopping: true }).detail).toBe(
      `Dinner ${day} · Adds the shopping too`,
    );
  });

  it("counts the meals when it can't name them", () => {
    const b = plan(
      ["Bean chili", "Tomato pasta", "a".repeat(30)].map((t) => meal(t)),
    );
    expect(saveCardRow(b, {})).toEqual({
      title: "Bean chili, Tomato pasta and 1 more",
      detail: "3 dinners",
    });
  });

  it("starts at Meals beside a meal already there", () => {
    const b = plan([meal("Bean chili", { alreadyPlanned: "Curry" })]);
    expect(rowSaysItAll(b, {})).toBe(false);
    expect(saveCardStart(b)).toEqual({
      start: { part: "meals" },
      needsSeen: ["meals"],
    });
  });
});

describe("a grocery card's row", () => {
  it("names what it adds, and the list", () => {
    const b = grocery(["milk", "bread"]);
    expect(saveCardRow(b, {})).toEqual({
      title: "milk, bread",
      detail: "To Weekly shop",
    });
    expect(saveCardRow(b, { ticked: [true, false], listId: "new" })).toEqual({
      title: "milk",
      detail: "To a new list, Groceries",
    });
    expect(saveCardStart(b)).toEqual({ start: "row", needsSeen: [] });
    expect(saveCardRow(grocery(["milk"], null), {}).detail).toBe(
      "To a new list, Groceries",
    );
  });

  it("says how much, as the card does", () => {
    const b = block("grocery", {
      items: [{ name: "milk", quantity: "2", unit: "L", ticked: true }],
      lists: [],
      defaultListId: null,
      newListName: "Groceries",
    });
    expect(saveCardRow(b, {}).title).toBe("milk (2 L)");
  });

  it("starts at Items when it can't name them all", () => {
    expect(saveCardStart(grocery(["milk", "bread", "a".repeat(40)]))).toEqual({
      start: { part: "items" },
      needsSeen: ["items"],
    });
  });
});

describe("the kinds that always start open", () => {
  const goals = block("goals", {
    rows: [
      { key: "calories", current: 1800, proposed: 2000 },
      { key: "protein", current: null, proposed: 150 },
    ],
  });
  const allergy = block("allergy", { allergen: "milk" });
  const family = block("family", {
    name: "Sam",
    allergens: ["milk", "eggs"],
  });
  const reminders = block("reminders", {
    changes: [{ key: "meal-log", on: true }],
  });

  it.each([
    ["goals", goals],
    ["severity", allergy],
    ["severity", family],
    ["reminders", reminders],
  ])("at %s", (part, b) => {
    expect(rowSaysItAll(b, {})).toBe(false);
    expect(saveCardStart(b)).toEqual({
      start: { part },
      needsSeen: [part],
    });
  });

  it("keeps a heading, and what it would save under it", () => {
    expect(saveCardRow(goals, { values: [2100, 150] })).toEqual({
      title: "New daily goals",
      detail: "2,100 cal · 150 g protein",
    });
    expect(saveCardRow(allergy, {})).toEqual({
      title: "Add milk to your allergies",
      detail: "Choose how severe",
    });
    expect(saveCardRow(allergy, { severity: "severe" }).detail).toBe("Severe");
    expect(saveCardRow(family, {})).toEqual({
      title: "Add Sam to your family",
      detail: "Dairy/Milk, Eggs",
    });
    expect(saveCardRow(family, { severities: ["mild", null] }).detail).toBe(
      "Dairy/Milk (mild), Eggs",
    );
  });

  it("but a person with no allergies is all in the row", () => {
    const b = block("family", { name: "Sam", allergens: [] });
    expect(saveCardRow(b, {}).detail).toBe("No allergies listed");
    expect(saveCardStart(b)).toEqual({ start: "row", needsSeen: [] });
  });
});

describe("the slide's own state", () => {
  const at = { view: "open", saving: false, holding: false } as const;
  it("waits, saves, and holds its tick", () => {
    expect(slideState(at)).toBe("ready");
    expect(slideState({ ...at, saving: true })).toBe("saving");
    expect(slideState({ ...at, view: "saved", holding: true })).toBe("logged");
  });

  it("goes home when the save failed, or was taken back", () => {
    expect(slideState({ ...at, saving: false })).toBe("ready");
    expect(slideState({ ...at, view: "saved" })).toBe("ready");
  });
});
