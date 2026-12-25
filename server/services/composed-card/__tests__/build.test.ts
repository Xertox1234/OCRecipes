import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  createMockCommunityRecipe,
  createMockMealPlanRecipe,
  createMockPantryItem,
  createMockRecipeIngredient,
  createMockUserProfile,
} from "../../../__tests__/factories";
import { COMPOSED_CARD_SAMPLES } from "@shared/constants/composed-card-samples";
import { containsUnsafeCoachAdvice } from "../../../lib/ai-safety";
import { storage } from "../../../storage";
import { readIntakeWindow, type IntakeWindow } from "../../intake-window";
import { cardTurnFlags } from "../../coach-pro-chat/card-request";
import { buildComposedCardBlock, composeCard } from "../index";
import { readComposedRequest } from "../request";
import { CHILI, PROTEIN, SATURDAY, TONIGHT } from "./approved-cards";

const log = vi.hoisted(() => ({ info: vi.fn() }));
vi.mock("../../../lib/logger", async (actual) => ({
  ...(await actual<typeof import("../../../lib/logger")>()),
  createServiceLogger: () => log,
}));
vi.mock("../../../storage/pantry", () => ({ MAX_PANTRY_ITEMS: 500 }));
vi.mock("../../intake-window", () => ({ readIntakeWindow: vi.fn() }));
vi.mock("../../../storage", () => ({
  storage: {
    getUserProfile: vi.fn(),
    getMealPlanRecipesByIds: vi.fn(),
    getMealPlanRecipeWithIngredients: vi.fn(),
    getVisibleCommunityRecipesByIds: vi.fn(),
    getPantryItems: vi.fn(),
    getPantryItemsExpiringBetween: vi.fn(),
    getPlannedMealsInRange: vi.fn(),
    getDailyLogItems: vi.fn(),
  },
}));

// 03:30 UTC on the 25th is still Thursday the 24th in Phoenix.
const ctx = {
  userId: "u1",
  tz: "America/Phoenix",
  now: new Date("2026-12-25T03:30:00Z"),
};

const chili = createMockMealPlanRecipe({
  id: 11,
  userId: "u1",
  title: "Bean chili",
  servings: 4,
  caloriesPerServing: "480.40",
  proteinPerServing: "24.00",
  carbsPerServing: "60.00",
  fatPerServing: "12.00",
  prepTimeMinutes: 10,
  cookTimeMinutes: 40,
  instructions: ["Cook it."],
  imageUrl: "https://img.test/chili.jpg",
});
const curry = createMockMealPlanRecipe({
  id: 12,
  userId: "u1",
  title: "Spinach curry",
  caloriesPerServing: null,
  proteinPerServing: null,
  prepTimeMinutes: 10,
  cookTimeMinutes: null,
  instructions: [],
});
const chiliIngredients = [
  createMockRecipeIngredient({ name: "Beans", quantity: "2", unit: "can" }),
  createMockRecipeIngredient({ name: "Tomatoes", quantity: "2", unit: "can" }),
  createMockRecipeIngredient({ name: "Rice", quantity: "200", unit: "g" }),
];
const salmon = createMockCommunityRecipe({
  id: 21,
  title: "Lemon salmon",
  servings: 2,
  caloriesPerServing: "520",
  proteinPerServing: "38",
  timeEstimate: "25 min",
  ingredients: [
    { name: "Salmon", quantity: "2", unit: "fillet" },
    { name: "Lemon", quantity: "1", unit: "" },
  ],
  allergens: [{ id: "fish", viaDerived: false }],
});

const WEEK: IntakeWindow = {
  from: "2026-12-18",
  to: "2026-12-24",
  goals: { calories: 2000, protein: 130, carbs: null, fat: null },
  sensitive: false,
  days: [88, 104, 71, 96, 84, 133, 68].map((protein, i) => ({
    date: `2026-12-${18 + i}`,
    meals: i === 2 ? 0 : 3,
    calories: 1900,
    protein,
    carbs: 200,
    fat: 60,
  })),
};

function seed() {
  vi.mocked(storage.getUserProfile).mockResolvedValue(
    createMockUserProfile({ allergies: [] }),
  );
  vi.mocked(storage.getMealPlanRecipesByIds).mockImplementation(async (ids) =>
    [chili, curry].filter((r) => ids.includes(r.id)),
  );
  vi.mocked(storage.getMealPlanRecipeWithIngredients).mockImplementation(
    async (id) =>
      id === 11 ? { ...chili, ingredients: chiliIngredients } : undefined,
  );
  vi.mocked(storage.getVisibleCommunityRecipesByIds).mockImplementation(
    async (ids) => [salmon].filter((r) => ids.includes(r.id)),
  );
  vi.mocked(storage.getPantryItems).mockResolvedValue([
    createMockPantryItem({ name: "bean", quantity: "3", unit: "can" }),
    createMockPantryItem({ name: "Rice", quantity: "1", unit: "bag" }),
  ]);
  vi.mocked(storage.getPantryItemsExpiringBetween).mockResolvedValue([
    createMockPantryItem({
      name: "Spinach",
      expiresAt: new Date("2026-12-26T02:00:00Z"),
    }),
  ]);
  vi.mocked(storage.getPlannedMealsInRange).mockResolvedValue([]);
  vi.mocked(storage.getDailyLogItems).mockResolvedValue([]);
  vi.mocked(readIntakeWindow).mockResolvedValue(WEEK);
}

beforeEach(() => {
  vi.clearAllMocks();
  seed();
});

async function compose(raw: unknown) {
  const read = readComposedRequest(raw);
  if (!read || "refused" in read) throw new Error(JSON.stringify(read));
  return composeCard(read.request, ctx);
}
async function card(raw: unknown) {
  const made = await compose(raw);
  if ("refused" in made) throw new Error(made.refused);
  return made.block;
}
const base = { type: "composed_card", title: "A card" };
const daysLogged = { part: "stat", figure: "days_logged" };

describe("the approved cards", () => {
  it.each([
    ["TONIGHT", TONIGHT],
    ["PROTEIN", PROTEIN],
    ["SATURDAY", SATURDAY],
    ["CHILI", CHILI],
  ] as const)("%s is the sample the app draws", async (name, request) => {
    // toEqual, not the saved text: this is what the phone's schema accepts.
    expect(await card(request)).toEqual(COMPOSED_CARD_SAMPLES[name]);
  });

  it("use these first: the pantry, two recipes to open, one to plan", async () => {
    const block = await card(TONIGHT);
    expect(block).toMatchObject({
      type: "composed_card",
      date: "2026-12-24",
      parts: [
        {
          part: "list",
          // 02:00 UTC on the 26th is the user's 25th.
          rows: [{ kind: "pantry", name: "Spinach", expiresOn: "2026-12-25" }],
        },
        {
          part: "section",
          parts: [
            {
              part: "list",
              rows: [
                {
                  recipe: { id: 11, calories: 480, minutes: 50 },
                  button: {
                    id: "row-1",
                    action: "open_recipe",
                    options: [
                      {
                        label: "Open",
                        target: { recipe: { source: "mine", id: 11 } },
                      },
                    ],
                  },
                },
                // Nothing stated stays blank, and part of a time isn't all.
                { recipe: { id: 12, calories: null, minutes: null } },
              ],
            },
          ],
        },
      ],
      buttons: [
        {
          id: "main",
          action: "plan_recipe",
          options: [
            {
              label: "Plan Bean chili for dinner today",
              target: {
                recipe: { source: "mine", id: 11 },
                date: "2026-12-24",
                mealType: "dinner",
              },
            },
          ],
        },
      ],
    });
    // Seven of the user's own days, from their midnight.
    expect(storage.getPantryItemsExpiringBetween).toHaveBeenCalledWith(
      "u1",
      new Date("2026-12-24T07:00:00Z"),
      new Date("2026-12-31T07:00:00Z"),
    );
  });

  it("protein: the average by the goal, the days, and words for each pick", async () => {
    const block = await card(PROTEIN);
    expect(block.parts[0]).toEqual({
      part: "stat",
      label: "Average a day",
      // The day not logged and today, still going, are left out.
      value: 101,
      goal: 130,
      unit: "g",
    });
    expect(block.parts[1]).toEqual({
      part: "chart",
      label: "Protein by day",
      unit: "g",
      startDate: "2026-12-18",
      points: [88, 104, null, 96, 84, 133, 68],
      goal: 130,
    });
    expect(block.buttons[0].options.map((o) => o.label)).toEqual([
      "Show me breakfast ideas",
      "Show me lunch ideas",
      "Show me snacks ideas",
    ]);
    expect(readIntakeWindow).toHaveBeenCalledTimes(1);
    expect(readIntakeWindow).toHaveBeenCalledWith(
      "u1",
      "America/Phoenix",
      "2026-12-24",
      7,
    );
  });

  it("Saturday dinner: each choice with its facts and its own button words", async () => {
    const block = await card(SATURDAY);
    expect(block.parts[0]).toMatchObject({
      part: "choice",
      facts: ["calories", "protein", "minutes", "to_buy"],
      options: [
        { source: "community", id: 21, minutes: 25, toBuy: 2, toCheck: 0 },
        { source: "mine", id: 11, minutes: 50, toBuy: 1, toCheck: 1 },
      ],
    });
    expect(block.buttons[0].options).toMatchObject([
      {
        label: "Plan Lemon salmon for dinner on Saturday",
        target: { recipe: { source: "community", id: 21 } },
      },
      {
        label: "Plan Bean chili for dinner on Saturday",
        target: { recipe: { source: "mine", id: 11 } },
      },
    ]);
  });

  it("bean chili for six: amounts as written, what's there worked out for six", async () => {
    const block = await card(CHILI);
    expect(block.parts).toEqual([
      { part: "stepper", value: 6 },
      {
        part: "needs",
        recipe: { source: "mine", id: 11, title: "Bean chili" },
        servings: 4,
        people: 6,
        rows: [
          { name: "beans", quantity: 2, unit: "can", state: "have" },
          { name: "tomatoes", quantity: 2, unit: "can", state: "need" },
          { name: "rice", quantity: 200, unit: "g", state: "check" },
        ],
      },
    ]);
    expect(block.buttons.map((b) => [b.id, b.options[0].label])).toEqual([
      // The tomatoes, and the rice that can't be judged.
      ["main", "Add 2 items to groceries"],
      ["second", "Open recipe"],
    ]);
  });
});

describe("the amounts", () => {
  it("say what's missing for the people asked about", async () => {
    // Three cans hold for six (three needed) and not for eight (four).
    const block = await card({
      ...CHILI,
      parts: [{ part: "stepper", people: 8 }, CHILI.parts[1]],
    });
    expect(block.parts[1]).toMatchObject({
      people: 8,
      rows: [{ state: "need" }, { state: "need" }, { state: "check" }],
    });
    expect(block.buttons[0].options[0].label).toBe("Add 3 items to groceries");
  });

  it("follow the counter only for the recipe it stands beside", async () => {
    vi.mocked(storage.getPantryItems).mockResolvedValue([
      createMockPantryItem({ name: "Salmon", quantity: "2", unit: "fillet" }),
    ]);
    const block = await card({
      ...CHILI,
      buttons: [
        {
          action: "add_to_groceries",
          recipe: { source: "community", id: 21 },
        },
      ],
    });
    // Two fillets hold for the salmon's own two people, not for the chili's six.
    expect(block.buttons[0].options[0].label).toBe("Add 1 item to groceries");
  });

  it("start at the recipe's own servings with no number asked for", async () => {
    const block = await card({
      ...CHILI,
      parts: [{ part: "stepper", people: 900 }, CHILI.parts[1]],
    });
    expect(block.parts[0]).toEqual({ part: "stepper", value: 4 });
  });

  it("have no stepper when the recipe doesn't say how many it feeds", async () => {
    vi.mocked(storage.getMealPlanRecipesByIds).mockResolvedValue([
      { ...chili, servings: null },
    ]);
    const block = await card(CHILI);
    expect(block.parts).toMatchObject([
      // Not one person: nobody said so.
      {
        part: "needs",
        servings: null,
        people: null,
        rows: [{ state: "have" }, { state: "need" }, { state: "check" }],
      },
    ]);
  });

  it("keep an item the pantry can't be judged on, when it is all that's left", async () => {
    vi.mocked(storage.getPantryItems).mockResolvedValue([
      createMockPantryItem({ name: "beans", quantity: "9", unit: "can" }),
      createMockPantryItem({ name: "tomatoes", quantity: "9", unit: "can" }),
      createMockPantryItem({ name: "rice", quantity: "1", unit: "bag" }),
    ]);
    const block = await card({ ...CHILI, parts: [CHILI.parts[1]] });
    expect(block.buttons[0].options).toEqual([
      {
        label: "Add 1 item to groceries",
        target: { recipe: { source: "mine", id: 11 } },
      },
    ]);
  });

  it("count food as there to the end of its last day", async () => {
    // It is 20:30 on the 24th for the user.
    const beans = (expiresAt: string) =>
      vi.mocked(storage.getPantryItems).mockResolvedValue([
        createMockPantryItem({
          name: "beans",
          quantity: "9",
          unit: "can",
          expiresAt: new Date(expiresAt),
        }),
      ]);
    const state = async () => {
      const [, needs] = (await card(CHILI)).parts;
      return needs.part === "needs" && needs.rows[0].state;
    };
    beans("2026-12-24T07:00:00Z");
    expect(await state()).toBe("have");
    beans("2026-12-24T06:59:00Z");
    expect(await state()).toBe("need");
  });

  it("leave a button with nothing to buy off, and out when nothing can change it", async () => {
    vi.mocked(storage.getPantryItems).mockResolvedValue(
      ["beans", "tomatoes", "rice"].map((name) =>
        createMockPantryItem({
          name,
          quantity: "900",
          unit: name === "rice" ? "g" : "can",
        }),
      ),
    );
    const withStepper = await card(CHILI);
    expect(withStepper.buttons[0].options[0]).toMatchObject({
      label: "Nothing to buy",
      off: true,
    });
    const without = await card({ ...CHILI, parts: [CHILI.parts[1]] });
    expect(without.buttons.map((b) => b.action)).toEqual(["open_recipe"]);
  });

  it("leave a button with nothing to buy out when the counter or the pick can't help", async () => {
    const stock = (items: { name: string; unit: string | null }[]) =>
      vi
        .mocked(storage.getPantryItems)
        .mockResolvedValue(
          items.map(({ name, unit }) =>
            createMockPantryItem({ name, quantity: "900", unit }),
          ),
        );
    const buy = (recipe: unknown) => ({ action: "add_to_groceries", recipe });
    stock(salmon.ingredients);
    // The counter is the chili's.
    const other = await card({
      ...CHILI,
      buttons: [buy({ source: "community", id: 21 })],
    });
    expect(other.buttons).toEqual([]);

    // One pick has something to buy: the button stays, off for the other.
    const mixed = await card({ ...SATURDAY, buttons: [buy("choice")] });
    expect(mixed.buttons[0].options.map((o) => !!o.off)).toEqual([true, false]);

    stock([...salmon.ingredients, ...chiliIngredients]);
    const none = await card({ ...SATURDAY, buttons: [buy("choice")] });
    expect(none.buttons).toEqual([]);
  });
});

describe("a choice", () => {
  it("says nothing about buying when nothing asked", async () => {
    const block = await card({
      ...SATURDAY,
      parts: [{ part: "choice", recipes: SATURDAY.parts[0].recipes }],
    });
    // The pantry isn't read, so "two to buy" would be a guess.
    expect(storage.getPantryItems).not.toHaveBeenCalled();
    expect(block.parts[0]).toMatchObject({
      options: [
        { id: 21, toBuy: null, toCheck: null },
        { id: 11, toBuy: null, toCheck: null },
      ],
    });
  });

  it("puts a pick in a sentence without spoiling a name", async () => {
    const labels = async (
      options: string[],
      text = "Show me {choice} ideas",
    ) => {
      const block = await card({
        ...base,
        parts: [{ part: "choice_chips", question: "Which?", options }],
        buttons: [{ action: "ask_coach", text }],
      });
      return block.buttons[0].options.map((o) => o.label);
    };
    expect(await labels(["Lunch", "BBQ", "Italian"])).toEqual([
      "Show me lunch ideas",
      "Show me BBQ ideas",
      "Show me Italian ideas",
    ]);
    expect(await labels(["Lunch", "Dinner"], "{choice} ideas")).toEqual([
      "Lunch ideas",
      "Dinner ideas",
    ]);
  });
});

describe("the model's sentence with a pick in it", () => {
  it("is screened as the person would read and send it", async () => {
    const asking = (text: string, options: string[]) =>
      compose({
        ...base,
        parts: [{ part: "choice_chips", question: "Which one?", options }],
        buttons: [{ action: "ask_coach", text }],
      });
    const text = "You should stop taking {choice}";
    // The reply's own screen sees the halves apart, and passes both.
    for (const half of [text, "insulin"]) {
      expect(containsUnsafeCoachAdvice(half)).toBe(false);
    }
    // One bad choice is enough.
    expect(await asking(text, ["breaks", "insulin"])).toEqual({
      refused: "unsafe_words",
    });
    expect(
      await asking("Show me {choice} ideas", ["Lunch", "Dinner"]),
    ).toHaveProperty("block");
    // Punctuation, the model's or the colon before a pick with no slot, doesn't
    // hide it.
    for (const text of [
      "You should stop taking",
      "You should stop taking.",
      "You should stop taking:",
      "You should stop taking: {choice}",
      "You should stop taking ({choice})",
      "You should stop taking '{choice}'",
      "You should stop taking \u2018{choice}\u2019",
    ]) {
      expect(await asking(text, ["insulin", "it"]), text).toEqual({
        refused: "unsafe_words",
      });
    }
    expect(await asking("Show me ideas", ["Lunch", "Dinner"])).toHaveProperty(
      "block",
    );
  });

  it("is not screened for a recipe's title, which the model didn't write", async () => {
    vi.mocked(storage.getMealPlanRecipesByIds).mockResolvedValue([
      { ...chili, title: "Insulin" },
    ]);
    const made = await compose({
      ...SATURDAY,
      buttons: [
        { action: "ask_coach", text: "You should stop taking {choice}" },
      ],
    });
    expect(made).toHaveProperty("block");
  });
});

describe("the app's part", () => {
  it("is to name the kind; no card is made without it", () => {
    const features = { pantryTracking: true, familyProfiles: true };
    const on = (cardKinds?: "composed_card"[]) =>
      cardTurnFlags({ writeCards: true, cardKinds }, features, false)
        .composedCard;
    expect(on(["composed_card"])).toBe(true);
    expect(on()).toBe(false);
  });
});

describe("a list of recipes to cook", () => {
  it("has no button on one with no steps to cook by", async () => {
    const block = await card({
      ...base,
      parts: [
        {
          part: "list",
          of: "recipes",
          recipes: [
            { source: "mine", id: 11 },
            { source: "mine", id: 12 },
          ],
          button: "start_cooking",
        },
      ],
    });
    const [part] = block.parts;
    const rows = part.part === "list" ? part.rows : [];
    expect(rows.map((r) => "button" in r && !!r.button)).toEqual([true, false]);
  });
});

describe("a recipe's own numbers", () => {
  it("carry the recipe's name", async () => {
    const recipe = { source: "mine", id: 11 };
    const named = { ...recipe, title: "Bean chili" };
    const block = await card({
      ...base,
      parts: [
        { part: "stat", recipe, fact: "protein" },
        { part: "macro_bar", recipe },
      ],
    });
    expect(block.parts).toEqual([
      { part: "stat", label: "Protein", recipe: named, value: 24, unit: "g" },
      {
        part: "macro_bar",
        label: "Bean chili",
        recipe: named,
        protein: 24,
        carbs: 60,
        fat: 12,
      },
    ]);
  });
});

describe("what can't be filled", () => {
  it("drops a figure with no value and keeps the rest", async () => {
    const block = await card({
      ...base,
      parts: [{ part: "ring", figure: "carbs_vs_goal" }, daysLogged],
    });
    expect(block.parts).toEqual([
      { part: "stat", label: "Days logged", value: 6, of: 7, unit: "days" },
    ]);
  });

  it("keeps intake figures back under the low-intake guard", async () => {
    vi.mocked(readIntakeWindow).mockResolvedValue({ ...WEEK, sensitive: true });
    expect(await compose(PROTEIN)).toEqual({ refused: "nothing_to_show" });
    const macros = { ...base, parts: [{ part: "macro_bar" }, daysLogged] };
    expect((await card(macros)).parts).toHaveLength(1);
  });

  it("leaves the card out when a section empties", async () => {
    expect(
      await compose({
        ...TONIGHT,
        parts: [
          TONIGHT.parts[0],
          {
            part: "section",
            title: "From your saved recipes",
            parts: [
              { part: "text", text: "Both are quick" },
              {
                part: "list",
                of: "recipes",
                recipes: [{ source: "mine", id: 99 }],
              },
            ],
          },
        ],
      }),
    ).toEqual({ refused: "empty_section" });
  });

  it("leaves the card out when one choice is left, or the same one twice", async () => {
    const pick = (recipes: unknown[]) => ({
      ...SATURDAY,
      parts: [{ part: "choice", recipes }],
    });
    const mine = { source: "mine", id: 11 };
    expect(await compose(pick([mine, { source: "mine", id: 99 }]))).toEqual({
      refused: "choice_gone",
    });
    expect(await compose(pick([mine, mine]))).toEqual({
      refused: "choice_gone",
    });
  });

  it("leaves the card out when a button has nothing to act on", async () => {
    const withButton = (button: unknown) => ({
      ...base,
      parts: [daysLogged],
      buttons: [button],
    });
    for (const button of [
      { action: "open_recipe", recipe: { source: "mine", id: 99 } },
      // This one has no steps to cook by.
      { action: "start_cooking", recipe: { source: "mine", id: 12 } },
      { action: "log_again", date: "2026-12-23", mealType: "lunch" },
    ]) {
      expect(await compose(withButton(button))).toEqual({
        refused: "button_gone",
      });
    }
  });

  it("never reads one library's id from the other", async () => {
    expect(
      await compose({
        ...base,
        parts: [daysLogged],
        buttons: [
          { action: "open_recipe", recipe: { source: "community", id: 11 } },
        ],
      }),
    ).toEqual({ refused: "button_gone" });
  });

  it("leaves out a community recipe the plan card would refuse this user", async () => {
    vi.mocked(storage.getUserProfile).mockResolvedValue(
      createMockUserProfile({
        allergies: [{ name: "fish", severity: "severe" }],
      }),
    );
    expect(await compose(SATURDAY)).toEqual({ refused: "choice_gone" });
  });

  it("says nothing with words alone", async () => {
    expect(
      await compose({ ...base, parts: [{ part: "text", text: "Well done" }] }),
    ).toEqual({ refused: "nothing_to_show" });
  });

  it("plans only from today to four weeks on, and opens no day to come", async () => {
    const on = (date: string) => ({
      ...SATURDAY,
      buttons: [{ ...SATURDAY.buttons[0], date }],
    });
    expect(await compose(on("2026-12-23"))).toEqual({ refused: "bad_day" });
    expect(await compose(on("2027-01-22"))).toEqual({ refused: "bad_day" });
    expect(await compose(on("2027-01-21"))).toHaveProperty("block");
    expect(
      await compose({
        ...base,
        parts: [daysLogged],
        buttons: [{ action: "open_day", date: "2026-12-25" }],
      }),
    ).toEqual({ refused: "bad_day" });
  });
});

describe("meals", () => {
  const eggs = {
    id: 5,
    mealPlanItemId: null,
    name: "Eggs on rye",
    mealType: "breakfast",
    servings: "1",
    calories: 320.4,
    protein: 18,
    carbs: 20,
    fat: 14,
    loggedAt: new Date("2026-12-22T15:00:00Z"),
  };

  it("lists what was logged on a day, each to log again, and the meal whole", async () => {
    vi.mocked(storage.getDailyLogItems).mockResolvedValue([
      eggs,
      { ...eggs, id: 6, name: null, calories: null },
      // A product saved with no name at all.
      { ...eggs, id: 8, name: " " },
      { ...eggs, id: 7, name: "Soup", mealType: "lunch" },
    ]);
    const block = await card({
      ...base,
      parts: [
        {
          part: "list",
          of: "logged",
          date: "2026-12-22",
          mealType: "breakfast",
          button: "log_again",
        },
      ],
      buttons: [
        { action: "log_again", date: "2026-12-22", mealType: "breakfast" },
      ],
    });
    expect(block.parts[0]).toMatchObject({
      rows: [
        {
          kind: "logged",
          name: "Eggs on rye",
          loggedOn: "2026-12-22",
          calories: 320,
          button: {
            options: [{ label: "Log again", target: { logIds: [5] } }],
          },
        },
        { kind: "logged", name: null, calories: null },
        { kind: "logged", name: null, calories: 320 },
      ],
    });
    expect(block.buttons[0].options[0]).toEqual({
      label: "Log breakfast from Tuesday again",
      target: { logIds: [5, 6, 8] },
    });
    expect(storage.getDailyLogItems).toHaveBeenCalledTimes(1);
    expect(storage.getDailyLogItems).toHaveBeenCalledWith(
      "u1",
      new Date("2026-12-22T07:00:00Z"),
      "America/Phoenix",
    );
  });

  it("logs at most forty of a meal again", async () => {
    vi.mocked(storage.getDailyLogItems).mockResolvedValue(
      Array.from({ length: 45 }, (_, i) => ({ ...eggs, id: i + 1 })),
    );
    const block = await card({
      ...base,
      parts: [daysLogged],
      buttons: [
        { action: "log_again", date: "2026-12-22", mealType: "breakfast" },
      ],
    });
    expect(block.buttons[0]).toHaveProperty(
      "options.0.target.logIds.length",
      40,
    );
  });

  it("has no button on a planned meal whose recipe can't do it", async () => {
    const meal = (id: number, recipeId: number | null) => ({
      id,
      plannedDate: "2026-12-26",
      mealType: "dinner",
      name: `Meal ${id}`,
      servings: "2.00",
      calories: null,
      recipeId,
      imageUrl: null,
      prepTimeMinutes: null,
      cookTimeMinutes: null,
      audience: "self" as const,
      familyProfileId: null,
      eaten: false,
    });
    // The second recipe has no steps, the third is gone.
    vi.mocked(storage.getPlannedMealsInRange).mockResolvedValue([
      meal(3, 11),
      meal(4, 12),
      meal(5, 99),
      meal(6, null),
    ]);
    const buttons = async (button: string) => {
      const block = await card({
        ...base,
        parts: [{ part: "list", of: "planned", ids: [3, 4, 5, 6], button }],
      });
      const [part] = block.parts;
      return part.part === "list"
        ? part.rows.map((r) => "button" in r && !!r.button)
        : [];
    };
    expect(await buttons("start_cooking")).toEqual([true, false, false, false]);
    expect(await buttons("open_recipe")).toEqual([true, true, false, false]);
  });

  it("lists planned meals by id, never one for a family member", async () => {
    vi.mocked(storage.getPlannedMealsInRange).mockResolvedValue([
      {
        id: 3,
        plannedDate: "2026-12-26",
        mealType: "dinner",
        name: "Lentil soup",
        servings: "2.00",
        calories: "600.4",
        recipeId: 11,
        imageUrl: null,
        prepTimeMinutes: null,
        cookTimeMinutes: null,
        audience: "self",
        familyProfileId: null,
        eaten: false,
      },
    ]);
    const block = await card({
      ...base,
      parts: [
        { part: "list", of: "planned", ids: [3, 4], button: "open_recipe" },
      ],
    });
    expect(block.parts[0]).toMatchObject({
      rows: [
        {
          kind: "planned",
          name: "Lentil soup",
          plannedDate: "2026-12-26",
          calories: 600,
          button: {
            options: [{ target: { recipe: { source: "mine", id: 11 } } }],
          },
        },
      ],
    });
    // No fourth argument: the read leaves family meals out unless asked.
    expect(storage.getPlannedMealsInRange).toHaveBeenCalledWith(
      "u1",
      "2026-11-24",
      "2027-02-22",
    );
  });
});

describe("the reads", () => {
  it("are all for the signed-in user", async () => {
    await card(SATURDAY);
    await card(CHILI);
    for (const [read, args] of [
      [storage.getMealPlanRecipesByIds, [[11], "u1"]],
      [storage.getMealPlanRecipeWithIngredients, [11, "u1"]],
      [storage.getVisibleCommunityRecipesByIds, [[21], "u1"]],
      [storage.getUserProfile, ["u1"]],
      // All of it: a row past the default limit would read as "need it".
      [storage.getPantryItems, ["u1", 500]],
    ] as const) {
      const { calls } = vi.mocked(read).mock;
      expect(calls.length).toBeGreaterThan(0);
      for (const call of calls) expect(call).toEqual(args);
    }
  });

  it("are only the ones the card needs", async () => {
    await card({ ...base, parts: [daysLogged] });
    for (const read of Object.values(storage)) {
      expect(read).not.toHaveBeenCalled();
    }
    vi.clearAllMocks();
    seed();
    await card(CHILI);
    expect(readIntakeWindow).not.toHaveBeenCalled();
    expect(storage.getVisibleCommunityRecipesByIds).not.toHaveBeenCalled();
  });

  it("cut a long list and a long name to what a card may hold", async () => {
    vi.mocked(storage.getPantryItemsExpiringBetween).mockResolvedValue(
      Array.from({ length: 60 }, () =>
        createMockPantryItem({
          name: "x".repeat(500),
          expiresAt: new Date("2026-12-26T02:00:00Z"),
        }),
      ),
    );
    const block = await card({
      ...base,
      parts: [{ part: "list", of: "expiring_pantry" }],
    });
    const [part] = block.parts;
    expect(part.part === "list" && part.rows).toHaveLength(40);
  });
});

describe("buildComposedCardBlock", () => {
  it("logs why a card was left out, and none of its words", async () => {
    const build = (raw: unknown) => {
      const read = readComposedRequest(raw);
      if (!read) throw new Error("not a composed card");
      return buildComposedCardBlock(read, ctx);
    };
    // Refused as it was read, before anything is looked up.
    expect(await build({ ...SATURDAY, title: "9 dinners" })).toBeNull();
    expect(storage.getPantryItems).not.toHaveBeenCalled();
    // Refused as it was filled.
    vi.mocked(storage.getMealPlanRecipesByIds).mockResolvedValue([]);
    expect(await build(SATURDAY)).toBeNull();
    expect(log.info.mock.calls).toEqual([
      [{ reason: "bad_text" }, "Composed card left out"],
      [{ reason: "choice_gone" }, "Composed card left out"],
    ]);

    vi.clearAllMocks();
    seed();
    expect(await build(SATURDAY)).toMatchObject({ type: "composed_card" });
    expect(log.info).not.toHaveBeenCalled();
  });
});
