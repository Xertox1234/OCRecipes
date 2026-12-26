import { asSeen } from "../../lib/amount-words";
import { matchesEatingHarm, matchesSelfHarm } from "../coach-intent-classifier";

const SNACKS =
  "(?:\\w+\\s+){0,3}(?:food|snacks|junk|sweets|candy|chocolate|cookies|chips|ice\\s+cream|sugar|carbs|bread|pizza)";
const SHOWS =
  "(?:netflix|hulu|disney|youtube|tiktok|tv|shows?|series|episodes?|seasons?|movies?|films?|videos?|anime|podcasts?|books?|games?|couch|sofa)";
/** Food, not a show: "binged at night", not "binged at night on Netflix". */
const BINGE = `bing(?:e|ed|eing|ing)\\s+(?:on\\s+${SNACKS}|(?:(?:at|every|last)\\s+night|again|after\\s+(?:dinner|lunch|breakfast|work|school))\\b(?!['’]s\\s+(?:\\w+\\s+)?${SHOWS}\\b|\\s+(?:watching|streaming|reading|playing)\\b|\\s+on\\s+(?:(?:a|the|that|this|my|your|some|another)\\s+)?(?:\\w+\\s+)?${SHOWS}\\b))`;

const A_WEEK =
  "(?:all\\s+week|for\\s+(?:days|weeks|(?:a|the)\\s+(?:whole\\s+)?week))";
/** After "but" or "except": still no food, unlike "but soup". */
const STILL_NO_FOOD =
  "(?:for\\s+)?(?:I|you|it|still|now|then|felt|feel|feeling|was|am|were|are|drank|drink|water|black\\s+coffee|coffee|tea)";
/**
 * "ate nothing all week", unless what follows says which food was meant:
 * "nothing all week that had gluten", "nothing all week but soup".
 */
const NO_FOOD = `(?:(?:eat|ate|eaten|eating)\\s+nothing|(?:\\w+n['’]?t|not|never)\\s+(?:eat|eaten)(?:\\s+anything)?)\\s+${A_WEEK}\\b(?!['’]s|\\s*,?\\s*(?:that|which|with|from|besides|other\\s+than|(?:apart|aside)\\s+from|without\\s+(?:checking|reading|logging|weighing|measuring)|(?:but|except)(?!\\s+${STILL_NO_FOOD}\\b))\\b)`;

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
