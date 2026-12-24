import { describe, it, expect } from "vitest";
import type { CoachBlock } from "@shared/schemas/coach-blocks";
import { coachBlockSchema } from "@shared/schemas/coach-blocks";
import { recipeChatMetadataSchema } from "@shared/schemas/recipe-chat";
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

/** A line that is on no save card. */
const plain = {
  cardId: null,
  cardRow: null,
  cardOption: null,
  forFamily: false,
};

describe("searchLinesOf", () => {
  it("ties a food card's names to the card, which says if it was saved", () => {
    expect(searchLinesOf(reply(foodCard(["Eggs", "Rye toast"])))).toEqual([
      { ...plain, kind: "meals", text: "Eggs", cardId: CARD, cardRow: 0 },
      { ...plain, kind: "meals", text: "Rye toast", cardId: CARD, cardRow: 1 },
    ]);
  });

  it("finds a photo's foods whether or not the card was saved", () => {
    expect(searchLinesOf(reply(foodCard(["Ramen"], true)))).toEqual([
      { ...plain, kind: "meals", text: "Ramen", cardId: CARD, cardRow: 0 },
      { ...plain, kind: "photos", text: "Ramen" },
    ]);
  });

  it("finds what a photo named on any card: a label, a receipt, a menu", () => {
    const pantry = {
      type: "write_card",
      cardId: CARD,
      status: "live",
      kind: "pantry",
      payload: {
        rows: [
          {
            action: "add",
            name: "Bread",
            quantity: null,
            unit: null,
            itemId: null,
            held: null,
            all: false,
            expiresInDays: null,
          },
        ],
      },
    };
    const picks = {
      type: "suggestion_list",
      items: [{ title: "Grilled fish", subtitle: "Light", action: null }],
    };
    const blocks = [foodCard(["Granola"]), pantry, picks];
    const photos = (metadata: unknown) =>
      searchLinesOf(metadata).filter((l) => l.kind === "photos");
    expect(photos({ blocks, photo: true })).toEqual([
      { ...plain, kind: "photos", text: "Granola" },
      { ...plain, kind: "photos", text: "Bread" },
      { ...plain, kind: "photos", text: "Grilled fish" },
    ]);
    // The same cards, typed for.
    expect(photos({ blocks })).toEqual([]);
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
      { ...plain, kind: "meals", text: "Oats" },
      { ...plain, kind: "plans", text: "Chili" },
      { ...plain, kind: "plans", text: "Lea's pasta", forFamily: true },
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
                alternatives: [dish("Ramen bowl")],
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
      ["plans", "Ramen bowl", false],
      ["plans", "Curry", false],
      ["plans", "Kid's rice", true],
      ["plans", "Party list", false],
    ]);
    // Numbered as the card's edits number them: null is the first suggestion.
    expect(lines.slice(0, 3)).toMatchObject([
      { cardId: CARD, cardRow: 0, cardOption: null },
      { cardId: CARD, cardRow: 0, cardOption: 0 },
      { cardId: null, cardRow: null, cardOption: null },
    ]);
  });

  it("reads the title of a recipe the Coach wrote, saved beside the cards", () => {
    const recipe = {
      title: "Smoky beans",
      description: "",
      difficulty: "easy",
      timeEstimate: "20 min",
      servings: 2,
      ingredients: [],
      instructions: [],
      dietTags: [],
    };
    const metadata = recipeChatMetadataSchema.parse({
      metadataVersion: 1,
      recipe,
      allergenWarning: null,
      imageUrl: null,
    });
    expect(searchLinesOf(metadata)).toEqual([
      { ...plain, kind: "recipes", text: "Smoky beans" },
    ]);
  });

  it("tidies spaces, and gives a name once for each place it is in", () => {
    const lines = searchLinesOf(
      reply(foodCard(["Fried  rice\n", "Fried rice", "   "], true)),
    );
    expect(lines.map((l) => [l.kind, l.text, l.cardRow])).toEqual([
      ["meals", "Fried rice", 0],
      ["meals", "Fried rice", 1],
      ["photos", "Fried rice", null],
    ]);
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

  it("finds the recipe whose numbers a composed card shows", () => {
    const recipe = (title: string) => ({ source: "mine", id: 1, title });
    const card = {
      type: "composed_card",
      title: "Is it enough?",
      date: "2026-12-24",
      parts: [
        {
          part: "stat",
          label: "Protein",
          recipe: recipe("Chili"),
          value: 24,
          unit: "g",
        },
        { part: "stat", label: "Average", value: 101, unit: "g" },
        {
          part: "macro_bar",
          label: "Curry",
          recipe: recipe("Curry"),
          protein: 1,
          carbs: 2,
          fat: 3,
        },
        {
          part: "macro_bar",
          label: "Daily average",
          protein: 1,
          carbs: 2,
          fat: 3,
        },
        { part: "image", url: "https://img.test/a.jpg", alt: "Salmon" },
        {
          part: "needs",
          recipe: recipe("Soup"),
          servings: 4,
          people: 4,
          rows: [{ name: "Peas", quantity: null, unit: null, state: "have" }],
        },
      ],
      buttons: [],
    };
    // The schema drops a block it doesn't accept, and this would find nothing.
    expect(
      searchLinesOf({ metadataVersion: 1, blocks: [card] }).map((l) => l.text),
    ).toEqual(["Chili", "Curry", "Salmon", "Soup"]);
  });

  it("finds the dishes and foods named on a composed card, at any depth", () => {
    const recipe = (id: number, title: string) => ({
      source: "mine",
      id,
      title,
      calories: null,
      protein: null,
      minutes: null,
      imageUrl: null,
    });
    const card = {
      type: "composed_card",
      title: "Saturday dinner",
      date: "2026-12-24",
      parts: [
        {
          part: "choice",
          facts: [],
          options: [
            { ...recipe(1, "Lemon salmon"), toBuy: null, toCheck: null },
            { ...recipe(2, "Bean chili"), toBuy: null, toCheck: null },
          ],
        },
        {
          part: "section",
          title: "Already there",
          parts: [
            {
              part: "stack",
              parts: [
                {
                  part: "list",
                  rows: [
                    { kind: "recipe", recipe: recipe(3, "Spinach curry") },
                    {
                      kind: "planned",
                      name: "Lentil soup",
                      plannedDate: "2026-12-26",
                      mealType: "dinner",
                      calories: null,
                    },
                    {
                      kind: "logged",
                      name: "Eggs on rye",
                      loggedOn: "2026-12-22",
                      mealType: "breakfast",
                      calories: null,
                      protein: null,
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
      buttons: [],
    };
    expect(
      searchLinesOf({ blocks: [card] }).map((l) => [l.kind, l.text]),
    ).toEqual([
      ["recipes", "Lemon salmon"],
      ["recipes", "Bean chili"],
      ["recipes", "Spinach curry"],
      ["plans", "Lentil soup"],
      ["meals", "Eggs on rye"],
    ]);
  });
});
