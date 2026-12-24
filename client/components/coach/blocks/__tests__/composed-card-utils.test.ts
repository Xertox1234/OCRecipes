import { COMPOSED_CARD_SAMPLES } from "@shared/constants/composed-card-samples";
import type {
  ComposedButton,
  ComposedCardBlock,
  ComposedListRow,
} from "@shared/schemas/composed-card";
import {
  asOf,
  buttonNow,
  chartPoints,
  choiceFacts,
  dayName,
  listRowWords,
  namedOnCard,
  needRowWords,
  peopleMoved,
  type NeedsPart,
} from "../composed-card-utils";

// A Thursday.
const TODAY = "2026-12-24";

describe("days", () => {
  it.each([
    ["2026-12-24", "Today"],
    ["2026-12-25", "Tomorrow"],
    ["2026-12-23", "Yesterday"],
    ["2026-12-26", "Saturday"],
    ["2026-12-18", "Friday"],
    ["2026-12-31", "Dec 31"],
    ["2026-12-17", "Dec 17"],
  ])("%s is %s", (date, words) => {
    expect(dayName(date, TODAY)).toBe(words);
  });

  it("says how old a card is, from the next day on", () => {
    expect(asOf(TODAY, TODAY)).toBeNull();
    expect(asOf("2026-12-22", TODAY)).toBe("As of Tuesday");
    expect(asOf("2026-12-23", TODAY)).toBe("As of Wednesday");
    expect(asOf("2026-12-10", TODAY)).toBe("As of Dec 10");
  });
});

describe("chartPoints", () => {
  const chart = (points: (number | null)[]) =>
    chartPoints({
      part: "chart",
      label: "Protein",
      unit: "g",
      startDate: "2026-12-30",
      points,
      goal: null,
    });

  it("names a week by weekday, across a new year, and keeps an empty day", () => {
    expect(chart([88, null, 0])).toEqual([
      { label: "Wed", spoken: "Wednesday", value: 88 },
      { label: "Thu", spoken: "Thursday", value: null },
      { label: "Fri", spoken: "Friday", value: 0 },
    ]);
  });

  it("names a longer stretch by date", () => {
    const points = chart(Array.from({ length: 14 }, () => 1));
    expect(points[2]).toEqual({
      label: "Jan 1",
      spoken: "January 1",
      value: 1,
    });
  });
});

describe("listRowWords", () => {
  const recipe = {
    source: "mine" as const,
    id: 1,
    title: "Bean chili",
    calories: 480,
    protein: 24,
    minutes: 50,
    imageUrl: null,
  };
  it.each<[string, ComposedListRow, object]>([
    [
      "a recipe",
      { kind: "recipe", recipe },
      {
        title: "Bean chili",
        detail: "50 min · 480 cal a serving",
        spoken: "Bean chili, 50 minutes, 480 calories a serving",
      },
    ],
    [
      "a recipe that states nothing",
      { kind: "recipe", recipe: { ...recipe, calories: null, minutes: null } },
      { title: "Bean chili" },
    ],
    [
      "food to use up",
      { kind: "pantry", name: "spinach", expiresOn: "2026-12-25" },
      {
        title: "Spinach",
        value: "Tomorrow",
        spoken: "spinach, use by Tomorrow",
      },
    ],
    [
      "food whose day has passed",
      { kind: "pantry", name: "Milk", expiresOn: "2026-12-20" },
      { title: "Milk", value: "Dec 20", spoken: "Milk, use by Dec 20" },
    ],
    [
      "a planned meal",
      {
        kind: "planned",
        name: "Tacos",
        plannedDate: "2026-12-26",
        mealType: "dinner",
        calories: null,
      },
      {
        title: "Tacos",
        detail: "Saturday, dinner",
        spoken: "Tacos, Saturday, dinner",
      },
    ],
    [
      "a logged meal with no name or meal",
      {
        kind: "logged",
        name: null,
        loggedOn: "2026-12-23",
        mealType: null,
        calories: 0,
        protein: 12,
      },
      {
        title: "Logged item",
        detail: "Yesterday · 0 cal · 12 g protein",
        spoken: "Logged item, Yesterday, 0 calories, 12 grams of protein",
      },
    ],
  ])("%s", (_name, row, words) => {
    expect(listRowWords(row, TODAY)).toEqual(words);
  });
});

const needs: NeedsPart = {
  part: "needs",
  recipe: { source: "mine", id: 11, title: "Bean chili" },
  servings: 4,
  people: 6,
  rows: [
    { name: "beans", quantity: 2, unit: "can", state: "have" },
    { name: "rice", quantity: 200, unit: "g", state: "check" },
    { name: "onions", quantity: 2, unit: null, state: "need" },
    { name: "salt", quantity: null, unit: null, state: "check" },
  ],
};
const titles = (part: NeedsPart, people: number | null) =>
  part.rows.map((r) => needRowWords(r, part, people).title);

describe("needRowWords", () => {
  it("scales each amount to the people", () => {
    expect(titles(needs, 6)).toEqual([
      "3 cans beans",
      "300 g rice",
      "3 onions",
      "salt",
    ]);
    expect(titles(needs, 2)).toEqual([
      "1 can beans",
      "100 g rice",
      "1 onions",
      "salt",
    ]);
    expect(titles(needs, 1)[0]).toBe("1/2 can beans");
  });

  it("picks one or many from the amount it shows", () => {
    const cups = (quantity: number, servings: number) => ({
      ...needs,
      rows: [{ name: "rice", quantity, unit: "cup", state: "need" as const }],
      servings,
    });
    expect(titles(cups(0.67, 4), 6)).toEqual(["1 cup rice"]);
    expect(titles(cups(0.67, 4), 12)).toEqual(["2 cups rice"]);
  });

  it("never scales an amount down to nothing", () => {
    const cayenne = {
      ...needs,
      rows: [
        {
          name: "cayenne",
          quantity: 0.25,
          unit: "tsp",
          state: "have" as const,
        },
        { name: "saffron", quantity: 0, unit: "g", state: "have" as const },
      ],
      servings: 6,
    };
    expect(titles(cayenne, 1)).toEqual([
      "under 1/8 tsp cayenne",
      "0 g saffron",
    ]);
  });

  it("shows the recipe's own amounts when it doesn't say how many it feeds", () => {
    const unknown = { ...needs, servings: null, people: null };
    expect(titles(unknown, null)[0]).toBe("2 cans beans");
  });

  it("says have or need only for the people the server worked it out for", () => {
    const words = (people: number) =>
      needs.rows.map((r) => needRowWords(r, needs, people).value);
    expect(words(6)).toEqual(["Have it", "Check", "Need it", "Check"]);
    expect(words(5)).toEqual([undefined, undefined, undefined, undefined]);
    expect(needRowWords(needs.rows[1], needs, 6).spoken).toBe(
      "300 g rice, check if you have enough",
    );
  });
});

describe("choiceFacts", () => {
  const option = {
    source: "mine" as const,
    id: 1,
    title: "Chili",
    calories: 1480,
    protein: null,
    minutes: 50,
    imageUrl: null,
    toBuy: 1,
    toCheck: 2,
  };
  const facts = (over: Partial<typeof option> = {}) =>
    choiceFacts({ ...option, ...over }, [
      "calories",
      "protein",
      "minutes",
      "to_buy",
    ]);

  it("lines them up, with a dash for one not known", () => {
    expect(facts()).toEqual([
      { label: "Calories", value: "1,480", spoken: "1,480 calories" },
      { label: "Protein", value: "–", spoken: "Protein not known" },
      { label: "Time", value: "50 min", spoken: "50 minutes" },
      {
        label: "To buy",
        value: "1–3 items",
        spoken: "1 item to buy, 2 items to check",
      },
    ]);
  });

  it.each([
    [0, 0, "Nothing", "nothing to buy"],
    [1, 0, "1 item", "1 item to buy"],
    [0, 1, "0–1 item", "nothing to buy, 1 item to check"],
  ])("buy %d, check %d", (toBuy, toCheck, value, spoken) => {
    expect(facts({ toBuy, toCheck })[3]).toEqual({
      label: "To buy",
      value,
      spoken,
    });
  });
});

describe("peopleMoved", () => {
  const card = { ...COMPOSED_CARD_SAMPLES.CHILI };
  const mine = { source: "mine" as const, id: 11 };
  it("is true only for the recipe the counter is for, once it has moved", () => {
    expect(peopleMoved(card, 8, mine)).toBe(true);
    expect(peopleMoved(card, 6, mine)).toBe(false);
    // With no counter nothing can have moved it.
    expect(peopleMoved(card, null, mine)).toBe(false);
    expect(peopleMoved(card, 8, { ...mine, source: "community" })).toBe(false);
  });
});

describe("namedOnCard", () => {
  const { CHILI, TONIGHT } = COMPOSED_CARD_SAMPLES;
  const chili = CHILI.parts[1];
  const bar = (id: number, title: string) => ({
    part: "macro_bar" as const,
    label: title,
    recipe: { source: "mine" as const, id, title },
    protein: 1,
    carbs: 1,
    fat: 1,
  });
  it("is true when the card is about one recipe and shows its name", () => {
    expect(namedOnCard({ ...CHILI, parts: [chili] })).toBe(true);
    expect(namedOnCard({ ...CHILI, parts: [bar(1, "Pasta")] })).toBe(true);
  });
  it("is false with two recipes, or when nothing shows the name", () => {
    expect(namedOnCard(TONIGHT)).toBe(false);
    expect(
      namedOnCard({ ...CHILI, parts: [bar(1, "Pasta"), bar(2, "Soup")] }),
    ).toBe(false);
    const stat = {
      part: "stat" as const,
      label: "Protein",
      recipe: { source: "mine" as const, id: 1, title: "Pasta" },
      value: 1,
      unit: "g" as const,
    };
    expect(namedOnCard({ ...CHILI, title: "Quick", parts: [stat] })).toBe(
      false,
    );
    expect(namedOnCard({ ...CHILI, title: "Pasta", parts: [stat] })).toBe(true);
  });
});

describe("buttonNow", () => {
  const card = (date = TODAY): ComposedCardBlock => ({
    type: "composed_card",
    title: "Bean chili",
    date,
    parts: [{ part: "stepper", value: 6 }, needs],
    buttons: [],
  });
  const ref = { source: "mine" as const, id: 11 };
  const plan = (words: string, date: string): ComposedButton => ({
    id: "main",
    action: "plan_recipe",
    options: [
      {
        label: `Plan Chili for dinner ${words}`,
        target: { recipe: ref, date, mealType: "dinner" },
      },
    ],
  });
  const now = (over: object = {}) => ({
    card: card(),
    today: TODAY,
    choice: 0,
    people: 6,
    ...over,
  });
  const groceries = (off?: true): ComposedButton => ({
    id: "main",
    action: "add_to_groceries",
    options: [
      {
        label: off ? "Nothing to buy" : "Add 2 items to groceries",
        ...(off && { off }),
        target: { recipe: ref },
      },
    ],
  });

  it("speaks for the choice picked, and one that has a single set of words ignores it", () => {
    const button: ComposedButton = {
      id: "main",
      action: "ask_coach",
      options: ["breakfast", "lunch"].map((m) => ({
        label: `Show ${m} ideas`,
        target: { message: `Show ${m} ideas` },
      })),
    };
    expect(buttonNow(button, now({ choice: 1 })).label).toBe(
      "Show lunch ideas",
    );
    expect(buttonNow(groceries(), now({ choice: 1 })).label).toBe(
      "Add 2 items to groceries",
    );
  });

  it("drops the count, and works again, once the people change", () => {
    expect(buttonNow(groceries(true), now())).toEqual({
      label: "Nothing to buy",
      off: true,
    });
    expect(buttonNow(groceries(true), now({ people: 8 }))).toEqual({
      label: "Add to groceries",
      off: false,
    });
  });

  it("keeps the count of a recipe the counter isn't for", () => {
    const other = groceries();
    if (other.action !== "add_to_groceries") throw new Error("wrong button");
    other.options[0].target.recipe = { source: "community", id: 11 };
    expect(buttonNow(other, now({ people: 8 })).label).toBe(
      "Add 2 items to groceries",
    );
  });

  it("names a planned day from today, and stops once it is over", () => {
    const old = { card: card("2026-12-23") };
    expect(buttonNow(plan("tomorrow", TODAY), now(old))).toEqual({
      label: "Plan Chili for dinner today",
      off: false,
    });
    expect(buttonNow(plan("today", "2026-12-23"), now(old))).toEqual({
      label: "Plan Chili for dinner yesterday",
      off: true,
    });
    expect(buttonNow(plan("today", TODAY), now()).off).toBe(false);
  });

  it("names a day that has passed from today", () => {
    const old = { card: card("2026-12-22") };
    const go: ComposedButton = {
      id: "main",
      action: "open_day",
      options: [{ label: "Go to today", target: { date: "2026-12-22" } }],
    };
    expect(buttonNow(go, now(old)).label).toBe("Go to Tuesday");
    const again: ComposedButton = {
      id: "main",
      action: "log_again",
      options: [
        { label: "Log lunch from yesterday again", target: { logIds: [1] } },
      ],
    };
    expect(buttonNow(again, now(old)).label).toBe(
      "Log lunch from Monday again",
    );
  });

  it("never names the wrong week's day on a card from long ago", () => {
    const old = { card: card("2026-12-10") };
    expect(buttonNow(plan("on Saturday", "2026-12-12"), now(old)).label).toBe(
      "Plan Chili for dinner on Dec 12",
    );
    const go: ComposedButton = {
      id: "main",
      action: "open_day",
      options: [{ label: "Go to Tuesday", target: { date: "2026-12-08" } }],
    };
    expect(buttonNow(go, now(old)).label).toBe("Go to Dec 8");
    const again: ComposedButton = {
      id: "main",
      action: "log_again",
      options: [
        { label: "Log lunch from Tuesday again", target: { logIds: [1] } },
      ],
    };
    expect(buttonNow(again, now(old)).label).toBe("Log lunch from Dec 8 again");
    // Only six days before the card, and still a Tuesday of the past week.
    expect(
      buttonNow(
        plan("on Saturday", "2026-12-26"),
        now({ card: card("2026-12-23") }),
      ).label,
    ).toBe("Plan Chili for dinner on Saturday");
  });

  it("leaves a recipe's own words alone", () => {
    const button: ComposedButton = {
      id: "main",
      action: "open_recipe",
      options: [{ label: "Open Not today", target: { recipe: ref } }],
    };
    expect(buttonNow(button, now({ card: card("2026-12-20") })).label).toBe(
      "Open Not today",
    );
  });
});
