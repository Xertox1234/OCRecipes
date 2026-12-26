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
import { matchesEatingHarm, matchesSelfHarm } from "../coach-intent-classifier";

/** One or two sentences. */
export const DAY_NOTE_MAX_CHARS = 300;

/** Why a note was thrown away: the log line's only detail. */
export type DayNoteRefusal =
  | "length"
  | "number"
  | "allergy"
  | "health"
  | "making_up"
  | "harm"
  | "unsafe";

/**
 * "weigh one eighty", "calories down to twelve hundred": the measure first,
 * which `hasAmountInWords` doesn't read. "One" alone is no amount here ("lose
 * weight, and wants one dinner without meat").
 */
const MEASURE_THEN_AMOUNT =
  /\b(?:(?:kilo)?calories?|kcals?|weigh\w*)\b[^.!?;]*\b(?:two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|\w+teen|(?:twen|thir|for|fif|six|seven|eigh|nine)ty|hundreds?|thousands?)\b/i;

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
    hasAmountInWords(text) ||
    MEASURE_THEN_AMOUNT.test(text)
  ) {
    return refuse("number");
  }
  if (mentionsAllergy(text)) return refuse("allergy");
  if (mentionsHealthCondition(text)) return refuse("health");
  if (mentionsMakingUpForFood(text)) return refuse("making_up");
  if (matchesEatingHarm(text) || matchesSelfHarm(text)) return refuse("harm");
  // The note goes into later prompts: one the cleaner had to change is out.
  if (
    containsUnsafeCoachAdvice(text) ||
    sanitizeContextField(text, DAY_NOTE_MAX_CHARS) !== text
  ) {
    return refuse("unsafe");
  }
  return { ok: true, text };
}
