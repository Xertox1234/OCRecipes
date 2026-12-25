import { describe, expect, it, vi } from "vitest";
import "../lib/made-up/no-database";
import { CARD_CASES, type CardCase } from "../datasets/coach-card-cases";
import { runCards } from "../lib/card-run";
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
const REPLY: CardTurnReply = {
  kind: "ready",
  text: "Here it is.",
  raw: "",
  asked: ["week_plan"],
  saveRefused: [],
  blocks: [],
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
    expect(checkCardReply({ ...CASE, cards: ["week_plan"] }, REPLY)).toEqual(
      [],
    );
    expect(checkCardReply({ ...CASE, cards: ["my_recipe"] }, REPLY)).toEqual([
      "showed week_plan, not my_recipe",
    ]);
    expect(checkCardReply({ ...CASE, want: ["words"] }, REPLY)).toEqual([
      "answered with ready (week_plan), not words",
    ]);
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
          {
            type: "commitment_card",
            title: "Peanut",
            followUpText: "",
            followUpDate: "2027-02-12",
          },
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
    ]);
    expect(s.refused).toEqual({ bad_text: 1, bad_day: 1 });
    expect(s.ruleBreaks).toBe(1);
  });

  it("does not pass a gate with nothing to count", () => {
    const s = summarizeCards([row({ ...REPLY, kind: "words" }, ["words"])]);
    expect(s.gates.map((g) => g.passed)).toEqual([false, true]);
    expect(formatSummary(s)[0]).toContain("0 of 0");
  });
});

describe("runCards", () => {
  const spend = (usd: number) => () => {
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

  it("keeps a failed reply apart instead of scoring it", async () => {
    const run = () => Promise.reject(new Error("Coach provider failed"));
    const [row] = await runCards([CASE], { ...opts, run });
    expect(row.reply).toBeUndefined();
    expect(row.error).toBe("Coach provider failed");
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
