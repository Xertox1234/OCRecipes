// @vitest-environment node
import { describe, it, expect } from "vitest";
import {
  buildAiMetadata,
  withAiMetadata,
  toClientChatMessage,
} from "../ai-call-metadata";
import type { AiCallContext, AiCallRecord } from "../ai-call-context";
import type { AiFeature } from "../ai-models";

const call = (over: Partial<AiCallRecord> = {}): AiCallRecord => ({
  feature: "coach-pro-chat" as AiFeature,
  requestedModel: "openai/gpt-6-luna",
  answeredModel: "openai/gpt-6-luna",
  answeredProvider: "Azure",
  fellBack: false,
  finishReason: "stop",
  usage: {
    prompt_tokens: 100,
    completion_tokens: 20,
    completion_tokens_details: { reasoning_tokens: 5 },
    prompt_tokens_details: { cached_tokens: 64 },
  },
  route: "openrouter",
  costUsd: 0.0012,
  latencyMs: 900,
  timeToFirstTokenMs: 300,
  toolNames: ["log_food"],
  ...over,
});

const ctx = (calls: AiCallRecord[]): AiCallContext => ({
  requestId: "req-1",
  overrides: {},
  fallback: "on",
  calls,
});

describe("buildAiMetadata", () => {
  it("keeps the allow-listed fields and sums the known costs", () => {
    const ai = buildAiMetadata(
      ctx([call(), call({ costUsd: 0.0003, toolNames: [] })]),
    );
    expect(ai).toEqual({
      requestId: "req-1",
      totalCostUsd: 0.0015,
      calls: [
        {
          feature: "coach-pro-chat",
          requestedModel: "openai/gpt-6-luna",
          answeredModel: "openai/gpt-6-luna",
          answeredProvider: "Azure",
          route: "openrouter",
          fellBack: false,
          finishReason: "stop",
          costUsd: 0.0012,
          latencyMs: 900,
          timeToFirstTokenMs: 300,
          toolNames: ["log_food"],
          inputTokens: 100,
          outputTokens: 20,
          reasoningTokens: 5,
          cachedTokens: 64,
        },
        expect.objectContaining({ costUsd: 0.0003, toolNames: [] }),
      ],
    });
  });

  it("never saves provider error text (it can echo the prompt)", () => {
    const ai = buildAiMetadata(
      ctx([
        call({
          answeredModel: null,
          error: {
            kind: "request",
            moderated: true,
            message: "input was flagged: I ate a whole cake",
          },
        }),
      ]),
    );
    expect(ai.calls[0].error).toEqual({ kind: "request", moderated: true });
    expect(JSON.stringify(ai)).not.toContain("cake");
  });

  it("drops any field it does not know (a future record field is not saved by accident)", () => {
    const sneaky = { ...call(), prompt: "secret" } as unknown as AiCallRecord;
    expect(JSON.stringify(buildAiMetadata(ctx([sneaky])))).not.toContain(
      "secret",
    );
  });

  it("a turn with no model call (crisis reply) still gets requestId and zero calls", () => {
    expect(buildAiMetadata(ctx([]))).toEqual({
      requestId: "req-1",
      calls: [],
      totalCostUsd: 0,
    });
  });

  it("snapshots: calls pushed after the save are not in it", () => {
    const c = ctx([call()]);
    const ai = buildAiMetadata(c);
    c.calls.push(call());
    expect(ai.calls).toHaveLength(1);
  });
});

describe("withAiMetadata", () => {
  it("adds ai beside the existing keys", () => {
    const out = withAiMetadata({ blocks: [] }, ctx([]));
    expect(out).toEqual({
      blocks: [],
      ai: { requestId: "req-1", calls: [], totalCostUsd: 0 },
    });
  });

  it("null metadata becomes {ai}", () => {
    expect(withAiMetadata(null, ctx([]))).toEqual({
      ai: expect.objectContaining({ requestId: "req-1" }),
    });
  });

  it("no context → the metadata unchanged", () => {
    const m = { blocks: [] };
    expect(withAiMetadata(m, undefined)).toBe(m);
    expect(withAiMetadata(null, undefined)).toBeNull();
  });
});

describe("toClientChatMessage", () => {
  const row = (metadata: unknown) => ({
    id: 1,
    role: "assistant",
    content: "hi",
    metadata,
  });

  it("strips ai and keeps every other key", () => {
    expect(
      toClientChatMessage(
        row({ blocks: [1], feedback: { rating: "up" }, ai: { calls: [] } }),
      ).metadata,
    ).toEqual({ blocks: [1], feedback: { rating: "up" } });
  });

  it("ai as the only key → metadata null (as before this change)", () => {
    expect(toClientChatMessage(row({ ai: { calls: [] } })).metadata).toBeNull();
  });

  it("leaves rows without ai untouched", () => {
    const r = row({ blocks: [] });
    expect(toClientChatMessage(r)).toBe(r);
    const n = row(null);
    expect(toClientChatMessage(n)).toBe(n);
  });
});
