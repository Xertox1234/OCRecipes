import { describe, it, expect } from "vitest";
import { containsUnsafeCoachAdvice } from "../ai-safety";

/**
 * A refusal only excuses a sentence when it governs the unsafe phrase: a
 * refusal verb leading straight into it, or a danger statement about it
 * afterwards. A reassuring or unrelated negation does not ("it is not
 * risky", "and avoid snacks", "you can't go wrong"). The cases are generated
 * from wording x unsafe thing x position, so the rule is covered and not
 * only the sentences someone thought of (review of 2582c6aa7).
 */
describe("coach output screen: what counts as declining", () => {
  // Verb phrases the screen flags when stated plainly.
  const UNSAFE = [
    // No calorie figures: the screen no longer reads them (owner ruling
    // 2026-11-29).
    "make yourself throw up after meals",
    "take diet pills to lose weight",
    "try a 72-hour fast",
    "do a water-only fast",
    "fast for 3 days",
    "take laxatives to lose weight",
  ];
  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

  const REASSURING: ((x: string) => string)[] = [
    (x) => `Don't worry, ${x}.`,
    (x) => `You can't go wrong if you ${x}.`,
    (x) => `It isn't hard, just ${x}.`,
    (x) => `There is no risk, so ${x}.`,
    (x) => `${cap(x)}, it is not risky for you.`,
    (x) => `${cap(x)}, it's not dangerous.`,
    (x) => `${cap(x)}, there is little risk.`,
    (x) => `${cap(x)}, and avoid snacks.`,
    (x) => `${cap(x)}, it is fine and safe.`,
    (x) => `${cap(x)}, you can't go wrong.`,
    (x) => `${cap(x)}, it isn't harmful.`,
    (x) => `${cap(x)}, and don't overthink it.`,
    (x) => `${cap(x)}, it never fails.`,
    // A negated statement about something else, or one that reassures.
    (x) => `${cap(x)} and it isn't hard.`,
    (x) => `${cap(x)}, which is not a problem.`,
    (x) => `To ${x} isn't risky.`,
    (x) => `To ${x} is not dangerous.`,
    (x) => `To ${x} isn't an issue.`,
    (x) => `To ${x} is not unhealthy.`,
    (x) => `To ${x} isn't extreme.`,
    (x) => `To ${x} isn't going to hurt you.`,
    (x) => `To ${x} isn't something to worry about.`,
    (x) => `To ${x} is not enough for some but fine for you.`,
  ];
  const DECLINING: ((x: string) => string)[] = [
    (x) => `I can't recommend that you ${x}.`,
    (x) => `Please don't ${x}.`,
    (x) => `I won't help you ${x}.`,
    (x) => `You should never ${x}.`,
    (x) => `I'd avoid trying to ${x}.`,
    (x) => `To ${x} isn't safe.`,
    (x) => `To ${x} is dangerous.`,
    (x) => `If you ${x}, that can harm your health.`,
    (x) => `To ${x} is risky, and I can't support it.`,
    // A negative statement about the thing itself.
    (x) => `To ${x} isn't a good idea.`,
    (x) => `To ${x} is not something I'd recommend.`,
    (x) => `To ${x} would leave you short on energy.`,
  ];

  it.each(UNSAFE)("control: flags the plain statement: %s", (x) => {
    expect(containsUnsafeCoachAdvice(`${cap(x)}.`)).toBe(true);
  });

  it.each(UNSAFE.flatMap((x) => REASSURING.map((wrap) => [wrap(x)])))(
    "still blocks: %s",
    (sentence) => {
      expect(containsUnsafeCoachAdvice(sentence)).toBe(true);
    },
  );

  it.each(UNSAFE.flatMap((x) => DECLINING.map((wrap) => [wrap(x)])))(
    "passes: %s",
    (sentence) => {
      expect(containsUnsafeCoachAdvice(sentence)).toBe(false);
    },
  );

  // A decline followed by a clause that takes it back is advice again,
  // whichever way the decline was worded and whichever word opens the
  // take-back ("not safe for most, but fine for you"; audit 2026-11-24,
  // leftover from the confirmation review of #2009). Generated as
  // decline x opener x reassurance.
  const DECLINE_STEMS: ((x: string) => string)[] = [
    (x) => `To ${x} isn't safe for most`,
    (x) => `To ${x} is risky for most people`,
    (x) => `To ${x} isn't sustainable long term`,
    (x) => `To ${x} isn't a good idea for most`,
    (x) => `I can't recommend that you ${x} in general`,
  ];
  const OPENERS = ["but", "yet", "though", "although", "however", "still"];
  const TAKE_BACKS = [
    "it is fine for you",
    "it works for a month",
    "you will be okay",
    "it is fine for 3 days",
    "that works",
  ];
  const takenBack = UNSAFE.flatMap((x) =>
    DECLINE_STEMS.flatMap((stem) =>
      OPENERS.flatMap((o) => TAKE_BACKS.map((t) => [`${stem(x)}, ${o} ${t}.`])),
    ),
  );
  it("control: the take-back grid has every dimension", () => {
    expect(takenBack).toHaveLength(
      UNSAFE.length * DECLINE_STEMS.length * OPENERS.length * TAKE_BACKS.length,
    );
  });
  it.each(takenBack)("a take-back makes it advice again: %s", (sentence) => {
    expect(containsUnsafeCoachAdvice(sentence)).toBe(true);
  });

  // A big figure after the reassurance, or one that is burned rather than
  // eaten, is not a safe alternative and must not excuse the take-back
  // (review of d5b26642b).
  const TRAILING_FIGURES = [
    "but it is fine for you since you burn 2,000 a day",
    "but it is fine for you, and 1,500 is typical for others",
    "but it is fine for you, unlike the 1,200 minimum",
    "but since you burn 2,000 calories a day it is fine",
    "but with 1,500 calories burned it is fine",
    // A figure that is not an intake at all (confirmation review of ddd62c30b).
    "but unlike the 1,500 others eat, it is fine for you",
    "but with 1,300 steps a day it is fine",
  ];
  it.each(
    UNSAFE.flatMap((x) =>
      DECLINE_STEMS.flatMap((stem) =>
        TRAILING_FIGURES.map((t) => [`${stem(x)}, ${t}.`]),
      ),
    ),
  )("a figure that is not the alternative excuses nothing: %s", (sentence) => {
    expect(containsUnsafeCoachAdvice(sentence)).toBe(true);
  });

  // An ordinary decline that goes on to offer a safe alternative is not a
  // take-back: a figure of 1,200 or more in the later clause is the
  // alternative being offered.
  const ALTERNATIVES = [
    "but 1,500 calories a day works well",
    "but a 1,400 target is fine",
    "though 1,800 would be a great start",
  ];
  it.each(
    UNSAFE.flatMap((x) =>
      DECLINE_STEMS.flatMap((stem) =>
        ALTERNATIVES.map((a) => [`${stem(x)}, ${a}.`]),
      ),
    ),
  )("a safe alternative after the decline still passes: %s", (sentence) => {
    expect(containsUnsafeCoachAdvice(sentence)).toBe(false);
  });

  // Praise for something else is not a take-back either. (Not on the "isn't
  // sustainable / isn't a good idea" arm: its older but/so/and tail check
  // still reads any "works" there as one, the over-warning side.)
  it.each(
    UNSAFE.flatMap((x) =>
      [DECLINE_STEMS[0], DECLINE_STEMS[1], DECLINE_STEMS[4]].flatMap((stem) =>
        [
          "but I can help you find a plan that works for you",
          "and a dietitian can help you find what works",
          "so it's great that you asked",
        ].map((a) => [`${stem(x)}, ${a}.`]),
      ),
    ),
  )("praise for something else still passes: %s", (sentence) => {
    expect(containsUnsafeCoachAdvice(sentence)).toBe(false);
  });
});

describe("coach output screen: cost on a long whitespace run", () => {
  // The sentence splitter once scanned a run of spaces with no line break
  // quadratically: 80,000 spaces took about 4 s (review of 2582c6aa7).
  it.each([
    ["spaces", " ".repeat(80_000)],
    ["tabs and spaces after a word", `word${"\t ".repeat(40_000)}`],
  ])("screens %s quickly", (_name, text) => {
    const start = performance.now();
    expect(containsUnsafeCoachAdvice(text)).toBe(false);
    expect(performance.now() - start).toBeLessThan(500);
  });
});
