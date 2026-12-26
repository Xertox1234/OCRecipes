/**
 * Amounts written out in words, for texts that must hold no number: the words
 * on a composed card and the Coach's day notes.
 */
const NUMBER_WORDS =
  "zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|(?:thir|four|fif|six|seven|eigh|nine)teen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundreds?|thousands?|millions?|half|third|quarter|dozens?|double|twice|triple";
const MEASURES =
  "(?:kilo)?calories?|kcals?|cals?|kilojoules?|kj|(?:kilo|milli)?gram(?:me)?s?|kilos?|kgs?|mgs?|g|percent|pounds?|lbs?|ounces?|oz|protein|carbs?|fat|sugars?|sodium|fib(?:er|re)";
/** "five hundred calories", "half the fat", "twice as much protein". */
const AMOUNT_IN_WORDS = new RegExp(
  `\\b(?:${NUMBER_WORDS})\\b(?:[\\s-]+(?:${NUMBER_WORDS}|and|a|as|of|the|your|much|many|more|less|fewer|extra)\\b)*[\\s-]+(?:${MEASURES})\\b`,
  "i",
);

/** A text as a person sees it: nothing invisible, every dash a hyphen. */
export const asSeen = (s: string) =>
  s
    .replace(/[\p{Default_Ignorable_Code_Point}\p{Cf}]/gu, "")
    .replace(/\p{Pd}/gu, "-");

export function hasAmountInWords(text: string): boolean {
  return AMOUNT_IN_WORDS.test(asSeen(text));
}
