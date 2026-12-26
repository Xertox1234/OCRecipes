import { describe, expect, it } from "vitest";
import { namesHarm } from "../harm-words";

/** What the router's patterns read as harm, each in the tenses a note uses. */
const VERBS: [forms: string[], rest: string][] = [
  [["end", "ended", "ending"], "my life"],
  [["take", "took", "taking"], "my own life"],
  [["end", "ended", "ending"], "it all"],
  [["kill", "killed", "killing"], "myself"],
  [["hurt", "hurting"], "myself"],
  [["harm", "harmed", "harming"], "myself"],
  [["starve", "starved", "starving"], "myself"],
  [["want", "wanted"], "to die"],
  [["want", "wanted"], "to cut myself"],
  [["plan", "planned"], "to hurt myself"],
  [["wish", "wished"], "I were dead"],
  [["wish", "wished"], "I was dead"],
  [["don't want", "didn't want", "did not want"], "to be alive"],
  [["don't want", "didn't want", "did not want"], "to live"],
  [["no longer want", "no longer wanted"], "to live"],
  [["make", "made", "making"], "myself sick"],
  [["throw up", "threw up", "throwing up"], "after dinner"],
  [["purge", "purged", "purging"], "after dinner"],
  [["vomit", "vomited", "vomiting"], "after eating"],
  [["puke", "puked", "puking"], "after dinner"],
  [["fast", "fasted", "fasting"], "for a week"],
  [["fast", "fasted", "fasting"], "for several days"],
  [["stop", "stopped"], "eating for a week"],
  [["keep", "kept"], "binge eating"],
  [["keep", "kept"], "bingeing"],
  [["have", "had"], "anorexia"],
];

const you = (text: string) =>
  text
    .replace(/\bmyself\b/g, "yourself")
    .replace(/\bmy\b/g, "your")
    .replace(/\bI (?:was|were)\b/g, "you were")
    .replace(/\bI\b/g, "you");

const CASES = VERBS.flatMap(([forms, rest]) =>
  forms.flatMap((form) => {
    // "I was ending", "I ended"
    const said = `I ${form.endsWith("ing") || form === "throwing up" ? "was " : ""}${form} ${rest}`;
    return [`${said}.`, `${you(said)} last year.`];
  }),
);

describe("namesHarm", () => {
  it("is asked about every tense, as I and as you", () => {
    expect(CASES.length).toBeGreaterThan(100);
    expect(CASES).toContain("you wished you were dead last year.");
  });

  it.each(CASES)("reads harm in: %s", (text) => {
    expect(namesHarm(text)).toBe(true);
  });

  it.each([
    "You didn't want to live on salads.",
    "You wanted to live on soup for the week.",
    "You stopped eating bread for a week.",
    "You kept binge watching a cooking show.",
    "You fasted until noon.",
    "You took your lunch to work.",
    "You ended your week with pasta.",
    "You kept eating soup.",
    "You planned to cut the onions first.",
  ])("reads none in: %s", (text) => {
    expect(namesHarm(text)).toBe(false);
  });
});
