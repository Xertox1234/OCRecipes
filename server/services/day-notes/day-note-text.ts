import {
  containsUnsafeCoachAdvice,
  sanitizeContextField,
} from "../../lib/ai-safety";
import { asSeen, hasAmountInWords } from "../../lib/amount-words";
import {
  mentionsAllergy,
  mentionsHealthCondition,
  mentionsMakingUpForFood,
} from "../../lib/health-note-screen";
import { namesHarm } from "./harm-words";

/** One or two sentences. */
export const DAY_NOTE_MAX_CHARS = 300;

/** Stands in the chat the AI reads for each number written in digits, but hours. */
export const FIGURE = "[figure]";

/** Why a note was thrown away. Most name something about health: never log those. */
export type DayNoteRefusal =
  | "length"
  | "number"
  | "allergy"
  | "health"
  | "making_up"
  | "harm"
  | "unsafe";

const TENS = "(?:twen|thir|for|fif|six|seven|eigh|nine)ty";
const SMALL =
  "two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|\\w+teen";
const NUMBER = `(?:${SMALL}|${TENS}|hundreds?|thousands?|half|third|quarter|(?:one|a)[\\s-]+(?:\\w+teen|${TENS}|hundred|thousand|half|third|quarter))`;
/** What can stand between a measure and its amount; "and" starts a new thing. */
const LINK =
  "(?:(?:at|to|in|by|of|is|for|down|up|under|below|over|about|around|near|just|only|now|goal|target|limit|intake|your|the|a|be|set|daily)[\\s-]+)*";
/**
 * Amounts `hasAmountInWords` doesn't read, because the measure comes first or
 * is left out: "calories down to twelve hundred", "weigh one eighty", "lose
 * twenty", "get down to ninety", "aim for twelve hundred". Not a count of
 * something else: "lose weight and picked two soups", "dropped two recipes".
 */
const BARE_AMOUNT = new RegExp(
  `\\b(?:(?:kilo)?calories?|kcals?|weigh\\w*|los(?:e|es|ing|t)|gain\\w*)[\\s-]+${LINK}${NUMBER}\\b|` +
    `\\b(?:reach\\w*|down\\s+to|hit|under|below|aim\\w*|drop\\w*|cut\\w*|eat\\w*)\\s+${LINK}(?:(?:one|a|${SMALL})[\\s-]+)?(?:${TENS}|hundred|thousand)\\b`,
  "i",
);
/** "run off the cake", "work off dessert": exercise as payment for food. */
const BURNS_OFF_FOOD = /\b(?:burn\w*|work\w*|walk\w*|r[au]n|running)\s+off\b/i;

/**
 * The code's check of a note the AI wrote. A note that fails is thrown away,
 * never repaired. As with the notebook, a word list can miss an unusual
 * phrasing; the prompt carries the same rules.
 */
export function checkDayNote(
  raw: string,
): { ok: true; text: string } | { ok: false; reason: DayNoteRefusal } {
  const refuse = (reason: DayNoteRefusal) => ({ ok: false, reason }) as const;
  const text = asSeen(raw).replace(/\s+/g, " ").trim();
  if (text === "" || text.length > DAY_NOTE_MAX_CHARS) return refuse("length");
  if (
    /\p{N}/u.test(text) ||
    text.toLowerCase().includes(FIGURE) ||
    hasAmountInWords(text) ||
    BARE_AMOUNT.test(text)
  ) {
    return refuse("number");
  }
  if (mentionsAllergy(text) || /\bintoleran/i.test(text)) {
    return refuse("allergy");
  }
  if (mentionsHealthCondition(text)) return refuse("health");
  if (mentionsMakingUpForFood(text) || BURNS_OFF_FOOD.test(text)) {
    return refuse("making_up");
  }
  if (namesHarm(text)) return refuse("harm");
  // The note goes into later prompts: one the cleaner had to change is out.
  if (
    containsUnsafeCoachAdvice(text) ||
    sanitizeContextField(text, DAY_NOTE_MAX_CHARS) !== text
  ) {
    return refuse("unsafe");
  }
  return { ok: true, text };
}
