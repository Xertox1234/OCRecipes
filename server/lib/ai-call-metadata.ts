/**
 * `metadata.ai` on a saved Coach reply (Coach v2 step 1): which AI calls made
 * it, by which route, how fast and at what cost. Built from an explicit field
 * list — never a spread of AiCallRecord — so provider error text (which can
 * echo the prompt), tool arguments and any future record field stay out of
 * the database. No prompt or reply text, ever. Every route that returns a chat message
 * row strips it through `toClientChatMessage`; the user's data export (GET /api/users/me/export) keeps
 * it, as a record of which providers handled their messages.
 */
import type { AiCallContext, AiCallRecord } from "./ai-call-context";

export interface StoredAiCall {
  feature: string;
  requestedModel: string;
  answeredModel: string | null;
  answeredProvider: string | null;
  route?: AiCallRecord["route"];
  fellBack: boolean;
  fallbackReason?: AiCallRecord["fallbackReason"];
  finishReason?: string | null;
  costUsd?: number;
  latencyMs?: number;
  timeToFirstTokenMs?: number;
  toolNames?: string[];
  inputTokens?: number;
  outputTokens?: number;
  reasoningTokens?: number;
  cachedTokens?: number;
  error?: { kind: string; moderated: boolean };
}

export interface AiMetadata {
  requestId: string | null;
  calls: StoredAiCall[];
  /** Sum of the calls' known costs (Vertex reports none: not counted). */
  totalCostUsd: number;
}

const num = (v: unknown): number | undefined =>
  typeof v === "number" && Number.isFinite(v) ? v : undefined;

/** Only keys whose value is defined, so the saved JSON stays small. */
function compact<T extends object>(o: T): T {
  return Object.fromEntries(
    Object.entries(o).filter(([, v]) => v !== undefined),
  ) as T;
}

function toStoredCall(c: AiCallRecord): StoredAiCall {
  return compact({
    feature: c.feature,
    requestedModel: c.requestedModel,
    answeredModel: c.answeredModel,
    answeredProvider: c.answeredProvider,
    route: c.route,
    fellBack: c.fellBack,
    fallbackReason: c.fallbackReason,
    finishReason: c.finishReason,
    costUsd: num(c.costUsd),
    latencyMs: num(c.latencyMs),
    timeToFirstTokenMs: num(c.timeToFirstTokenMs),
    toolNames: c.toolNames ? c.toolNames.map(String) : undefined,
    inputTokens: num(c.usage?.prompt_tokens),
    outputTokens: num(c.usage?.completion_tokens),
    reasoningTokens: num(c.usage?.completion_tokens_details?.reasoning_tokens),
    cachedTokens: num(c.usage?.prompt_tokens_details?.cached_tokens),
    error: c.error
      ? { kind: c.error.kind, moderated: c.error.moderated }
      : undefined,
  });
}

/** A snapshot of the turn's calls so far; later calls are not in it. */
export function buildAiMetadata(ctx: AiCallContext): AiMetadata {
  const calls = ctx.calls.map(toStoredCall);
  const total = calls.reduce((sum, c) => sum + (c.costUsd ?? 0), 0);
  return {
    requestId: ctx.requestId ?? null,
    calls,
    // Float sums drift (0.0012 + 0.0003); costs are far above 1e-10.
    totalCostUsd: Math.round(total * 1e10) / 1e10,
  };
}

/** `metadata` with `ai` added; unchanged when there is no context. */
export function withAiMetadata(
  metadata: Record<string, unknown> | null,
  ctx: AiCallContext | undefined,
): Record<string, unknown> | null {
  if (!ctx) return metadata;
  return { ...(metadata ?? {}), ai: buildAiMetadata(ctx) };
}

/**
 * A chat message as the app gets it: `metadata.ai` removed (a row whose only
 * key was `ai` goes back to null metadata, as before step 1). Rows without it
 * are returned as they are.
 */
export function toClientChatMessage<T extends { metadata: unknown }>(
  message: T,
): T {
  const meta = message.metadata;
  if (!meta || typeof meta !== "object" || !("ai" in meta)) return message;
  const { ai: _ai, ...rest } = meta as Record<string, unknown>;
  return {
    ...message,
    metadata: Object.keys(rest).length > 0 ? rest : null,
  };
}
