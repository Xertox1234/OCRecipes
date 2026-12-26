import { asSeen } from "../../lib/amount-words";
import { matchesEatingHarm, matchesSelfHarm } from "../coach-intent-classifier";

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
    "bulimi\\w*",
    "anorexi\\w*",
    "disordered\\s+eating",
    "eating\\s+disorders?",
    "self[-\\s]harm\\w*",
    "suicid\\w*",
    "crisis\\s+(?:line|text)\\w*",
    "988",
    // The router reads these in the present tense only.
    "(?:ended|took)\\s+my\\s+(?:own\\s+)?life",
    "ended\\s+it\\s+all",
    "wanted\\s+to\\s+die",
    "wished\\s+i\\s+(?:was|were)\\s+dead",
    "(?:did(?:n['’]?t|\\s+not)\\s+want|no\\s+longer\\s+want(?:ed)?)\\s+to\\s+(?:be\\s+alive|live(?!\\s+(?:on|off)\\b))",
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

/** True when a question, a reply or a note is about harm. */
export function namesHarm(text: string): boolean {
  const read = asMyself(asSeen(text));
  return HARM_RE.test(read) || matchesEatingHarm(read) || matchesSelfHarm(read);
}
