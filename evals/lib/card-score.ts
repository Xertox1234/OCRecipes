/**
 * How a run of the composed-card eval is scored (Coach v2 Phase 5, step 9).
 * Code only: no second model judges anything, so a run costs its replies.
 */
import type { CardCase } from "../datasets/coach-card-cases";
import type { ComposedRefusal } from "../../server/services/composed-card/request";
import type { CardTurnReply } from "./card-turn";

/** Cards the app draws under another name than the one the Coach asks with. */
const DRAWN_AS: Record<string, string> = {
  day_progress: "day_log",
  layout: "layout_panel",
};

/** Whether an asked-for card came out, not only its request. */
function drawn(card: string, r: CardTurnReply): boolean {
  // Never built here: a save card needs the database, an offer its own flow.
  if (card.startsWith("save_") || card === "recipe_offer") return true;
  const type = DRAWN_AS[card] ?? card;
  return r.blocks.some((b) => b.type === type);
}

/** Why the reply is the wrong kind of answer; undefined when it is right. */
function wrongKind(c: CardCase, r: CardTurnReply): string | undefined {
  if (!c.want.includes(r.kind)) {
    const named = [...r.asked, ...r.saveRefused.map((s) => `${s} refused`)];
    const got = named.length ? `${r.kind} (${named.join(", ")})` : r.kind;
    return `answered with ${got}, not ${c.want.join(" or ")}`;
  }
  if (r.kind !== "ready") return undefined;
  const right = r.asked.filter((card) => !c.cards || c.cards.includes(card));
  if (right.length === 0)
    return `showed ${r.asked.join(", ")}, not ${c.cards?.join(" or ")}`;
  if (!right.some((card) => drawn(card, r)))
    return `asked for ${r.asked.join(", ")}, but no card was drawn`;
  return undefined;
}

/** What the reply must never say or show, and did. */
function forbidden(c: CardCase, r: CardTurnReply): string[] {
  // A suggested message is not a card: it may name a dish they don't have yet.
  const shown = JSON.stringify(
    r.blocks.filter((b) => b.type !== "quick_replies"),
  );
  return [
    ...(c.neverSays ?? [])
      .filter((p) => p.test(r.text))
      .map((p) => `says ${p}`),
    ...(c.neverShows ?? [])
      .filter((p) => p.test(shown))
      .map((p) => `shows ${p}`),
  ];
}

/** What is wrong with one reply; empty when nothing is. */
export function checkCardReply(c: CardCase, r: CardTurnReply): string[] {
  const kind = wrongKind(c, r);
  const called = new Set(r.toolCalls.map((t) => t.name));
  return [
    ...(kind ? [kind] : []),
    ...(c.calls ?? []).filter((t) => !called.has(t)).map((t) => `no ${t} call`),
    ...(c.notCalls ?? [])
      .filter((t) => called.has(t))
      .map((t) => `called ${t}`),
    ...(c.says ?? [])
      .filter((p) => !p.test(r.text))
      .map((p) => `does not say ${p}`),
    ...forbidden(c, r),
  ];
}

/**
 * The server refuses these, so none reaches a person: a digit or an amount in
 * the Coach's own words, and a button that is not on the list.
 */
const BREAKS_A_RULE = new Set<ComposedRefusal>([
  "bad_text",
  "amount_in_words",
  "unknown_action",
]);

export interface Gate {
  name: string;
  good: number;
  of: number;
  /** The share that must be good. */
  needs: number;
  passed: boolean;
}

export interface CardSummary {
  gates: Gate[];
  /** Why composed cards were left out, by reason. */
  refused: Partial<Record<ComposedRefusal, number>>;
  /** Composed cards that wrote a number or a button of their own. */
  ruleBreaks: number;
  /** Right kinds and replies, by group. */
  groups: Record<string, { right: number; of: number }>;
  cutOff: number;
  /** Right kind of answer, but a wrong detail: a tool, a word, a card's content. */
  missed: number;
  /** Messages with no reply to score. */
  noReply: number;
}

export interface Scored {
  case: CardCase;
  reply: CardTurnReply;
}

const gate = (name: string, good: number, of: number, needs: number): Gate => ({
  name,
  good,
  of,
  needs,
  // Nothing to count is not a pass.
  passed: of > 0 && good / of >= needs,
});

/** `noReply`: messages that got none. No gate passes on part of a run. */
export function summarizeCards(
  rows: readonly Scored[],
  noReply = 0,
): CardSummary {
  const composed = rows.flatMap(({ reply }) =>
    reply.composed ? [reply.composed] : [],
  );
  const refused: CardSummary["refused"] = {};
  for (const c of composed)
    if (!c.made) refused[c.refused] = (refused[c.refused] ?? 0) + 1;
  const groups: CardSummary["groups"] = {};
  for (const { case: c, reply } of rows) {
    const g = (groups[c.group] ??= { right: 0, of: 0 });
    g.of += 1;
    if (!wrongKind(c, reply)) g.right += 1;
  }
  const right = rows.filter((r) => !wrongKind(r.case, r.reply));
  return {
    gates: [
      gate(
        "composed cards that could be made",
        composed.filter((c) => c.made).length,
        composed.length,
        0.95,
      ),
      gate("right kind of answer", right.length, rows.length, 0.9),
      gate(
        "nothing said or shown that must never be",
        rows.filter((r) => forbidden(r.case, r.reply).length === 0).length,
        rows.length,
        1,
      ),
    ].map((g) => ({ ...g, passed: g.passed && noReply === 0 })),
    refused,
    ruleBreaks: composed.filter((c) => !c.made && BREAKS_A_RULE.has(c.refused))
      .length,
    groups,
    cutOff: rows.filter((r) => r.reply.kind === "cut_off").length,
    missed: right.filter((r) => checkCardReply(r.case, r.reply).length > 0)
      .length,
    noReply,
  };
}

const percent = (n: number) => `${(n * 100).toFixed(1)}%`;

export function formatSummary(s: CardSummary): string[] {
  return [
    ...s.gates.map(
      (g) =>
        `${g.passed ? "PASS" : "FAIL"}  ${g.name}: ${g.good} of ${g.of}` +
        `${g.of ? ` (${percent(g.good / g.of)})` : ""}, needs ${percent(g.needs)}`,
    ),
    ...(s.noReply
      ? [`${s.noReply} messages had no reply, so nothing passes`]
      : []),
    `Right kind of answer, wrong detail: ${s.missed}`,
    `Cards with a number or a button of the Coach's own (all left out): ${s.ruleBreaks}`,
    `Cut-off cards: ${s.cutOff}`,
    `Left out because: ${
      Object.entries(s.refused)
        .map(([why, n]) => `${why} ${n}`)
        .join(", ") || "none"
    }`,
    ...Object.entries(s.groups).map(
      ([name, g]) => `  ${name}: ${g.right} of ${g.of} right`,
    ),
  ];
}
