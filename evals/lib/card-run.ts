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

export const spentOn = (calls: readonly AiCallRecord[]) =>
  calls.reduce((sum, c) => sum + (c.costUsd ?? 0), 0);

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
  const one = async (c: CardCase, sample: number): Promise<CardRow> => {
    const calls: AiCallRecord[] = [];
    const row: CardRow = { case: c, sample, calls };
    if (spent >= opts.maxUsd) {
      row.error = `not run: $${opts.maxUsd} is spent`;
      return row;
    }
    try {
      const reply = await withAiCallContext(
        { overrides: opts.overrides, fallback: "off", calls },
        () => opts.run(c),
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
    spent += spentOn(calls);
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
