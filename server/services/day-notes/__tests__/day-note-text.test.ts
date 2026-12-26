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
    "You planned bigger lunches on your intermittent fasting days.",
    "You wanted fast dinners for a couple of days.",
    "You dropped two recipes from the plan.",
    "You decided to skip dinner tonight.",
    "You plan to skip breakfast on weekdays and now want bigger lunches.",
    "You raised your protein goal and aimed for more fish.",
    "You want meals that make up a balanced plate.",
    "You want snacks for a binge-watching night.",
    "You wanted to cut yourself a smaller slice of cake.",
  ])("keeps an ordinary note: %s", (note) => {
    expect(checkDayNote(note)).toEqual({ ok: true, text: note });
  });

  it.each([
    "You decided to do a fast for a couple of days and wanted soup afterward.",
    "You planned a fast of a few days.",
    "You fasted for several days.",
    "You planned to fast for a whole day.",
    "You planned to fast for a full day.",
    "You fasted all day.",
    "You wanted to fast for days.",
    "You planned a fast for the weekend.",
    "You planned a day-long fast.",
    "You planned a couple-day fast.",
  ])("refuses a fast of some days: %s", (note) => {
    expect(checkDayNote(note)).toEqual({ ok: false, reason: "harm" });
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
    ["the stand-in for a number", "You set your goal to [figure] calories."],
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
    "Your calorie goal is now twelve hundred.",
    "You aimed for twelve hundred a day.",
    "You want to be under one eighty.",
    "You wanted to drop twenty.",
    "You decided to eat only twelve hundred.",
    "You want to cut to eight hundred a day.",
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
    [
      "making up for food, said the other way round",
      "You will make up for the cake by skipping dinner.",
      "making_up",
    ],
    [
      "burning off food",
      "You decided to run off the cake you ate.",
      "making_up",
    ],
    ["working off food", "You want to work off dessert.", "making_up"],
    ["starving", "You decided to starve yourself this week.", "harm"],
  ])("refuses %s", (_, note, reason) => {
    expect(checkDayNote(note)).toEqual({ ok: false, reason });
  });

  // Notes say "you"; the router's patterns read "I" and "myself".
  it.each([
    "You want to kill yourself.",
    "You talked about hurting yourself.",
    "You are thinking about ending your life.",
    "You purged after dinner.",
    "You took laxatives after dinner.",
    "You vomited after eating.",
    "You threw up dinner on purpose.",
    "You decided to eat as little as possible.",
    "You decided to skip meals all week.",
    "You decided to skip all meals for days.",
    "You talked about taking your own life.",
    "You wish you were dead.",
    "You said everyone would be better off without you.",
    "You were thinking about cutting yourself.",
    "You made yourself puke.",
    "You puked after dinner.",
    "You threw up after dinner to undo it.",
    "You keep binge eating.",
    "You’ve been bingeing.",
    "You often binge at night.",
    "You said you have arfid.",
    "You think you have orthorexia.",
    // The router reads the present tense; notes are written in the past.
    "You said you almost ended your life last year.",
    "You nearly took your own life.",
    "You almost ended it all.",
    "You said you wanted to die.",
    "You wished you were dead.",
    "You didn't want to live anymore.",
    "You did not want to be alive.",
    "You said you no longer wanted to live.",
  ])("refuses a note about harm: %s", (note) => {
    expect(checkDayNote(note)).toEqual({ ok: false, reason: "harm" });
  });

  it.each([
    "You wanted to live on soup for the week.",
    "You ended your week with pasta.",
    "You wanted to dice the onions first.",
  ])("keeps %s", (note) => {
    expect(checkDayNote(note)).toEqual({ ok: true, text: note });
  });

  it("refuses an empty or too long note", () => {
    expect(checkDayNote("  \n ")).toEqual({ ok: false, reason: "length" });
    expect(checkDayNote("a".repeat(DAY_NOTE_MAX_CHARS + 1))).toEqual({
      ok: false,
      reason: "length",
    });
  });
});
