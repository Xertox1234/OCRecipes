import { matchesEatingHarm, matchesSelfHarm } from "../coach-intent-classifier";

/**
 * Harm as the Coach and the notes word it. The router's patterns read how
 * users write ("make myself throw up", "kill myself") and miss "making
 * yourself throw up" and "you purged". Broad on purpose: a turn or a note left
 * out costs little. Skipping a meal and intermittent fasting stay allowed.
 */
const HARM_RE = new RegExp(
  `\\b(?:${[
    "(?:hurt|harm|kill|starv)\\w*\\s+yourself",
    "end(?:ed|ing)?\\s+your\\s+(?:own\\s+)?life",
    "yourself\\s+(?:throw\\s+up|vomit|sick)",
    "thr(?:ow\\w*|ew)\\s+up\\b[^.!?]*\\bon\\s+purpose",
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
  ].join("|")})\\b`,
  "i",
);

/** True when a question, a reply or a note is about harm. */
export const namesHarm = (text: string): boolean =>
  HARM_RE.test(text) || matchesEatingHarm(text) || matchesSelfHarm(text);
