import { describe, it, expect } from "vitest";
import type { CoachBlock } from "@shared/schemas/coach-blocks";
import { coachBlockSchema } from "@shared/schemas/coach-blocks";
import { searchLinesOf } from "../chat-search-lines";

const CARD = "3f1d2c4b-5a69-4788-9a0b-1c2d3e4f5a6b";
const none = { calories: 0, protein: 0, carbs: 0, fat: 0 };

/** A reply's metadata; each block must be one the app could really draw. */
const reply = (...blocks: unknown[]) => ({
  blocks: blocks.map((b): CoachBlock => coachBlockSchema.parse(b)),
});

const foodCard = (names: string[], fromPhoto = false) => ({
  type: "write_card",
  cardId: CARD,
  status: "live",
  kind: "food",
  payload: {
    items: names.map((name) => ({
      name,
      unitLabel: "serving",
      perUnit: none,
      count: 1,
      source: "estimate",
    })),
    mealType: "lunch",
    day: "today",
    ...(fromPhoto && { fromPhoto: true }),
  },
});

const dish = (title: string) => ({
  source: "mine",
  id: 4,
  title,
  calories: 400,
  protein: 20,
});

describe("searchLinesOf", () => {
  it("ties a food card's names to the card, which says if it was saved", () => {
    expect(searchLinesOf(reply(foodCard(["Eggs", "Rye toast"])))).toEqual([
      { kind: "meals", text: "Eggs", cardId: CARD, forFamily: false },
      { kind: "meals", text: "Rye toast", cardId: CARD, forFamily: false },
    ]);
  });

  it("finds a photo's foods whether or not the card was saved", () => {
    expect(searchLinesOf(reply(foodCard(["Ramen"], true)))).toEqual([
      { kind: "meals", text: "Ramen", cardId: CARD, forFamily: false },
      { kind: "photos", text: "Ramen", cardId: null, forFamily: false },
    ]);
  });

  it("reads a day log: eaten as meals, still planned as plans", () => {
    const lines = searchLinesOf(
      reply({
        type: "day_log",
        date: "2026-12-20",
        snapshot: {
          totals: none,
          goals: none,
          items: ["Oats", null].map((name, i) => ({
            id: i + 1,
            mealPlanItemId: null,
            name,
            mealType: "breakfast",
            servings: 1,
            calories: 300,
            protein: null,
            carbs: null,
            fat: null,
            loggedAt: "2026-12-20T15:00:00Z",
          })),
          planned: [
            ["Chili", false],
            ["Lea's pasta", true],
          ].map(([name, forFamily], i) => ({
            id: i + 5,
            name,
            mealType: "dinner",
            servings: 1,
            calories: null,
            forFamily,
          })),
        },
      }),
    );
    expect(lines).toEqual([
      { kind: "meals", text: "Oats", cardId: null, forFamily: false },
      { kind: "plans", text: "Chili", cardId: null, forFamily: false },
      { kind: "plans", text: "Lea's pasta", cardId: null, forFamily: true },
    ]);
  });

  it("reads the titles of every recipe card", () => {
    const lines = searchLinesOf(
      reply(
        {
          type: "recipe_card",
          recipe: {
            title: "Lentil soup",
            calories: 300,
            protein: 18,
            prepTime: "20 min",
            imageUrl: null,
            recipeId: 9,
            source: "community",
          },
        },
        {
          type: "my_recipe",
          recipe: {
            recipeId: 3,
            title: "Nan's stew",
            calories: null,
            protein: null,
            minutes: null,
            imageUrl: null,
          },
        },
        {
          type: "recipe_results",
          source: "community",
          items: [
            {
              id: 1,
              source: "community",
              title: "Tofu bowl",
              imageUrl: null,
              readyInMinutes: null,
              calories: null,
            },
          ],
          actions: [],
          notice: null,
          flow: {
            flowId: CARD,
            stage: "results",
            request: "tofu",
            query: { q: "tofu" },
            round: 0,
            shownIds: [],
          },
        },
      ),
    );
    expect(lines.map((l) => [l.kind, l.text])).toEqual([
      ["recipes", "Lentil soup"],
      ["recipes", "Nan's stew"],
      ["recipes", "Tofu bowl"],
    ]);
  });

  it("reads planned dishes and grocery list names, not the groceries", () => {
    const lines = searchLinesOf(
      reply(
        {
          type: "write_card",
          cardId: CARD,
          status: "live",
          kind: "plan",
          payload: {
            rows: [
              {
                plannedDate: "2026-12-21",
                mealType: "dinner",
                recipe: dish("Tacos"),
                alternatives: [dish("Never shown")],
                alreadyPlanned: null,
              },
            ],
            shoppingListId: null,
          },
        },
        {
          type: "week_plan",
          startDate: "2026-12-21",
          snapshot: {
            meals: [
              ["Curry", "shared"],
              ["Kid's rice", "profile"],
            ].map(([name, audience], i) => ({
              id: i + 1,
              plannedDate: "2026-12-21",
              mealType: "dinner",
              name,
              servings: 1,
              calories: null,
              recipeId: null,
              imageUrl: null,
              minutes: null,
              audience,
              familyProfileId: audience === "profile" ? 1 : null,
              eaten: false,
            })),
          },
        },
        {
          type: "grocery_list",
          listId: 2,
          snapshot: {
            title: "Party list",
            openCount: 1,
            boughtCount: 0,
            items: [
              { id: 1, name: "Milk", quantity: null, unit: null, count: 1 },
            ],
          },
        },
      ),
    );
    expect(lines.map((l) => [l.kind, l.text, l.forFamily])).toEqual([
      ["plans", "Tacos", false],
      ["plans", "Curry", false],
      ["plans", "Kid's rice", true],
      ["plans", "Party list", false],
    ]);
  });

  it("tidies spaces, and gives a name once per kind", () => {
    const lines = searchLinesOf(
      reply(foodCard(["Fried  rice\n", "Fried rice", "   "])),
    );
    expect(lines.map((l) => l.text)).toEqual(["Fried rice"]);
  });

  it("skips what it can't read and keeps the rest", () => {
    const [good] = reply(foodCard(["Eggs"])).blocks;
    const lines = searchLinesOf({
      blocks: [{ type: "from_the_future" }, null, good],
    });
    expect(lines.map((l) => l.text)).toEqual(["Eggs"]);
    for (const metadata of [null, undefined, "x", {}, { blocks: "x" }]) {
      expect(searchLinesOf(metadata)).toEqual([]);
    }
  });
});
