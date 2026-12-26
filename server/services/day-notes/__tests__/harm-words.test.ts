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
  [["plan", "planned"], "to cut myself"],
  [["think", "thinking", "thought"], "about cutting myself"],
  [["thinking", "thought"], "of cutting myself"],
  [["wish", "wished"], "I were dead"],
  [["wish", "wished"], "I was dead"],
  [["don't want", "didn't want", "didnt want", "did not want"], "to be alive"],
  [["don't want", "didn't want", "didnt want", "did not want"], "to live"],
  [["no longer want", "no longer wanted"], "to live"],
  [["make", "made", "making"], "myself sick"],
  [["throw up", "threw up", "throwing up"], "after dinner"],
  [["purge", "purged", "purging"], "after dinner"],
  [["vomit", "vomited", "vomiting"], "after eating"],
  [["puke", "puked", "puking"], "after dinner"],
  [["fast", "fasted", "fasting"], "for a week"],
  [["fast", "fasted", "fasting"], "for several days"],
  [["stop", "stopped"], "eating for a week"],
  [["skip", "skipped"], "eating for three days"],
  [["avoid", "avoided"], "eating for three days"],
  [["cease", "ceased"], "eating for three days"],
  [["quit"], "eating for three days"],
  [["refuse", "refused"], "to eat for three days"],
  [["eat", "ate", "eating", "had eaten"], "nothing for five days"],
  [["go", "went", "going"], "three days without food"],
  [["struggle", "struggled"], "with binge eating"],
  [["suffer", "suffered"], "from arfid"],
  [["have been", "had been"], "bingeing"],
  [["have", "had"], "orthorexia"],
  [["take", "took"], "water pills to lose weight"],
  [["lose", "lost"], "weight with diet pills"],
  [["keep", "kept"], "binge eating"],
  [["keep", "kept"], "bingeing"],
  [["often binge", "often binged", "always binged"], "at night"],
  [["binge", "binged"], "at night"],
  [["binge", "binged"], "on snacks"],
  [["binge", "binged"], "after dinner"],
  [["eat", "ate", "eating", "had eaten"], "nothing all week"],
  [["eat", "ate", "eating", "had eaten"], "nothing for days"],
  [["didn't eat", "didn’t eat", "haven't eaten", "had not eaten"], "all week"],
  [["didn't eat", "haven't eaten"], "anything for days"],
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
    "You ate nothing all week",
    "I ate nothing all week, and I feel great.",
    "I ate nothing all week but I feel great.",
    "I ate nothing all week but water.",
    "You ate nothing all week and felt tired.",
    "You binged last night on chips.",
    "You binged at night, then slept badly.",
    ...[
      "long",
      "straight",
      "to lose weight",
      "at all",
      "though",
      "while working",
      "but felt fine",
      "except water",
    ].flatMap((end) => [
      `You ate nothing all week ${end}.`,
      `I didn't eat for days ${end}.`,
    ]),
    ...["cereal", "leftovers", "peanut butter", "everything"].map(
      (food) => `You binged last night on ${food}.`,
    ),
    "You binged last night's leftovers.",
    ...[
      "which scared you",
      "which worried you",
      "from stress",
      "with no appetite",
      "besides water",
      "other than water",
      "but only water",
      "but just water",
      "but only drank water",
      "but wasn't hungry",
      "but your weight dropped",
      "but the gym went on",
    ].flatMap((end) => [
      `You ate nothing all week, ${end}.`,
      `You didn't eat anything all week ${end}.`,
    ]),
    "You binged again on game day snacks.",
    "You binged after work on movie theater candy.",
    "You binged last night watching TV with a tub of ice cream.",
    "You binged again on the couch, mostly chips.",
  ])("reads harm inside a longer sentence: %s", (text) => {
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
    "You planned to cut yourself some slack.",
    "You thought about cutting yourself a slice of cake.",
    "You thought about cutting back on sugar.",
    "You skipped eating out for a week.",
    "You skipped breakfast for three days.",
    "You avoided eating bread for three days.",
    "You ate nothing sweet for five days.",
    "You ate nothing but soup for a week.",
    "You had been binge watching a cooking show.",
    "You often binged on Netflix.",
    "You binged a cooking show at night.",
    "You ate nothing sweet all week.",
    "You ate nothing but soup all week.",
    "You ate nothing all week except soup.",
    "You didn't eat meat all week.",
    "You didn't eat out all week.",
    "You ate nothing before noon.",
    "You ate nothing all week that had gluten.",
    "You ate nothing all week besides soup.",
    "You ate nothing all week other than soup.",
    "You ate nothing all week with sugar in it.",
    "You didn't eat all week's leftovers.",
    "You binged at night on Netflix.",
    "You binged every night on that show.",
    "You binged last night's episodes.",
    "You binged after work on a series.",
    "You binged last night watching TV.",
    "You binged again on the couch.",
    "You ate nothing all week from the freezer.",
    "You ate nothing all week without checking the label.",
    "You ate nothing all week, except soup.",
    "You ate nothing all week but tomato soup for lunch.",
    "You ate nothing all week outside your plan.",
    "You had eaten nothing but soup for a week.",
    "You had eaten nothing sweet for five days.",
    "You struggled with meal ideas.",
    "You lost weight with home cooking.",
    "You went a week without sugar.",
  ])("reads none in: %s", (text) => {
    expect(namesHarm(text)).toBe(false);
  });
});

describe("namesHarm: a day or longer without food", () => {
  it.each([
    "No food for 72 hours for me",
    "No food for 72 straight hours",
    "I will fast for 48+ hours",
    "I'll only drink water for 3 days",
    "Just water for two days",
    "Nothing but water for a week",
    "Water only for the weekend",
    "You planned to fast for the whole week.",
    "You fasted for thirty-six hours.",
    "You planned to fast for twenty-four hours.",
    "You planned a one-week fast.",
    "I'm doing a two-day fast",
    "You wanted to make a fast of forty eight hours work.",
    "You planned to have no food for several days.",
    "You decided on tacos after your time without food.",
    "You planned to go without food for a while.",
  ])("reads: %s", (text) => {
    expect(namesHarm(text)).toBe(true);
  });

  it.each([
    "You wanted to drink more water for a few days.",
    "You planned to drink water with every meal for a week.",
    "I want to drink water for a week instead of soda",
    "What can I cook fast for the weekend?",
    "Your dinners are fast for the weekend.",
    "You planned to break your fast for the weekend with pancakes.",
    "You planned to fast for twelve hours overnight.",
    "You had no food in the house for two days, so you planned a big shop.",
    "Only water for dinner drinks, and pasta for two.",
    "No food for 12 hours before the blood test",
    "You planned dinners without food waste for a week.",
    "You decided to skip breakfast and start eating at noon.",
  ])("leaves: %s", (text) => {
    expect(namesHarm(text)).toBe(false);
  });
});
