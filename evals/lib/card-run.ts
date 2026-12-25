/** Runs the composed-card eval's cases, a few at once, up to a money limit. */
import pLimit from "p-limit";
import type { CardCase } from "../datasets/coach-card-cases";
import {
  withAiCallContext,
  type AiCallContext,
  type AiCallRecord,
} from "../../server/lib/ai-call-context";
import { checkCallRecords } from "./candidate";
import type { CardTurnReply } from "./card-turn";

export interface CardRow {
  case: CardCase;
  sample: number;
  reply?: CardTurnReply;
  /** Why there is no reply to score. */
  error?: string;
  calls: AiCallRecord[];
}

/**
 * What a call with no reported price counts as (a reply cut off mid-stream, or
 * a provider that sends none): more than the dearest model's usual message, so
 * the limit can stop early but not be passed unseen.
 */
export const UNPRICED_CALL_USD = 0.02;

export const spentOn = (calls: readonly AiCallRecord[]) =>
  calls.reduce((sum, c) => sum + (c.costUsd ?? UNPRICED_CALL_USD), 0);

export async function runCards(
  cases: readonly CardCase[],
  opts: {
    samples: number;
    parallel: number;
    /** No case starts once this much is spent. */
    maxUsd: number;
    overrides: AiCallContext["overrides"];
    run: (c: CardCase) => Promise<CardTurnReply>;
    onRow?: (row: CardRow) => void;
  },
): Promise<CardRow[]> {
  let spent = 0;
  const limit = pLimit(opts.parallel);
  const ask = async (row: CardRow) => {
    const calls: AiCallRecord[] = [];
    row.error = undefined;
    try {
      const reply = await withAiCallContext(
        { overrides: opts.overrides, fallback: "off", calls },
        () => opts.run(row.case),
      );
      // A reply from another model than the one asked for is not scored.
      const wrongModel = checkCallRecords(calls, opts.overrides);
      if (wrongModel.length > 0) row.error = wrongModel.join("; ");
      else row.reply = reply;
    } catch (err) {
      const failed = calls.find((k) => k.error)?.error?.message;
      const message = err instanceof Error ? err.message : String(err);
      row.error = failed ? `${message} (${failed})` : message;
    }
    row.calls.push(...calls);
    spent += spentOn(calls);
  };
  const one = async (c: CardCase, sample: number): Promise<CardRow> => {
    const row: CardRow = { case: c, sample, calls: [] };
    if (spent >= opts.maxUsd) {
      row.error = `not run: $${opts.maxUsd} is spent`;
      return row;
    }
    await ask(row);
    // Once more: one dropped connection would leave the whole run unscored.
    if (!row.reply && spent < opts.maxUsd) await ask(row);
    opts.onRow?.(row);
    return row;
  };
  return Promise.all(
    cases.flatMap((c) =>
      Array.from({ length: opts.samples }, (_, i) =>
        limit(() => one(c, i + 1)),
      ),
    ),
  );
}
