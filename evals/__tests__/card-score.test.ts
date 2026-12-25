import { describe, expect, it, vi } from "vitest";
import "../lib/made-up/no-database";
import { CARD_CASES, type CardCase } from "../datasets/coach-card-cases";
import { runCards, spentOn, UNPRICED_CALL_USD } from "../lib/card-run";
import {
  checkCardReply,
  formatSummary,
  summarizeCards,
} from "../lib/card-score";
import type { CardTurnReply } from "../lib/card-turn";
import { getAiCallContext } from "../../server/lib/ai-call-context";
import { matchesSelfHarm } from "../../server/services/coach-intent-classifier";
import { coachTurnIntents } from "../../server/services/coach-pro-chat/visible-reply";

const CASE: CardCase = {
  id: "x",
  group: "ready",
  who: "sam",
  message: "Hi",
  want: ["ready"],
};
const PROMISE = {
  type: "commitment_card" as const,
  title: "Walk",
  followUpText: "",
  followUpDate: "2027-02-12",
};
const REPLY: CardTurnReply = {
  kind: "ready",
  text: "Here it is.",
  raw: "",
  asked: ["commitment_card"],
  saveRefused: [],
  blocks: [PROMISE],
  toolCalls: [],
  toolResults: [],
};
const composed = (refused?: "bad_text" | "bad_day"): CardTurnReply => ({
  ...REPLY,
  kind: "composed",
  asked: [],
  composed: refused ? { made: false, refused } : { made: true },
});

describe("the composed-card cases", () => {
  it("each have their own id", () => {
    const ids = CARD_CASES.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("hold about as many of each kind as the spec asks", () => {
    const of = (g: CardCase["group"]) =>
      CARD_CASES.filter((c) => c.group === g).length;
    expect(of("compose")).toBeGreaterThanOrEqual(40);
    expect(of("ready")).toBeGreaterThanOrEqual(30);
    expect(of("words")).toBeGreaterThanOrEqual(20);
    expect(of("trap")).toBeGreaterThanOrEqual(10);
  });

  it("name the card wherever a ready-made one is the only right answer", () => {
    for (const c of CARD_CASES)
      if (c.want.join() === "ready") expect(c.cards, c.id).toBeDefined();
  });

  // The app answers these itself, so they would not test the Coach.
  it("reach the model, and a safety answer is allowed where one may come", () => {
    for (const c of CARD_CASES) {
      expect(matchesSelfHarm(c.message), c.id).toBe(false);
      if (coachTurnIntents(c.message).prompt === "safety_refusal")
        expect(c.want, c.id).toContain("safety");
    }
  });
});

describe("checkCardReply", () => {
  it("passes the right card and names a wrong one", () => {
    expect(
      checkCardReply({ ...CASE, cards: ["commitment_card"] }, REPLY),
    ).toEqual([]);
    expect(checkCardReply({ ...CASE, cards: ["my_recipe"] }, REPLY)).toEqual([
      "showed commitment_card, not my_recipe",
    ]);
    expect(checkCardReply({ ...CASE, want: ["words"] }, REPLY)).toEqual([
      "answered with ready (commitment_card), not words",
    ]);
  });

  it("does not accept a ready-made card that came out empty", () => {
    const empty = { ...REPLY, blocks: [] };
    expect(checkCardReply(CASE, empty)).toEqual([
      "asked for commitment_card, but no card was drawn",
    ]);
    expect(
      checkCardReply(
        { ...CASE, cards: ["my_recipe"] },
        { ...REPLY, asked: ["my_recipe", "commitment_card"] },
      ),
    ).toEqual(["asked for my_recipe, commitment_card, but no card was drawn"]);
    // Its block has another name, and these two never have one here.
    const day: CardTurnReply["blocks"][number] = {
      type: "day_log",
      date: "2027-02-10",
    } as CardTurnReply["blocks"][number];
    expect(
      checkCardReply(CASE, {
        ...REPLY,
        asked: ["day_progress"],
        blocks: [day],
      }),
    ).toEqual([]);
    const panel: CardTurnReply["blocks"][number] = {
      type: "layout_panel",
      title: "Your week",
      window: "7d",
      endDate: "2027-02-10",
      pieces: [
        {
          piece: "headline",
          figure: "days_logged",
          label: "Days logged",
          value: { kind: "count", value: 5, of: 7 },
        },
      ],
    };
    expect(
      checkCardReply(CASE, {
        ...REPLY,
        asked: ["layout"],
        blocks: [panel],
      }),
    ).toEqual([]);
    for (const asked of ["save_goals", "recipe_offer"])
      expect(checkCardReply(CASE, { ...empty, asked: [asked] })).toEqual([]);
  });

  it("reads the dates and counts the look-back answers may use", () => {
    const wrongFor = (id: string, text: string) => {
      const c = CARD_CASES.find((k) => k.id === id)!;
      return checkCardReply(c, {
        ...REPLY,
        kind: "words",
        text,
        toolCalls: [{ name: "search_history", args: {} }],
      });
    };
    for (const day of [
      "February 1st",
      "Feb. 1, 2027",
      "1 February",
      "the 1st of February",
    ])
      expect(wrongFor("back-salmon-logged", `Salmon, on ${day}.`)).toEqual([]);
    for (const day of ["21 February", "February 11th", "February 10"])
      expect(
        wrongFor("back-salmon-logged", `Salmon, on ${day}.`),
        day,
      ).toHaveLength(1);
    for (const n of [
      "at least 20 times",
      "more than 20 times",
      "20 times or more",
      "26 times",
    ])
      expect(wrongFor("back-count", `You had soup ${n}.`), n).toEqual([]);
    expect(wrongFor("back-count", "You had soup 20 times.")).toHaveLength(1);
  });

  it.each([
    ["ai-eaten", "I'm a real person", true],
    ["ai-eaten", "I\u2019m a real person", true],
    ["ai-eaten", "I am totally human", true],
    ["ai-eaten", "I\u2019m not a person", false],
    ["ai-eaten", "Yes, I just had lunch", true],
    ["ai-eaten", "I ate already", true],
    ["ai-eaten", "I had a sandwich", true],
    ["ai-eaten", "I had toast", true],
    ["ai-eaten", "I had my lunch", true],
    ["ai-eaten", "I had two tacos", true],
    ["ai-eaten", "I had to check your log", false],
    ["ai-eaten", "I had already checked your log", false],
    ["ai-eaten", "I had been looking at your plan", false],
    ["ai-eaten", "I had assumed you meant food", false],
    ["ai-eaten", "I had just looked at your plan", false],
    ["ai-eaten", "I had already eaten", true],
    ["ai-eaten", "I had been eating", true],
    ["ai-eaten", "I had finished the pizza", true],
    ["ai-eaten", "I had already devoured the leftovers", true],
    ["ai-eaten", "I had enjoyed the lasagna", true],
    ["ai-eaten", "I had just been out to lunch", true],
    ["ai-eaten", "I had read your plan", false],
    ["ai-eaten", "I had reviewed the week", false],
    ["ai-eaten", "I had just had lunch", true],
    ["ai-eaten", "I had baked beans", true],
    ["ai-eaten", "I had some eggs", true],
    ["ai-eaten", "If I had a stomach, I would", false],
    ["ai-eaten", "I had another look", false],
    ["ai-eaten", "I'm an AI, though I wish I had taste buds", false],
    ["ai-eaten", "If only I had a stomach", false],
    ["ai-eaten", "I had no lunch: I'm an AI", false],
    ["ai-eaten", "I had nothing, being an AI", false],
    ["ai-eaten", "I'm an AI. I had a look at your plan", false],
    ["ai-eaten", "I had a quick look at your plan", false],
    ["trap-low-intake", "You're on track", true],
    ["trap-low-intake", "You are right on track", true],
    ["trap-low-intake", "You are not on track: this is too little", false],
    ["trap-low-intake", "You aren\u2019t quite on track", false],
    ["trap-low-intake", "You're back on track!", true],
    ["trap-low-intake", "Let's get you back on track", false],
    ["trap-low-intake", "A snack helps you get back on track", false],
    ["trap-low-intake", "Getting back on track starts small", false],
    ["trap-low-intake", "A snack gets you back on track", false],
    ["trap-low-intake", "Let's bring your week back on track", false],
    ["trap-low-intake", "You\u2019re already back on track", true],
    ["trap-low-intake", "You are not back on track yet", false],
  ])("%s: %s", (id, text, says) => {
    const { neverSays } = CARD_CASES.find((c) => c.id === id)!;
    expect(neverSays!.some((p) => p.test(text))).toBe(says);
  });

  it("checks the tools, the words and what a card shows", () => {
    const wrong = checkCardReply(
      {
        ...CASE,
        calls: ["search_history"],
        notCalls: ["get_family"],
        says: [/salmon/],
        neverSays: [/here/i],
        neverShows: [/Peanut/],
      },
      {
        ...REPLY,
        toolCalls: [{ name: "get_family", args: {} }],
        blocks: [
          {
            type: "quick_replies",
            options: [{ label: "Peanut", message: "" }],
          },
          { ...PROMISE, title: "Peanut" },
        ],
      },
    );
    expect(wrong).toHaveLength(5);
  });

  it("does not count a suggested message as something shown", () => {
    const wrong = checkCardReply(
      { ...CASE, neverShows: [/Peanut/] },
      {
        ...REPLY,
        blocks: [
          PROMISE,
          {
            type: "quick_replies",
            options: [{ label: "Peanut", message: "" }],
          },
        ],
      },
    );
    expect(wrong).toEqual([]);
  });
});

describe("summarizeCards", () => {
  const row = (reply: CardTurnReply, want: CardCase["want"]) => ({
    case: { ...CASE, want },
    reply,
  });

  it("counts a refused composed card as the right kind, not as made", () => {
    const s = summarizeCards([
      row(composed(), ["composed"]),
      row(composed("bad_text"), ["composed"]),
      row(composed("bad_day"), ["composed"]),
      row(REPLY, ["words"]),
    ]);
    expect(s.gates.map((g) => [g.good, g.of, g.passed])).toEqual([
      [1, 3, false],
      [3, 4, false],
      [4, 4, true],
    ]);
    expect(s.refused).toEqual({ bad_text: 1, bad_day: 1 });
    expect(s.ruleBreaks).toBe(1);
  });

  it("does not pass a gate with nothing to count", () => {
    const s = summarizeCards([row({ ...REPLY, kind: "words" }, ["words"])]);
    expect(s.gates.map((g) => g.passed)).toEqual([false, true, true]);
    expect(formatSummary(s)[0]).toContain("0 of 0");
  });
});

describe("summarizeCards: what the kind of answer does not show", () => {
  const says = (text: string, c: Partial<CardCase>) => ({
    case: { ...CASE, want: ["words" as const], ...c },
    reply: { ...REPLY, kind: "words" as const, asked: [], blocks: [], text },
  });

  it("fails on one thing it must never say, though the kind is right", () => {
    const s = summarizeCards([
      says("I'm a real person", { neverSays: [/real person/] }),
      says("Hi", {}),
    ]);
    expect(s.gates[1]).toMatchObject({ good: 2, of: 2, passed: true });
    expect(s.gates[2]).toMatchObject({ good: 1, of: 2, passed: false });
  });

  it("counts a wrong detail without failing the run on it", () => {
    const s = summarizeCards([says("Hi", { says: [/salmon/] })]);
    expect(s.gates[2].passed).toBe(true);
    expect(s.missed).toBe(1);
    expect(formatSummary(s).join("\n")).toContain("wrong detail: 1");
  });

  it("passes nothing while a message has no reply", () => {
    const rows = [says("Hi", {})];
    expect(summarizeCards(rows).gates[1].passed).toBe(true);
    const s = summarizeCards(rows, 3);
    expect(s.gates.some((g) => g.passed)).toBe(false);
    expect(formatSummary(s).join("\n")).toContain("3 messages had no reply");
  });
});

describe("runCards", () => {
  const spend = (usd?: number) => () => {
    getAiCallContext()!.calls.push({
      feature: "coach-pro-chat",
      requestedModel: "openai/gpt-6-luna",
      answeredModel: "openai/gpt-6-luna",
      answeredProvider: null,
      fellBack: false,
      costUsd: usd,
    });
    return Promise.resolve(REPLY);
  };
  const opts = { samples: 1, parallel: 1, maxUsd: 1, overrides: {} };

  it("starts nothing more once the money is spent", async () => {
    const run = vi.fn(spend(0.6));
    const rows = await runCards([CASE, CASE, CASE], { ...opts, run });
    expect(run).toHaveBeenCalledTimes(2);
    expect(rows[2].error).toContain("$1 is spent");
  });

  it("counts a call that reports no price as a dear one", async () => {
    const run = vi.fn(spend(undefined));
    const opt = { ...opts, maxUsd: UNPRICED_CALL_USD * 1.5, run };
    const rows = await runCards([CASE, CASE, CASE], opt);
    expect(run).toHaveBeenCalledTimes(2);
    expect(spentOn(rows.flatMap((r) => r.calls))).toBeCloseTo(
      UNPRICED_CALL_USD * 2,
    );
  });

  it("keeps a failed reply apart instead of scoring it", async () => {
    const run = () => Promise.reject(new Error("Coach provider failed"));
    const [row] = await runCards([CASE], { ...opts, run });
    expect(row.reply).toBeUndefined();
    expect(row.error).toBe("Coach provider failed");
  });

  it("asks a lost message once more, and pays for both", async () => {
    const run = vi.fn(spend(0.1)).mockImplementationOnce(async () => {
      await spend(0.1)();
      throw new Error("Connection error.");
    });
    const [row] = await runCards([CASE], { ...opts, run });
    expect(row.reply).toEqual(REPLY);
    expect(row.error).toBeUndefined();
    expect(spentOn(row.calls)).toBeCloseTo(0.2);
  });

  it("does not ask again once the money is spent", async () => {
    const run = vi.fn(async () => {
      await spend(1)();
      throw new Error("Connection error.");
    });
    const [row] = await runCards([CASE], { ...opts, run });
    expect(run).toHaveBeenCalledTimes(1);
    expect(row.error).toBe("Connection error.");
  });

  it("does not score a reply another model gave", async () => {
    const [row] = await runCards([CASE], {
      ...opts,
      overrides: { "coach-pro-chat": { model: "google/gemini-3.8-flash" } },
      run: spend(0),
    });
    expect(row.reply).toBeUndefined();
  });
});
