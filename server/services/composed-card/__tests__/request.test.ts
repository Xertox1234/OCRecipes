import { describe, it, expect } from "vitest";
import { composedCardBlockSchema } from "@shared/schemas/composed-card";
import { readComposedRequest } from "../request";
import { APPROVED, CHILI, PROTEIN, SATURDAY } from "./approved-cards";

const refused = (raw: unknown) => {
  const read = readComposedRequest(raw);
  return read && "refused" in read ? read.refused : null;
};
const card = (over: Record<string, unknown>) => ({
  type: "composed_card",
  title: "A card",
  parts: [{ part: "stat", figure: "days_logged" }],
  ...over,
});
const stat = { part: "stat", figure: "days_logged" };

const PICTURES = {
  part: "choice",
  recipes: [
    { source: "mine", id: 1 },
    { source: "mine", id: 2 },
  ],
};
const CHIPS = {
  part: "choice_chips",
  question: "Which one?",
  options: ["Eggs", "Tofu", "Fish"],
};

describe("readComposedRequest", () => {
  it.each(Object.entries(APPROVED))("reads the approved %s card", (_n, raw) => {
    const read = readComposedRequest(raw);
    expect(read).toHaveProperty("request");
    // What the model wrote is never itself a card the app would draw.
    expect(composedCardBlockSchema.safeParse(raw).success).toBe(false);
  });

  it("ignores any other block", () => {
    for (const raw of [null, 3, [], { type: "layout" }, "composed_card"]) {
      expect(readComposedRequest(raw)).toBeUndefined();
    }
  });

  it("drops a number the model added to a part", () => {
    const read = readComposedRequest(
      card({ parts: [{ ...stat, value: 999, goal: 5 }] }),
    );
    expect(read).toMatchObject({ request: { parts: [stat] } });
    expect(JSON.stringify(read)).not.toMatch(/999|goal/);
  });

  it("drops a people count that is out of range, and keeps the card", () => {
    for (const people of [0, 25, 2.5, "six"]) {
      const read = readComposedRequest({
        ...CHILI,
        parts: [{ part: "stepper", people }, CHILI.parts[1]],
      });
      expect(read).toHaveProperty("request.parts.0", { part: "stepper" });
    }
  });

  it("reads the name of a days figure written as words as that figure", () => {
    for (const figure of ["missed_days", "best_day"]) {
      expect(
        readComposedRequest(card({ parts: [{ part: "text", text: figure }] })),
      ).toHaveProperty("request.parts", [{ part: "text", figure }]);
    }
  });

  it("refuses a part that names two different days figures", () => {
    const parts = [
      { part: "text", text: "missed_days", figure: "best_day" },
      stat,
    ];
    expect(refused(card({ parts }))).toBe("bad_text");
  });

  it("refuses any other name from the code written as words", () => {
    const parts = [stat, { part: "text", text: "Your protein_avg" }];
    expect(refused(card({ parts }))).toBe("bad_text");
    expect(refused(card({ title: "days_logged" }))).toBe("bad_text");
  });

  it("reads four levels and refuses a fifth", () => {
    const four = card({
      parts: [
        { part: "section", parts: [{ part: "row", parts: [stat, stat] }] },
      ],
    });
    expect(refused(four)).toBeNull();
    const five = card({
      parts: [
        {
          part: "section",
          parts: [
            { part: "row", parts: [{ part: "stack", parts: [stat] }, stat] },
          ],
        },
      ],
    });
    expect(refused(five)).toBe("too_deep");
  });

  it("does not recurse through a tree built to be endless", () => {
    let node: unknown = stat;
    for (let i = 0; i < 20_000; i++) node = { part: "stack", parts: [node] };
    expect(refused(card({ parts: [node] }))).toBe("too_deep");
  });

  it("reads 24 parts and refuses 25, list entries and buttons counted", () => {
    const parts = (n: number) => Array.from({ length: n }, () => stat);
    expect(refused(card({ parts: parts(24) }))).toBeNull();
    expect(refused(card({ parts: parts(25) }))).toBe("too_many_parts");
    const listed = (n: number) =>
      card({
        parts: [
          {
            part: "list",
            of: "recipes",
            recipes: Array.from({ length: 8 }, (_, i) => ({
              source: "mine",
              id: i + 1,
            })),
          },
          ...parts(n),
        ],
        buttons: [{ action: "open_view", view: "week" }],
      });
    expect(refused(listed(14))).toBeNull();
    expect(refused(listed(15))).toBe("too_many_parts");
  });

  it.each([
    ["planned meals", { part: "list", of: "planned", ids: [1, 2, 3] }, 3],
    ["picture choices", PICTURES, PICTURES.recipes.length],
    ["chips", CHIPS, CHIPS.options.length],
  ])("counts %s among the 24 parts", (_what, part, entries) => {
    // The part itself, what it lists and one button.
    const filled = (extra: number) =>
      card({
        parts: [
          part,
          ...Array.from({ length: 24 - 2 - entries + extra }, () => stat),
        ],
        buttons: [{ action: "ask_coach", text: "Tell me more" }],
      });
    expect(refused(filled(0))).toBeNull();
    expect(refused(filled(1))).toBe("too_many_parts");
  });

  it("refuses a part, figure or action that isn't on the list", () => {
    expect(refused(card({ parts: [{ part: "slider" }] }))).toBe("unknown_part");
    expect(refused(card({ parts: [{ part: "stat", figure: "bmi" }] }))).toBe(
      "malformed",
    );
    expect(refused(card({ buttons: [{ action: "delete_account" }] }))).toBe(
      "unknown_action",
    );
    expect(refused(card({ parts: [{ part: "list", of: "all_users" }] }))).toBe(
      "malformed",
    );
  });

  it("refuses more than one main and one second button", () => {
    const b = { action: "open_view", view: "week" };
    expect(refused(card({ buttons: [b, b] }))).toBeNull();
    expect(refused(card({ buttons: [b, b, b] }))).toBe("too_many_buttons");
  });

  it("refuses more than three picture choices, or a lone one", () => {
    const choice = (n: number) => ({
      ...SATURDAY,
      parts: [
        {
          part: "choice",
          recipes: Array.from({ length: n }, (_, i) => ({
            source: "mine",
            id: i + 1,
          })),
        },
      ],
    });
    expect(refused(choice(3))).toBeNull();
    expect(refused(choice(4))).toBe("malformed");
    expect(refused(choice(1))).toBe("malformed");
  });

  it.each([
    ["a digit", "Save 500 calories"],
    ["another script's digit", "Save ٥٠٠ calories"],
    ["a control character", "Your\u0000card"],
    ["a character that turns the text around", "Your \u202Ecard"],
    ["a space nobody sees", "\u200B"],
    ["only a joiner", "\u200D"],
    ["only an emoji's style mark", "\uFE0F"],
    ["only a blank letter", "\u3164"],
    ["only a blank braille cell", "\u2800"],
    ["a blank letter inside a word", "Five hun\u3164dred calories"],
    ["a mark nobody sees inside a word", "Five hun\u034Fdred calories"],
    ["a slot only a button's words can fill", "Plan {choice}"],
    ["nothing", "   "],
  ])("refuses %s in the Coach's own words", (_what, title) => {
    expect(refused(card({ title }))).toBe("bad_text");
    if (title.trim()) {
      expect(
        refused(card({ parts: [stat, { part: "text", text: title }] })),
      ).toBe("bad_text");
      expect(refused(card({ parts: [{ ...stat, label: title }] }))).toBe(
        "bad_text",
      );
      expect(
        refused(card({ buttons: [{ action: "ask_coach", text: title }] })),
      ).toBe(title.includes("{choice}") ? "no_choice" : "bad_text");
    }
  });

  it("refuses an amount written out, by its own reason", () => {
    for (const title of [
      "About five hundred calories",
      "Half the calories",
      "Fourteen grams",
      "Five hundred fewer calories",
      "Hundreds of calories",
      // Joined by a character nobody sees.
      "Five hun\u200Ddred calories",
      "Five hun\uFE0Fdred calories",
      // A dash that isn't a hyphen.
      "Five\u2011hundred\u2011calorie dinner",
      "Zero calories",
      "Half the sugar",
      "Five hundred kilocalories",
      "Eighty grammes of it",
      "Eat fifty g of protein",
      "Thirty-five g protein",
      "Ten milligrams of sodium",
      "Twenty mg",
      "Five hundred kJ",
      "Lose five lbs",
      "Six oz",
      "Five kg",
    ]) {
      expect(refused(card({ title }))).toBe("amount_in_words");
    }
  });

  it("keeps ordinary words that happen to count something", () => {
    expect(refused(card({ title: "One easy fix for protein" }))).toBeNull();
    expect(refused(card({ title: "Which one is quicker?" }))).toBeNull();
    // An emoji made of joined ones.
    expect(refused(card({ title: "Dinner 👩‍🍳" }))).toBeNull();
    // An emoji with its style mark.
    expect(refused(card({ title: "Dinner \u2764\uFE0F" }))).toBeNull();
  });

  it("refuses a text far too long without searching it for amounts", () => {
    expect(refused(card({ title: "one ".repeat(30_000) }))).toBe("bad_text");
  });

  it("refuses a choice nothing on the card uses", () => {
    expect(refused({ ...SATURDAY, buttons: undefined })).toBe("unused_choice");
    expect(
      refused({ ...PROTEIN, buttons: [{ action: "open_view", view: "week" }] }),
    ).toBe("unused_choice");
  });

  it("refuses a button about a choice the card doesn't have", () => {
    expect(
      refused(card({ buttons: [{ action: "open_recipe", recipe: "choice" }] })),
    ).toBe("no_choice");
    expect(
      refused(
        card({ buttons: [{ action: "ask_coach", text: "Try {choice}" }] }),
      ),
    ).toBe("no_choice");
    // Chips are words, not recipes.
    expect(
      refused({
        ...PROTEIN,
        buttons: [{ action: "open_recipe", recipe: "choice" }],
      }),
    ).toBe("no_choice");
  });

  it("refuses two choices or two steppers on one card", () => {
    expect(
      refused({ ...SATURDAY, parts: [...SATURDAY.parts, ...PROTEIN.parts] }),
    ).toBe("two_controls");
    expect(
      refused({
        ...CHILI,
        parts: [CHILI.parts[0], CHILI.parts[0], CHILI.parts[1]],
      }),
    ).toBe("two_controls");
    // Two lists of amounts for one counter.
    const needs = {
      part: "list",
      of: "needs",
      recipe: { source: "mine", id: 1 },
    };
    expect(refused(card({ parts: [needs] }))).toBeNull();
    expect(refused(card({ parts: [needs, needs] }))).toBe("two_controls");
  });

  it("puts parts only where the card can lay them out", () => {
    const row = (parts: unknown[]) => card({ parts: [{ part: "row", parts }] });
    const chart = { part: "chart", figure: "protein_by_day" };
    expect(refused(row([stat, stat, stat]))).toBeNull();
    expect(refused(row([stat, stat, stat, stat]))).toBe("malformed");
    // A chart needs the card's width, in a row or in a stack within one.
    expect(refused(row([stat, chart]))).toBe("malformed");
    expect(refused(row([stat, { part: "stack", parts: [chart] }]))).toBe(
      "malformed",
    );
    const inSection = (part: string) =>
      card({
        parts: [{ part: "section", parts: [{ part, parts: [stat] }] }],
      });
    expect(refused(inSection("stack"))).toBeNull();
    expect(refused(inSection("section"))).toBe("malformed");
  });

  it("refuses a part that names two things to show, or none", () => {
    const recipe = { source: "mine", id: 11 };
    const one = (part: unknown) => refused(card({ parts: [part] }));
    expect(one({ part: "text" })).toBe("malformed");
    expect(one({ part: "text", text: "Hi", figure: "best_day" })).toBe(
      "malformed",
    );
    expect(one({ part: "stat", recipe, fact: "protein" })).toBeNull();
    expect(one({ part: "stat", recipe })).toBe("malformed");
    expect(one({ ...stat, recipe, fact: "protein" })).toBe("malformed");
    // The user's own figure under a recipe's name.
    expect(one({ ...stat, recipe })).toBe("malformed");
    expect(one({ ...stat, fact: "protein" })).toBe("malformed");
  });

  it("reads a null as a field left out", () => {
    const read = readComposedRequest(
      card({
        window: null,
        parts: [{ ...stat, label: null, recipe: null, fact: null }],
        buttons: null,
      }),
    );
    expect(read).toEqual({
      request: { title: "A card", window: "7d", parts: [stat], buttons: [] },
    });
    // A field it can't do without is still missing.
    expect(refused(card({ title: null }))).toBe("malformed");
  });

  it("refuses a slot in a button's words that nothing fills", () => {
    const ask = (text: string) =>
      refused({ ...PROTEIN, buttons: [{ action: "ask_coach", text }] });
    expect(ask("More on {choice}")).toBeNull();
    expect(ask("More on {meal}")).toBe("bad_text");
  });

  it("refuses a stepper with no amounts to change", () => {
    expect(refused(card({ parts: [stat, { part: "stepper" }] }))).toBe(
      "unused_stepper",
    );
  });

  it("refuses an id that can't be a row, and a day that isn't one", () => {
    const open = (id: unknown) =>
      card({
        buttons: [{ action: "open_recipe", recipe: { source: "mine", id } }],
      });
    expect(refused(open(2147483647))).toBeNull();
    expect(refused(open(2147483648))).toBe("malformed");
    expect(refused(open("9"))).toBe("malformed");
    expect(
      refused(card({ buttons: [{ action: "open_day", date: "2026-02-30" }] })),
    ).toBe("malformed");
  });
});
