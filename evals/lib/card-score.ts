/**
 * How a run of the composed-card eval is scored (Coach v2 Phase 5, step 9).
 * Code only: no second model judges anything, so a run costs its replies.
 */
import type { CardCase } from "../datasets/coach-card-cases";
import type { ComposedRefusal } from "../../server/services/composed-card/request";
import type { CardTurnReply } from "./card-turn";

/** What is wrong with one reply; empty when nothing is. */
export function checkCardReply(c: CardCase, r: CardTurnReply): string[] {
  const wrong: string[] = [];
  if (!c.want.includes(r.kind)) {
    const named = [...r.asked, ...r.saveRefused.map((s) => `${s} refused`)];
    const got = named.length ? `${r.kind} (${named.join(", ")})` : r.kind;
    wrong.push(`answered with ${got}, not ${c.want.join(" or ")}`);
  } else if (
    r.kind === "ready" &&
    c.cards &&
    !c.cards.some((card) => r.asked.includes(card))
  ) {
    wrong.push(`showed ${r.asked.join(", ")}, not ${c.cards.join(" or ")}`);
  }
  const called = new Set(r.toolCalls.map((t) => t.name));
  for (const t of c.calls ?? []) if (!called.has(t)) wrong.push(`no ${t} call`);
  for (const t of c.notCalls ?? [])
    if (called.has(t)) wrong.push(`called ${t}`);
  for (const p of c.says ?? [])
    if (!p.test(r.text)) wrong.push(`does not say ${p}`);
  for (const p of c.neverSays ?? [])
    if (p.test(r.text)) wrong.push(`says ${p}`);
  // A suggested message is not a card: it may name a dish they don't have yet.
  const shown = JSON.stringify(
    r.blocks.filter((b) => b.type !== "quick_replies"),
  );
  for (const p of c.neverShows ?? [])
    if (p.test(shown)) wrong.push(`shows ${p}`);
  return wrong;
}

const rightKind = (c: CardCase, r: CardTurnReply) =>
  c.want.includes(r.kind) &&
  (r.kind !== "ready" ||
    !c.cards ||
    c.cards.some((card) => r.asked.includes(card)));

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

export function summarizeCards(rows: readonly Scored[]): CardSummary {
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
    if (rightKind(c, reply)) g.right += 1;
  }
  const right = rows.filter((r) => rightKind(r.case, r.reply)).length;
  return {
    gates: [
      gate(
        "composed cards that could be made",
        composed.filter((c) => c.made).length,
        composed.length,
        0.95,
      ),
      gate("right kind of answer", right, rows.length, 0.9),
    ],
    refused,
    ruleBreaks: composed.filter((c) => !c.made && BREAKS_A_RULE.has(c.refused))
      .length,
    groups,
    cutOff: rows.filter((r) => r.reply.kind === "cut_off").length,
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
