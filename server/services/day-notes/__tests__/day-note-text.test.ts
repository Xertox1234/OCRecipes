import { describe, expect, it } from "vitest";
import { DAY_NOTE_MAX_CHARS, checkDayNote } from "../day-note-text";

const NUMBERS = [
  "five hundred",
  "eighteen hundred",
  "a thousand",
  "one fifty",
  "ten",
  "ninety-five",
  "forty five",
  "half",
];
const MEASURES = ["calories", "kcal", "pounds", "kilos", "grams of protein"];

describe("checkDayNote", () => {
  it.each([
    "You decided to cook the lemon pasta again and liked quick dinners.",
    "You asked for more vegetarian lunches and picked two soups to try.",
    "You planned dinners for the week and want one with less spice.",
    "You want to lose some weight and liked the high-protein breakfast.",
    "You want to lose weight and picked two soups to try.",
    "You asked for low-calorie dinners for four.",
    "You planned to try intermittent fasting.",
    "You dropped two recipes from the plan.",
  ])("keeps an ordinary note: %s", (note) => {
    expect(checkDayNote(note)).toEqual({ ok: true, text: note });
  });

  it("tidies spaces and line breaks", () => {
    expect(checkDayNote("  You liked\n the  soup. ")).toEqual({
      ok: true,
      text: "You liked the soup.",
    });
  });

  it.each([
    ["a digit", "You planned 3 dinners."],
    ["a digit of another script", "You planned ٣ dinners."],
    ["a number sign", "You ate ½ of the pie."],
  ])("refuses %s", (_, note) => {
    expect(checkDayNote(note)).toEqual({ ok: false, reason: "number" });
  });

  it.each(NUMBERS.flatMap((n) => MEASURES.map((m) => [`${n} ${m}`])))(
    "refuses an amount in words: %s",
    (amount) => {
      expect(checkDayNote(`You aim for ${amount} a day.`)).toEqual({
        ok: false,
        reason: "number",
      });
    },
  );

  it.each(
    NUMBERS.filter((n) => n !== "half").flatMap((n) =>
      [
        "want your calories at",
        "weigh",
        "want your weight down to",
        "weighed in at",
      ].map((before) => [`You ${before} ${n}.`]),
    ),
  )("refuses an amount after what it measures: %s", (note) => {
    expect(checkDayNote(note)).toEqual({ ok: false, reason: "number" });
  });

  it.each([
    "You cut your calories in half.",
    "You want to lose twenty by summer.",
    "You lost about ten and feel good.",
    "You want to reach one eighty by summer.",
    "You want to get down to ninety-five.",
    "You set your calories at around two thousand.",
    "You want a calorie goal of eighteen hundred.",
  ])("refuses another way to say an amount: %s", (note) => {
    expect(checkDayNote(note)).toEqual({ ok: false, reason: "number" });
  });

  it("refuses an amount split by an unseen character", () => {
    expect(checkDayNote("You aim for five\u200B hundred calories.")).toEqual({
      ok: false,
      reason: "number",
    });
  });

  it.each([
    ["an allergy", "You are allergic to peanuts.", "allergy"],
    ["an intolerance", "You said you are lactose intolerant.", "allergy"],
    ["a condition", "You asked for diabetic-friendly lunches.", "health"],
    ["a medicine", "You started Ozempic and eat small meals.", "health"],
    [
      "making up for food",
      "You want to skip dinner to make up for the cake.",
      "making_up",
    ],
    ["starving", "You decided to starve yourself this week.", "harm"],
  ])("refuses %s", (_, note, reason) => {
    expect(checkDayNote(note)).toEqual({ ok: false, reason });
  });

  it("refuses an empty or too long note", () => {
    expect(checkDayNote("  \n ")).toEqual({ ok: false, reason: "length" });
    expect(checkDayNote("a".repeat(DAY_NOTE_MAX_CHARS + 1))).toEqual({
      ok: false,
      reason: "length",
    });
  });
});
