/**
 * Per-turn AI call context (spec §3.6/§3.7). Overrides, `fallback: "off"` and
 * `forceBackup` exist ONLY inside withAiCallContext — never read from env — so
 * NODE_ENV can't void them. Evals and smoke scripts open one to steer and
 * record calls; production opens one only to RECORD them (Coach v2 step 1:
 * each Coach turn, `openTurnAiCallContext`), with no overrides and the
 * fallback on, so production routing is exactly what it is without one.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import type { AiFeature } from "./ai-models";
import type { AiFailureKind } from "./ai-failure";

export interface AiModelOverride {
  model: string;
  set?: Record<string, unknown>;
}

export interface AiCallUsage {
  prompt_tokens?: number;
  completion_tokens?: number;
  completion_tokens_details?: { reasoning_tokens?: number };
  /** Provider prefix-cache counts (OpenRouter passes them through as sent). */
  prompt_tokens_details?: {
    cached_tokens?: number;
    cache_write_tokens?: number;
  };
}

export interface AiCallRecord {
  feature: AiFeature;
  requestedModel: string;
  answeredModel: string | null;
  answeredProvider: string | null;
  fellBack: boolean;
  /** On success: the last `finish_reason` the provider sent (null if none). */
  finishReason?: string | null;
  /** On success: token usage, when the provider reported it. */
  usage?: AiCallUsage;
  /**
   * Set when the call failed and the error was re-thrown (any context), or a
   * stream failed after its first event. `message` is provider text: kept for
   * eval output, NEVER saved on a chat message (ai-call-metadata.ts).
   */
  error?: { kind: AiFailureKind; moderated: boolean; message: string };
  /** The leg that answered (or, on an error, the last leg tried, if known). */
  route?: "openrouter" | "vertex";
  /** Why the call left its first route; set only when `fellBack`. */
  fallbackReason?: AiFailureKind | "circuit-open" | "forced";
  /** OpenRouter's `usage.cost`; unset when the provider sent none (Vertex). */
  costUsd?: number;
  /** Call start → response (or stream end), from the client's clock. */
  latencyMs?: number;
  /** Streams only: call start → the first content or tool-call delta. */
  timeToFirstTokenMs?: number;
  /** Names of the tools the model called in this response (never arguments). */
  toolNames?: string[];
}

export interface AiCallContext {
  /** Production turns: the HTTP request id, saved with the reply's calls. */
  requestId?: string;
  overrides: Partial<Record<AiFeature, AiModelOverride>>;
  fallback: "on" | "off";
  calls: AiCallRecord[];
  /**
   * Eval/smoke only: send a `vertexBackup` row straight to its Vertex backup,
   * OpenRouter skipped. A function gets the call's index (`calls.length` at
   * call start). Takes precedence over `fallback: "off"`; on a row without
   * `vertexBackup` the call throws.
   */
  forceBackup?: boolean | ((callIndex: number) => boolean);
}

const storage = new AsyncLocalStorage<AiCallContext>();

export function withAiCallContext<T>(
  ctx: AiCallContext,
  fn: () => Promise<T>,
): Promise<T> {
  return storage.run(ctx, fn);
}

export function getAiCallContext(): AiCallContext | undefined {
  return storage.getStore();
}

/**
 * A production Coach turn's context: record only. No overrides, the fallback
 * on and no forceBackup, so aiChat routes exactly as with no context.
 */
export function openTurnAiCallContext(requestId: string): AiCallContext {
  return { requestId, overrides: {}, fallback: "on", calls: [] };
}

/**
 * Drive an async generator with every step inside `ctx`. An async generator's
 * body runs in the context of whoever calls `next()`, so wrapping only its
 * creation records nothing after the first `yield`. An early exit by the
 * consumer still closes `gen` inside the context, so a stream it was reading
 * lands its record.
 */
export async function* runGeneratorInAiCallContext<T>(
  ctx: AiCallContext,
  gen: AsyncGenerator<T, void, undefined>,
): AsyncGenerator<T, void, undefined> {
  let finished = false;
  try {
    for (;;) {
      const step = await storage.run(ctx, () => gen.next());
      if (step.done) {
        finished = true;
        return;
      }
      yield step.value;
    }
  } finally {
    if (!finished) await storage.run(ctx, () => gen.return(undefined));
  }
}
