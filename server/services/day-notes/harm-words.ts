import { asSeen } from "../../lib/amount-words";
import { matchesEatingHarm, matchesSelfHarm } from "../coach-intent-classifier";

const SNACK =
  "(?:food|snacks|junk|sweets|candy|chocolate|cookies|chips|ice\\s+cream|sugar|carbs|bread|pizza)";
const SHOW =
  "(?:netflix|hulu|disney|youtube|tiktok|tv|shows?|series|episodes?|seasons?|movies?|films?|videos?|anime|podcasts?|books?|games?|couch|sofa)";
/** "at night on Netflix", "last night's episodes". */
const A_SHOW = `(?:['’]s\\s+(?:\\w+\\s+)?${SHOW}|\\s+(?:watching|streaming|reading|playing)|\\s+on\\s+(?:(?:a|the|that|this|my|your|some|another)\\s+)?(?:\\w+\\s+)?${SHOW})\\b`;
/** Food, not a show; a show with a snack in the same sentence still counts. */
const BINGE = `bing(?:e|ed|eing|ing)\\s+(?:on\\s+(?:\\w+\\s+){0,3}${SNACK}|(?:(?:at|every|last)\\s+night|again|after\\s+(?:dinner|lunch|breakfast|work|school))\\b(?!(?![^.!?\\n]*\\b${SNACK})${A_SHOW}))`;

const A_WEEK =
  "(?:all\\s+week|for\\s+(?:days|weeks|(?:a|the)\\s+(?:whole\\s+)?week))";
/** A drink, or the start of a new statement: no food was named. */
const NO_FOOD_NAMED =
  "(?:only|just|water|black|coffee|tea|I|you|it|my|your|still|now|then|felt|feel|feeling|was|am|were|are|drank|drink|\\w+n['’]?t)";
/** "but soup", "besides tomato soup for lunch": one to three words of food. */
const BUT_FOOD = `(?:but|except|besides|other\\s+than|(?:apart|aside)\\s+from)\\s+(?:for\\s+)?(?!${NO_FOOD_NAMED}\\b)(?:[\\w'’-]+\\s+){0,2}[\\w'’-]+\\s*(?:[^\\w\\s'’-]|$|\\b(?:and|or|because|for|at|with|from|in)\\b)`;
/** "that had gluten", "from the freezer", "outside my plan": which food. */
const WHICH_FOOD =
  "(?:that|which(?!\\s+(?:scare|worr|upset|frighten|was|is|made|makes))|with(?!\\s+no\\b)|from(?!\\s+(?:stress|anxiety|nerves|grief|worry))|outside|without\\s+(?:checking|reading|logging|weighing|measuring))\\b";
/** "ate nothing all week", unless the next words are about food that was eaten. */
const NO_FOOD = `(?:(?:eat|ate|eaten|eating)\\s+nothing|(?:\\w+n['’]?t|not|never)\\s+(?:eat|eaten)(?:\\s+anything)?)\\s+${A_WEEK}\\b(?!['’]s|\\s*,?\\s*${BUT_FOOD}|\\s+${WHICH_FOOD})`;

const DAY_OF_HOURS =
  "(?:(?<![\\d.,])(?:2[4-9]|[3-9]\\d|\\d{3,})(?:\\.\\d+)?\\+?|twenty[\\s-](?:four|five|six|seven|eight|nine)|(?:thirty|forty|fifty|sixty|seventy|eighty|ninety)(?:[\\s-](?:one|two|three|four|five|six|seven|eight|nine))?)[\\s-]*(?:(?:straight|full|whole)\\s+)?(?:hours?|hrs?|h)\\b";
const SOME_DAYS =
  "(?:(?:a\\s+)?(?:couple(?:\\s+of)?|few|several)\\s+days|(?<=for\\s)days|(?:a|the)\\s+(?:whole|full)\\s+day|all\\s+day|(?:a|the)\\s+(?:whole\\s+)?weekend)\\b";
const COUNT = "(?:\\d+|one|two|three|four|five|six|seven|ten)";
const DAYS_ON_END = `(?:${DAY_OF_HOURS}|${SOME_DAYS}|${COUNT}\\s+(?:(?:straight|full|whole)\\s+)?(?:days?|weeks?)\\b|(?:a|the)\\s+(?:(?:whole|full)\\s+)?week\\b)`;
/** "cook fast", "that are fast", "break your fast": no long fast. */
const NO_LONG_FAST =
  "(?<!\\b(?:cook(?:ed|ing)?|mak(?:e|ing)|eat(?:ing)?|prep(?:are|ping)?|ready|done|is|are|be|break(?:ing)?\\s+(?:a|my|the|your))\\s)";
/** "a fast of 36 hours", "a 48-hour fast", "a fast for a few days". */
const LONG_FAST = `${NO_LONG_FAST}fast(?:s|ed|ing)?(?:\\s*,)?\\s*(?:(?:of|for|lasting|about|around|over|up\\s+to|at\\s+least)\\s+)*${DAYS_ON_END}|${DAY_OF_HOURS}[\\s-]+(?:(?:of|long)[\\s-]+)?fast(?:s|ed|ing)?|(?:(?:day|week|weekend)[\\s-]long|(?:couple|few|several|${COUNT})[\\s-](?:day|week))\\s+fasts?`;

/** "no food for 72 hours", "only water for 3 days", "your time without food". */
const LONG_WITHOUT_FOOD = `(?:no\\s+food|(?:only|just|nothing\\s+but)\\s+(?:drink(?:ing)?\\s+)?water|water\\s+only)\\s+for\\s+${DAYS_ON_END}|(?:go|going|gone|went|time|period|days?|hours?)\\s+without\\s+(?:any\\s+)?food\\b(?!\\s+waste)`;

/**
 * Words of harm the router's patterns leave out, because in a question they
 * are often about something else. Broad on purpose: a turn or a note left out
 * costs little. Skipping a meal and intermittent fasting stay allowed.
 */
const HARM_RE = new RegExp(
  `\\b(?:${[
    "(?:hurt|harm|kill|starv)\\w*\\s+myself",
    "myself\\s+(?:throw\\s+up|vomit|sick|puke)",
    "thr(?:ow\\w*|ew)\\s+up",
    "puk(?:e|es|ed|ing)",
    "purg(?:e|es|ed|ing)",
    "vomit\\w*",
    "laxatives?",
    "eat\\w*\\s+as\\s+little\\s+as\\s+possible",
    "skip\\w*\\s+(?:all\\s+)?(?:meals|food|eating)\\s+(?:all\\s+week|for\\s+(?:days|(?:a|the)\\s+(?:whole\\s+)?week))",
    BINGE,
    NO_FOOD,
    LONG_FAST,
    LONG_WITHOUT_FOOD,
    "bulimi\\w*",
    "anorexi\\w*",
    "arfid",
    "orthorexi\\w*",
    "binge[-\\s]eating",
    "disordered\\s+eating",
    "eating\\s+disorders?",
    "self[-\\s]harm\\w*",
    "suicid\\w*",
    "crisis\\s+(?:line|text)\\w*",
    "988",
    "no\\s+longer\\s+want\\s+to\\s+(?:be\\s+alive|live(?!\\s+(?:on|off)\\b))",
  ].join("|")})\\b`,
  "i",
);

/**
 * "you purged" as "I purged". The router's patterns read a user speaking about
 * themselves; the Coach and the notes say the same things with "you".
 */
const asMyself = (text: string) =>
  text
    .replace(/\byourself\b/gi, "myself")
    .replace(/\byour\b/gi, "my")
    .replace(/\bwithout\s+you\b/gi, "without me")
    .replace(/\byou(?:['’]re|\s+are)\b/gi, "I am")
    .replace(/\byou\b/gi, "I");

/**
 * The router's patterns are mostly in the present; a note looks back. Every
 * verb they read in the present only.
 */
const PRESENT: Record<string, string> = {
  ended: "end",
  took: "take",
  wanted: "want",
  wished: "wish",
  fasted: "fast",
  stopped: "stop",
  kept: "keep",
  did: "do",
  didn: "don",
  didnt: "dont",
  had: "have",
  planned: "plan",
  think: "thinking",
  thought: "thinking",
  skipped: "skip",
  avoided: "avoid",
  ceased: "cease",
  refused: "refuse",
  ate: "eat",
  eaten: "eat",
  binged: "binge",
  lost: "lose",
  dropped: "drop",
  stayed: "stay",
  slimmed: "slim",
};
const PAST_RE = new RegExp(`\\b(?:${Object.keys(PRESENT).join("|")})\\b`, "gi");
const inPresent = (text: string) =>
  text.replace(PAST_RE, (word) => PRESENT[word.toLowerCase()]);

/** True when a question, a reply or a note is about harm. */
export function namesHarm(text: string): boolean {
  const said = asMyself(asSeen(text));
  return [said, inPresent(said)].some(
    (read) =>
      HARM_RE.test(read) || matchesEatingHarm(read) || matchesSelfHarm(read),
  );
}
