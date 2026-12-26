// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import OpenAI from "openai";
import {
  createAiChat,
  fillThoughtSignatures,
  openRouterBaseUrl,
  VERTEX_BUSY_RETRY_MS,
  withAiCallContext,
} from "../ai-client";
import type { AiChatDeps, AiChatParams } from "../ai-client";
import { CircuitBreaker, InStreamError, VertexAuthError } from "../ai-failure";
import type { AiCallContext } from "../ai-call-context";
import { AI_FEATURES, VERTEX_BACKUP_REASONING_HEADROOM } from "../ai-models";
import type { AiFeature } from "../ai-models";

vi.mock("../logger", () => ({
  createServiceLogger: () => ({
    info: vi.fn(),
    warn: vi.fn(),
    debug: vi.fn(),
    error: vi.fn(),
  }),
  toError: (e: unknown) => (e instanceof Error ? e : new Error(String(e))),
}));
vi.mock("../error-reporter", () => ({ reportError: vi.fn() }));
vi.mock("../openai", () => ({
  OPENAI_TIMEOUT_FAST_MS: 15_000,
  VERTEX_BACKUP_TIMEOUT_FAST_MS: 30_000,
}));
vi.mock("../ai-models", async (importOriginal) => {
  const real = await importOriginal<typeof import("../ai-models")>();
  return {
    ...real,
    AI_FEATURES: {
      ...real.AI_FEATURES,
      // Synthetic Vertex-first row: no real row is flagged until rollout PR 2.
      "test-vertex-row": {
        model: "google/gemini-3.8-flash",
        json: true,
        vision: true,
        primary: "vertex",
        adapt: { set: { reasoning_effort: "low" } },
      },
      // Synthetic OpenRouter rows with no adapt, so the OpenRouter body is the
      // caller's params; both back up to Vertex like every real row.
      "test-row": {
        model: "openai/gpt-4o-mini",
        vertexBackup: real.VERTEX_BACKUP,
        json: true,
        vision: true,
      },
      "test-row-2": {
        model: "openai/gpt-4o",
        vertexBackup: real.VERTEX_BACKUP,
        json: true,
        vision: true,
      },
      // Synthetic vertexBackup row, Luna-shaped so the row's own adapt
      // (drop temperature) visibly does NOT reach the backup body.
      "test-backup-row": {
        model: "openai/gpt-6-luna",
        json: false,
        vision: false,
        adapt: { drop: ["temperature"], set: { reasoning_effort: "low" } },
        vertexBackup: real.VERTEX_BACKUP,
      },
    },
  };
});

const F = "test-row" as unknown as AiFeature;
const F2 = "test-row-2" as unknown as AiFeature;

const completion = (model: string, provider?: string) => ({
  id: "c1",
  object: "chat.completion",
  created: 0,
  model,
  provider,
  choices: [
    {
      index: 0,
      message: { role: "assistant", content: "hi" },
      finish_reason: "stop",
    },
  ],
  usage: {
    prompt_tokens: 1,
    completion_tokens: 1,
    total_tokens: 2,
    cost: 0.0001,
  },
});

const apiError = (status: number, message = "boom") =>
  OpenAI.APIError.generate(
    status,
    { error: { message } },
    message,
    new Headers(),
  );

function makeDeps(overrides: Partial<AiChatDeps> = {}) {
  const deps: AiChatDeps = {
    openrouter: { chat: { completions: { create: vi.fn() } } },
    vertex: { chat: { completions: { create: vi.fn() } } },
    breaker: new CircuitBreaker(),
    vertexBreaker: new CircuitBreaker(),
    logSend: vi.fn(),
    report: vi.fn(),
    log: { info: vi.fn(), warn: vi.fn() },
    sleep: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
  return deps;
}

const params = {
  messages: [{ role: "user" as const, content: "hello" }],
  temperature: 0.5,
  max_completion_tokens: 50,
};

describe("aiChat (non-streaming)", () => {
  let deps: AiChatDeps;
  beforeEach(() => {
    deps = makeDeps();
  });

  it("key set → OpenRouter with the row model, zdr, pinned host, adapted params", async () => {
    vi.mocked(deps.openrouter!.chat.completions.create).mockResolvedValue(
      completion("openai/gpt-4o-mini", "Azure"),
    );
    const aiChat = createAiChat(deps);
    const res = await aiChat(F, params);
    expect(res.model).toBe("openai/gpt-4o-mini");
    expect(deps.openrouter!.chat.completions.create).toHaveBeenCalledWith(
      {
        ...params,
        model: "openai/gpt-4o-mini",
        provider: { zdr: true, only: ["azure"] },
      },
      undefined,
    );
    expect(deps.vertex!.chat.completions.create).not.toHaveBeenCalled();
  });

  it.each([
    [apiError(503), "transport", true],
    [apiError(429), "transport", true],
    [new OpenAI.APIConnectionTimeoutError(), "transport", true],
    [apiError(402), "balance", true],
    [apiError(400, "unsupported parameter: temperature"), "config", false],
    [apiError(400, "maximum context length exceeded"), "request", false],
  ] as const)(
    "failure %# → the Vertex backup (%s)",
    async (err, kind, counts) => {
      vi.mocked(deps.openrouter!.chat.completions.create).mockRejectedValue(
        err,
      );
      vi.mocked(deps.vertex!.chat.completions.create).mockResolvedValue(
        completion("gpt-4o-mini"),
      );
      const spy = vi.spyOn(deps.breaker, "recordFailure");
      const aiChat = createAiChat(deps);
      await aiChat(F, params);
      expect(deps.vertex!.chat.completions.create).toHaveBeenCalledWith(
        expect.objectContaining({
          model: "google/gemini-3.8-flash",
          messages: params.messages,
        }),
        undefined,
      );
      expect(spy).toHaveBeenCalledTimes(counts ? 1 : 0);
      expect(deps.log.warn).toHaveBeenCalledWith(
        expect.objectContaining({
          feature: F,
          fallbackReason: kind,
        }),
        expect.any(String),
      );
    },
  );

  it("402 raises the balance alert; config 4xx raises the config alert; request 4xx raises none", async () => {
    const aiChat = createAiChat(deps);
    vi.mocked(deps.vertex!.chat.completions.create).mockResolvedValue(
      completion("gpt-4o-mini"),
    );
    const create = vi.mocked(deps.openrouter!.chat.completions.create);

    create.mockRejectedValueOnce(apiError(402));
    await aiChat(F, params);
    expect(vi.mocked(deps.report).mock.calls.at(-1)![0].message).toMatch(
      /balance exhausted/i,
    );

    create.mockRejectedValueOnce(apiError(400, "unknown model"));
    await aiChat(F, params);
    expect(vi.mocked(deps.report).mock.calls.at(-1)![0].message).toMatch(
      /AI config error: test-row/,
    );

    vi.mocked(deps.report).mockClear();
    create.mockRejectedValueOnce(apiError(400, "content_filter triggered"));
    await aiChat(F, params);
    expect(deps.report).not.toHaveBeenCalled();
  });

  it("an aborted call re-throws without fallback", async () => {
    const controller = new AbortController();
    controller.abort();
    vi.mocked(deps.openrouter!.chat.completions.create).mockRejectedValue(
      new OpenAI.APIUserAbortError(),
    );
    const aiChat = createAiChat(deps);
    await expect(
      aiChat(F, params, { signal: controller.signal }),
    ).rejects.toBeInstanceOf(OpenAI.APIUserAbortError);
    expect(deps.vertex!.chat.completions.create).not.toHaveBeenCalled();
  });

  // One row per isAbort arm: each row trips exactly one of them.
  it.each([
    ["APIUserAbortError, no signal", new OpenAI.APIUserAbortError(), false],
    [
      "aborted signal, APIConnectionError",
      new OpenAI.APIConnectionError({ message: "socket closed" }),
      true,
    ],
  ] as const)(
    "abort (%s) → re-thrown; no breaker, report or fallback",
    async (_label, err, abortSignal) => {
      const controller = new AbortController();
      if (abortSignal) controller.abort();
      vi.mocked(deps.openrouter!.chat.completions.create).mockRejectedValue(
        err,
      );
      const spy = vi.spyOn(deps.breaker, "recordFailure");
      const aiChat = createAiChat(deps);
      await expect(
        aiChat(F, params, {
          signal: abortSignal ? controller.signal : undefined,
        }),
      ).rejects.toBe(err);
      expect(spy).not.toHaveBeenCalled();
      expect(deps.report).not.toHaveBeenCalled();
      expect(deps.vertex!.chat.completions.create).not.toHaveBeenCalled();
    },
  );

  it("the backup warn log carries the original OpenRouter error", async () => {
    vi.mocked(deps.openrouter!.chat.completions.create).mockRejectedValue(
      apiError(503, "upstream unavailable"),
    );
    vi.mocked(deps.vertex!.chat.completions.create).mockResolvedValue(
      completion("gpt-4o-mini"),
    );
    const aiChat = createAiChat(deps);
    await aiChat(F, params);
    expect(deps.log.warn).toHaveBeenCalledWith(
      expect.objectContaining({
        fallbackReason: "transport",
        error: {
          status: 503,
          message: expect.stringContaining("upstream unavailable"),
        },
      }),
      expect.any(String),
    );
  });

  it("a non-string model in the response is recorded and logged as null", async () => {
    vi.mocked(deps.openrouter!.chat.completions.create).mockResolvedValue({
      ...completion("x"),
      model: undefined,
    });
    const aiChat = createAiChat(deps);
    const c: AiCallContext = { overrides: {}, fallback: "on", calls: [] };
    await withAiCallContext(c, () => aiChat(F, params));
    expect(c.calls[0].answeredModel).toBeNull();
    expect(deps.log.info).toHaveBeenCalledWith(
      expect.objectContaining({ answeredModel: null }),
      expect.any(String),
    );
  });

  it("a non-string model from the Vertex backup is recorded as null", async () => {
    vi.mocked(deps.openrouter!.chat.completions.create).mockRejectedValue(
      apiError(503),
    );
    vi.mocked(deps.vertex!.chat.completions.create).mockResolvedValue({
      ...completion("x"),
      model: 42,
    });
    const aiChat = createAiChat(deps);
    const c: AiCallContext = { overrides: {}, fallback: "on", calls: [] };
    await withAiCallContext(c, () => aiChat(F, params));
    expect(c.calls[0]).toMatchObject({ answeredModel: null, fellBack: true });
  });

  describe("config-error reports are throttled per feature", () => {
    let clock: number;
    beforeEach(() => {
      clock = 0;
      deps = makeDeps({ now: () => clock });
      vi.mocked(deps.openrouter!.chat.completions.create).mockRejectedValue(
        apiError(400, "unknown model"),
      );
      vi.mocked(deps.vertex!.chat.completions.create).mockResolvedValue(
        completion("gpt-4o-mini"),
      );
    });

    it("same feature inside the window → one report; every failure still falls back and warns", async () => {
      const aiChat = createAiChat(deps);
      await aiChat(F, params);
      clock = 9 * 60_000;
      await aiChat(F, params);
      expect(deps.report).toHaveBeenCalledTimes(1);
      expect(deps.vertex!.chat.completions.create).toHaveBeenCalledTimes(2);
      expect(deps.log.warn).toHaveBeenCalledTimes(2);
    });

    it("same feature after the window → reported again", async () => {
      const aiChat = createAiChat(deps);
      await aiChat(F, params);
      clock = 10 * 60_000;
      await aiChat(F, params);
      expect(deps.report).toHaveBeenCalledTimes(2);
    });

    it("a different feature inside the window → still reported", async () => {
      const aiChat = createAiChat(deps);
      await aiChat(F, params);
      await aiChat(F2, params);
      expect(deps.report).toHaveBeenCalledTimes(2);
    });

    it("the balance alert is not throttled", async () => {
      vi.mocked(deps.openrouter!.chat.completions.create).mockRejectedValue(
        apiError(402),
      );
      const aiChat = createAiChat(deps);
      await aiChat(F, params);
      await aiChat(F, params);
      expect(deps.report).toHaveBeenCalledTimes(2);
    });
  });

  it("an open breaker skips OpenRouter entirely", async () => {
    for (let i = 0; i < 5; i++) deps.breaker.recordFailure();
    vi.mocked(deps.vertex!.chat.completions.create).mockResolvedValue(
      completion("gpt-4o-mini"),
    );
    const aiChat = createAiChat(deps);
    await aiChat(F, params);
    expect(deps.openrouter!.chat.completions.create).not.toHaveBeenCalled();
    expect(deps.log.warn).toHaveBeenCalledWith(
      expect.objectContaining({ fallbackReason: "circuit-open" }),
      expect.any(String),
    );
  });

  it("success logs feature, requested/answered model, provider and cost", async () => {
    vi.mocked(deps.openrouter!.chat.completions.create).mockResolvedValue(
      completion("openai/gpt-4o-mini", "Azure"),
    );
    const aiChat = createAiChat(deps);
    await aiChat(F, params);
    expect(deps.log.info).toHaveBeenCalledWith(
      expect.objectContaining({
        feature: F,
        provider: "openrouter",
        requestedModel: "openai/gpt-4o-mini",
        answeredModel: "openai/gpt-4o-mini",
        answeredProvider: "Azure",
        cost: 0.0001,
      }),
      expect.any(String),
    );
  });
});

describe("aiChat inside a call context", () => {
  const ctx = (over: Partial<AiCallContext> = {}): AiCallContext => ({
    overrides: {},
    fallback: "off",
    calls: [],
    ...over,
  });

  it("applies the override model + set and records the call", async () => {
    const deps = makeDeps();
    vi.mocked(deps.openrouter!.chat.completions.create).mockResolvedValue(
      completion("openai/gpt-6-luna", "Azure"),
    );
    const aiChat = createAiChat(deps);
    const c = ctx({
      overrides: {
        [F]: {
          model: "openai/gpt-6-luna",
          set: { reasoning_effort: "low" },
        },
      },
    });
    await withAiCallContext(c, () => aiChat(F, params));
    expect(deps.openrouter!.chat.completions.create).toHaveBeenCalledWith(
      expect.objectContaining({
        model: "openai/gpt-6-luna",
        reasoning_effort: "low",
      }),
      undefined,
    );
    expect(c.calls).toEqual([
      {
        feature: F,
        requestedModel: "openai/gpt-6-luna",
        answeredModel: "openai/gpt-6-luna",
        answeredProvider: "Azure",
        fellBack: false,
        finishReason: "stop",
        usage: expect.objectContaining({ prompt_tokens: 1 }),
        route: "openrouter",
        costUsd: 0.0001,
        toolNames: [],
        latencyMs: expect.any(Number),
      },
    ]);
  });

  it("an override model with no pinned host throws before any request", async () => {
    const deps = makeDeps();
    const aiChat = createAiChat(deps);
    const c = ctx({
      overrides: {
        [F]: { model: "anthropic/claude-sonnet-4.6" },
      },
    });
    await expect(withAiCallContext(c, () => aiChat(F, params))).rejects.toThrow(
      /no pinned OpenRouter host for "anthropic\/claude-sonnet-4.6"/,
    );
    expect(deps.openrouter!.chat.completions.create).not.toHaveBeenCalled();
    expect(deps.vertex!.chat.completions.create).not.toHaveBeenCalled();
  });

  it("fallback off → an OpenRouter failure throws (no silent fallback)", async () => {
    const deps = makeDeps();
    vi.mocked(deps.openrouter!.chat.completions.create).mockRejectedValue(
      apiError(503),
    );
    const aiChat = createAiChat(deps);
    await expect(
      withAiCallContext(ctx(), () => aiChat(F, params)),
    ).rejects.toThrow();
    expect(deps.vertex!.chat.completions.create).not.toHaveBeenCalled();
  });

  it("fallback off + moderation 403 → records the failed call (moderated, request) and still rejects", async () => {
    const deps = makeDeps();
    vi.mocked(deps.openrouter!.chat.completions.create).mockRejectedValue(
      apiError(403, "This model requires moderation: input was flagged"),
    );
    const aiChat = createAiChat(deps);
    const c = ctx();
    await expect(withAiCallContext(c, () => aiChat(F, params))).rejects.toThrow(
      /requires moderation/,
    );
    expect(c.calls).toEqual([
      {
        feature: F,
        requestedModel: AI_FEATURES[F].model,
        answeredModel: null,
        answeredProvider: null,
        fellBack: false,
        route: "openrouter",
        latencyMs: expect.any(Number),
        error: {
          kind: "request",
          moderated: true,
          message: expect.stringContaining("requires moderation"),
        },
      },
    ]);
  });

  it("fallback off + 503 → records a non-moderated transport failure; message is capped", async () => {
    const deps = makeDeps();
    vi.mocked(deps.openrouter!.chat.completions.create).mockRejectedValue(
      apiError(503, "x".repeat(500)),
    );
    const aiChat = createAiChat(deps);
    const c = ctx();
    await expect(
      withAiCallContext(c, () => aiChat(F, params)),
    ).rejects.toThrow();
    expect(c.calls).toHaveLength(1);
    expect(c.calls[0].error?.kind).toBe("transport");
    expect(c.calls[0].error?.moderated).toBe(false);
    expect(c.calls[0].error?.message.length).toBeLessThanOrEqual(300);
  });

  it.each([
    [503, "upstream says: input was flagged"],
    [429, "requires moderation queue is full"],
  ])(
    "fallback off + %i mentioning moderation → transport, NOT moderated",
    async (status, message) => {
      const deps = makeDeps();
      vi.mocked(deps.openrouter!.chat.completions.create).mockRejectedValue(
        apiError(status, message),
      );
      const aiChat = createAiChat(deps);
      const c = ctx();
      await expect(
        withAiCallContext(c, () => aiChat(F, params)),
      ).rejects.toThrow();
      expect(c.calls[0].error).toMatchObject({
        kind: "transport",
        moderated: false,
      });
    },
  );

  it("fallback off + abort → no record", async () => {
    const deps = makeDeps();
    const ac = new AbortController();
    vi.mocked(deps.openrouter!.chat.completions.create).mockImplementation(
      async () => {
        ac.abort();
        throw new Error("aborted");
      },
    );
    const aiChat = createAiChat(deps);
    const c = ctx();
    await expect(
      withAiCallContext(c, () => aiChat(F, params, { signal: ac.signal })),
    ).rejects.toThrow();
    expect(c.calls).toEqual([]);
  });

  it("fallback off with no key throws a clear error", async () => {
    const deps = makeDeps({ openrouter: null });
    const aiChat = createAiChat(deps);
    await expect(
      withAiCallContext(ctx(), () => aiChat(F, params)),
    ).rejects.toThrow(/OPENROUTER_API_KEY is required when fallback is off/);
    expect(deps.vertex!.chat.completions.create).not.toHaveBeenCalled();
  });

  it("fallback off ignores an open breaker (eval runs always hit OpenRouter)", async () => {
    const deps = makeDeps();
    for (let i = 0; i < 5; i++) deps.breaker.recordFailure();
    vi.mocked(deps.openrouter!.chat.completions.create).mockResolvedValue(
      completion("openai/gpt-4o-mini"),
    );
    const aiChat = createAiChat(deps);
    await withAiCallContext(ctx(), () => aiChat(F, params));
    expect(deps.openrouter!.chat.completions.create).toHaveBeenCalled();
  });

  it("overrides apply even under NODE_ENV=production (aiChat never reads NODE_ENV)", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const deps = makeDeps();
    vi.mocked(deps.openrouter!.chat.completions.create).mockResolvedValue(
      completion("openai/gpt-6-luna"),
    );
    const aiChat = createAiChat(deps);
    const c = ctx({
      overrides: { [F]: { model: "openai/gpt-6-luna" } },
    });
    await withAiCallContext(c, () => aiChat(F, params));
    expect(deps.openrouter!.chat.completions.create).toHaveBeenCalledWith(
      expect.objectContaining({ model: "openai/gpt-6-luna" }),
      undefined,
    );
    vi.unstubAllEnvs();
  });

  it("no context → row model used", async () => {
    const deps = makeDeps();
    vi.mocked(deps.openrouter!.chat.completions.create).mockResolvedValue(
      completion("openai/gpt-4o-mini"),
    );
    const aiChat = createAiChat(deps);
    await aiChat(F, params);
    expect(deps.openrouter!.chat.completions.create).toHaveBeenCalledWith(
      expect.objectContaining({ model: "openai/gpt-4o-mini" }),
      undefined,
    );
  });
});

const chunk = (
  content: string | null,
  extra: Record<string, unknown> = {},
) => ({
  id: "s1",
  object: "chat.completion.chunk",
  created: 0,
  model: "openai/gpt-4o-mini",
  provider: "Azure",
  choices: [
    {
      index: 0,
      delta: content === null ? { role: "assistant" } : { content },
      finish_reason: null,
    },
  ],
  ...extra,
});

function fakeStream(
  items: (object | Error)[],
  opts: { returnRejects?: boolean } = {},
) {
  const returned = { value: false };
  const iterable = {
    [Symbol.asyncIterator]() {
      let i = 0;
      return {
        async next() {
          if (i >= items.length) return { done: true, value: undefined };
          const item = items[i++];
          if (item instanceof Error) throw item;
          return { done: false, value: item };
        },
        async return() {
          returned.value = true;
          if (opts.returnRejects) throw new Error("return() failed");
          return { done: true, value: undefined };
        },
      };
    },
  };
  return { iterable, returned };
}

async function collect(
  stream: AsyncIterable<{ choices: { delta: { content?: string | null } }[] }>,
) {
  let text = "";
  for await (const c of stream) text += c.choices[0]?.delta?.content ?? "";
  return text;
}

describe("aiChat (streaming)", () => {
  const sparams = { ...params, stream: true as const };

  it("replays the peeked first chunk and passes the rest through", async () => {
    const deps = makeDeps();
    const { iterable } = fakeStream([chunk("Hel"), chunk("lo")]);
    vi.mocked(deps.openrouter!.chat.completions.create).mockResolvedValue(
      iterable,
    );
    const aiChat = createAiChat(deps);
    expect(await collect(await aiChat(F, sparams))).toBe("Hello");
  });

  it("a role-only first chunk counts as received", async () => {
    const deps = makeDeps();
    const { iterable } = fakeStream([
      chunk(null),
      chunk("x"),
      new Error("mid-stream"),
    ]);
    vi.mocked(deps.openrouter!.chat.completions.create).mockResolvedValue(
      iterable,
    );
    const aiChat = createAiChat(deps);
    const stream = await aiChat(F, sparams);
    await expect(collect(stream)).rejects.toThrow("mid-stream");
    expect(deps.vertex!.chat.completions.create).not.toHaveBeenCalled();
  });

  it("a role-only first chunk alone commits to OpenRouter (error after it is not a fallback)", async () => {
    const deps = makeDeps();
    const { iterable } = fakeStream([chunk(null), new Error("mid-stream")]);
    vi.mocked(deps.openrouter!.chat.completions.create).mockResolvedValue(
      iterable,
    );
    const aiChat = createAiChat(deps);
    const stream = await aiChat(F, sparams);
    await expect(collect(stream)).rejects.toThrow("mid-stream");
    expect(deps.vertex!.chat.completions.create).not.toHaveBeenCalled();
  });

  it("an HTTP error before any chunk goes to the Vertex backup", async () => {
    const deps = makeDeps();
    vi.mocked(deps.openrouter!.chat.completions.create).mockRejectedValue(
      apiError(503),
    );
    const { iterable } = fakeStream([chunk("fallback")]);
    vi.mocked(deps.vertex!.chat.completions.create).mockResolvedValue(iterable);
    const aiChat = createAiChat(deps);
    expect(await collect(await aiChat(F, sparams))).toBe("fallback");
  });

  it("an in-stream error as the FIRST event goes to the Vertex backup", async () => {
    const deps = makeDeps();
    const { iterable } = fakeStream([
      {
        ...chunk(""),
        error: { code: "server_error" },
        choices: [{ index: 0, delta: { content: "" }, finish_reason: "error" }],
      },
    ]);
    vi.mocked(deps.openrouter!.chat.completions.create).mockResolvedValue(
      iterable,
    );
    const fb = fakeStream([chunk("ok")]);
    vi.mocked(deps.vertex!.chat.completions.create).mockResolvedValue(
      fb.iterable,
    );
    const aiChat = createAiChat(deps);
    expect(await collect(await aiChat(F, sparams))).toBe("ok");
  });

  it("the first next() throwing (SDK-raised SSE error) goes to the Vertex backup", async () => {
    const deps = makeDeps();
    const { iterable } = fakeStream([new Error("provider disconnected")]);
    vi.mocked(deps.openrouter!.chat.completions.create).mockResolvedValue(
      iterable,
    );
    const fb = fakeStream([chunk("ok")]);
    vi.mocked(deps.vertex!.chat.completions.create).mockResolvedValue(
      fb.iterable,
    );
    const aiChat = createAiChat(deps);
    expect(await collect(await aiChat(F, sparams))).toBe("ok");
  });

  it("an in-stream error AFTER the first chunk is thrown to the caller (no fallback)", async () => {
    const deps = makeDeps();
    const { iterable } = fakeStream([
      chunk("a"),
      {
        ...chunk(""),
        error: { code: "server_error" },
        choices: [{ index: 0, delta: { content: "" }, finish_reason: "error" }],
      },
    ]);
    vi.mocked(deps.openrouter!.chat.completions.create).mockResolvedValue(
      iterable,
    );
    const aiChat = createAiChat(deps);
    await expect(collect(await aiChat(F, sparams))).rejects.toThrow(
      /in-stream error/,
    );
    expect(deps.vertex!.chat.completions.create).not.toHaveBeenCalled();
  });

  it("abort while peeking re-throws without fallback", async () => {
    const deps = makeDeps();
    const controller = new AbortController();
    const { iterable } = fakeStream([new OpenAI.APIUserAbortError()]);
    vi.mocked(deps.openrouter!.chat.completions.create).mockImplementation(
      async () => {
        controller.abort();
        return iterable;
      },
    );
    const aiChat = createAiChat(deps);
    await expect(
      aiChat(F, sparams, { signal: controller.signal }),
    ).rejects.toBeInstanceOf(OpenAI.APIUserAbortError);
    expect(deps.vertex!.chat.completions.create).not.toHaveBeenCalled();
  });

  // One row per isAbort arm, as in the non-streaming block.
  it.each([
    ["APIUserAbortError, no signal", new OpenAI.APIUserAbortError(), false],
    [
      "aborted signal, APIConnectionError",
      new OpenAI.APIConnectionError({ message: "socket closed" }),
      true,
    ],
  ] as const)(
    "abort while peeking (%s) → re-thrown; no breaker, report or fallback",
    async (_label, err, abortSignal) => {
      const deps = makeDeps();
      const controller = new AbortController();
      const { iterable } = fakeStream([err]);
      vi.mocked(deps.openrouter!.chat.completions.create).mockImplementation(
        async () => {
          if (abortSignal) controller.abort();
          return iterable;
        },
      );
      const spy = vi.spyOn(deps.breaker, "recordFailure");
      const aiChat = createAiChat(deps);
      await expect(
        aiChat(F, sparams, {
          signal: abortSignal ? controller.signal : undefined,
        }),
      ).rejects.toBe(err);
      expect(spy).not.toHaveBeenCalled();
      expect(deps.report).not.toHaveBeenCalled();
      expect(deps.vertex!.chat.completions.create).not.toHaveBeenCalled();
    },
  );

  it("an empty stream counts as success and yields nothing", async () => {
    const deps = makeDeps();
    for (let i = 0; i < 3; i++) deps.breaker.recordFailure();
    const recordSuccess = vi.spyOn(deps.breaker, "recordSuccess");
    const { iterable } = fakeStream([]);
    vi.mocked(deps.openrouter!.chat.completions.create).mockResolvedValue(
      iterable,
    );
    const aiChat = createAiChat(deps);
    expect(await collect(await aiChat(F, sparams))).toBe("");
    expect(recordSuccess).toHaveBeenCalledTimes(1);
    expect(deps.vertex!.chat.completions.create).not.toHaveBeenCalled();
    expect(deps.log.info).toHaveBeenCalledWith(
      expect.objectContaining({
        feature: F,
        completed: true,
      }),
      expect.any(String),
    );
  });

  it("a rejecting return() does not mask a mid-stream error, and the stream is still logged", async () => {
    const deps = makeDeps();
    const { iterable } = fakeStream([chunk("a"), new Error("mid-stream")], {
      returnRejects: true,
    });
    vi.mocked(deps.openrouter!.chat.completions.create).mockResolvedValue(
      iterable,
    );
    const aiChat = createAiChat(deps);
    await expect(collect(await aiChat(F, sparams))).rejects.toThrow(
      "mid-stream",
    );
    expect(deps.log.info).toHaveBeenCalledWith(
      expect.objectContaining({
        feature: F,
        completed: false,
      }),
      expect.any(String),
    );
  });

  it("a rejecting return() on early consumer exit does not throw into the consumer", async () => {
    const deps = makeDeps();
    const { iterable, returned } = fakeStream([chunk("a"), chunk("b")], {
      returnRejects: true,
    });
    vi.mocked(deps.openrouter!.chat.completions.create).mockResolvedValue(
      iterable,
    );
    const aiChat = createAiChat(deps);
    for await (const _c of await aiChat(F, sparams)) break;
    expect(returned.value).toBe(true);
    expect(deps.log.info).toHaveBeenCalledWith(
      expect.objectContaining({
        feature: F,
        completed: false,
      }),
      expect.any(String),
    );
  });

  it("a rejecting return() while peeking does not mask the in-stream error", async () => {
    const deps = makeDeps();
    const { iterable } = fakeStream(
      [
        {
          ...chunk(""),
          error: { code: "server_error" },
          choices: [
            { index: 0, delta: { content: "" }, finish_reason: "error" },
          ],
        },
      ],
      { returnRejects: true },
    );
    vi.mocked(deps.openrouter!.chat.completions.create).mockResolvedValue(
      iterable,
    );
    const fb = fakeStream([chunk("ok")]);
    vi.mocked(deps.vertex!.chat.completions.create).mockResolvedValue(
      fb.iterable,
    );
    const aiChat = createAiChat(deps);
    expect(await collect(await aiChat(F, sparams))).toBe("ok");
    expect(deps.log.warn).toHaveBeenCalledWith(
      expect.objectContaining({
        error: expect.objectContaining({
          message: "OpenRouter in-stream error",
        }),
      }),
      expect.any(String),
    );
  });

  it("early consumer exit closes the source stream and logs completed:false", async () => {
    const deps = makeDeps();
    const { iterable, returned } = fakeStream([
      chunk("a"),
      chunk("b"),
      chunk("c"),
    ]);
    vi.mocked(deps.openrouter!.chat.completions.create).mockResolvedValue(
      iterable,
    );
    const aiChat = createAiChat(deps);
    for await (const _c of await aiChat(F, sparams)) break;
    expect(returned.value).toBe(true);
    expect(deps.log.info).toHaveBeenCalledWith(
      expect.objectContaining({
        feature: F,
        completed: false,
      }),
      expect.any(String),
    );
  });

  it("logs usage cost from the last chunk and records the call at stream end", async () => {
    const deps = makeDeps();
    const { iterable } = fakeStream([
      chunk("a"),
      {
        ...chunk(null),
        choices: [],
        usage: {
          prompt_tokens: 1,
          completion_tokens: 1,
          total_tokens: 2,
          cost: 0.002,
        },
      },
    ]);
    vi.mocked(deps.openrouter!.chat.completions.create).mockResolvedValue(
      iterable,
    );
    const aiChat = createAiChat(deps);
    const c: AiCallContext = { overrides: {}, fallback: "off", calls: [] };
    await withAiCallContext(c, async () => {
      const stream = await aiChat(F, sparams);
      expect(c.calls).toHaveLength(0); // not yet — written at stream end
      await collect(stream);
    });
    expect(c.calls).toEqual([
      {
        feature: F,
        requestedModel: "openai/gpt-4o-mini", // the test-row row
        answeredModel: "openai/gpt-4o-mini", // what the fake chunks report
        answeredProvider: "Azure",
        fellBack: false,
        finishReason: null,
        usage: expect.objectContaining({ completion_tokens: 1 }),
        route: "openrouter",
        costUsd: 0.002,
        toolNames: [],
        latencyMs: expect.any(Number),
        timeToFirstTokenMs: expect.any(Number),
      },
    ]);
    expect(deps.log.info).toHaveBeenCalledWith(
      expect.objectContaining({
        feature: F,
        cost: 0.002,
        completed: true,
      }),
      expect.any(String),
    );
  });
});

describe("aiChat default deps", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("an empty OPENROUTER_API_KEY is treated as unset", async () => {
    vi.stubEnv("OPENROUTER_API_KEY", "  ");
    vi.resetModules();
    const mod = await import("../ai-client");
    // With fallback off a missing OpenRouter client is the "key required"
    // error, so it proves the blank key built no client.
    const c: AiCallContext = { overrides: {}, fallback: "off", calls: [] };
    await expect(
      mod.withAiCallContext(c, () => mod.aiChat(F, params)),
    ).rejects.toThrow(/OPENROUTER_API_KEY is required when fallback is off/);
  });
});

describe("aiChat (Vertex-first rows)", () => {
  // Synthetic row from the ai-models mock above; not in the AiFeature union.
  const V = "test-vertex-row" as unknown as AiFeature;
  const client = () => ({ chat: { completions: { create: vi.fn() } } });
  const ctxOn = (): AiCallContext => ({
    overrides: {},
    fallback: "on",
    calls: [],
  });
  const ctxOff = (): AiCallContext => ({
    overrides: {},
    fallback: "off",
    calls: [],
  });
  let deps: AiChatDeps;
  beforeEach(() => {
    deps = makeDeps({ vertex: client() });
  });

  it("Vertex answers: adapted params, no provider key, recorded as vertex", async () => {
    vi.mocked(deps.vertex!.chat.completions.create).mockResolvedValue(
      completion("google/gemini-3.8-flash"),
    );
    const ctx = ctxOn();
    await withAiCallContext(ctx, () =>
      createAiChat(deps)(V, params, { timeout: 9 }),
    );
    const [body, opts] = vi.mocked(deps.vertex!.chat.completions.create).mock
      .calls[0];
    expect(body).toEqual({
      ...params,
      model: "google/gemini-3.8-flash",
      reasoning_effort: "low",
    });
    expect(body).not.toHaveProperty("provider");
    expect(opts).toEqual({ timeout: 9 });
    expect(deps.openrouter!.chat.completions.create).not.toHaveBeenCalled();
    expect(ctx.calls[0]).toMatchObject({
      answeredProvider: "vertex",
      fellBack: false,
    });
  });

  it("Vertex fails (5xx) → OpenRouter with zdr + pinned host + adapt; fellBack", async () => {
    vi.mocked(deps.vertex!.chat.completions.create).mockRejectedValue(
      apiError(503),
    );
    vi.mocked(deps.openrouter!.chat.completions.create).mockResolvedValue(
      completion("google/gemini-3.8-flash", "Google"),
    );
    const ctx = ctxOn();
    await withAiCallContext(ctx, () => createAiChat(deps)(V, params));
    expect(deps.openrouter!.chat.completions.create).toHaveBeenCalledWith(
      {
        ...params,
        model: "google/gemini-3.8-flash",
        reasoning_effort: "low",
        provider: { zdr: true, only: ["google-vertex"] },
      },
      undefined,
    );
    expect(ctx.calls[0]).toMatchObject({ fellBack: true });
    expect(deps.log.warn).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: "openrouter",
        fallbackReason: "transport",
      }),
      "ai call using fallback",
    );
  });

  it("both routes fail → throws the last error, reports, never OpenAI", async () => {
    vi.mocked(deps.vertex!.chat.completions.create).mockRejectedValue(
      apiError(503),
    );
    vi.mocked(deps.openrouter!.chat.completions.create).mockRejectedValue(
      apiError(502, "or down"),
    );
    await expect(createAiChat(deps)(V, params)).rejects.toThrow("or down");
    expect(deps.report).toHaveBeenCalledWith(
      expect.objectContaining({
        message: expect.stringContaining("test-vertex-row"),
      }),
      "ai-client",
    );
  });

  it("vertex only: Vertex present, OpenRouter absent → Vertex answers, no warn", async () => {
    deps = makeDeps({ vertex: client(), openrouter: null });
    vi.mocked(deps.vertex!.chat.completions.create).mockResolvedValue(
      completion("google/gemini-3.8-flash"),
    );
    await createAiChat(deps)(V, params);
    expect(deps.vertex!.chat.completions.create).toHaveBeenCalledTimes(1);
    expect(deps.log.warn).not.toHaveBeenCalled();
  });

  it("vertex null → OpenRouter directly, not marked fellBack", async () => {
    deps = makeDeps({ vertex: null });
    vi.mocked(deps.openrouter!.chat.completions.create).mockResolvedValue(
      completion("google/gemini-3.8-flash", "Google"),
    );
    const ctx = ctxOn();
    await withAiCallContext(ctx, () => createAiChat(deps)(V, params));
    expect(ctx.calls[0]).toMatchObject({ fellBack: false });
  });

  it("no route available: both clients null → config error naming both env vars", async () => {
    deps = makeDeps({ vertex: null, openrouter: null });
    await expect(createAiChat(deps)(V, params)).rejects.toThrow(
      /GOOGLE_VERTEX_.*OPENROUTER_API_KEY/,
    );
  });

  it("no route available: Vertex breaker open and OpenRouter absent → error, not OpenAI", async () => {
    deps = makeDeps({ vertex: client(), openrouter: null });
    for (let i = 0; i < 5; i++) deps.vertexBreaker.recordFailure();
    await expect(createAiChat(deps)(V, params)).rejects.toThrow(
      /vertex: circuit open/,
    );
    expect(deps.vertex!.chat.completions.create).not.toHaveBeenCalled();
  });

  it("Vertex breaker open → straight to OpenRouter", async () => {
    for (let i = 0; i < 5; i++) deps.vertexBreaker.recordFailure();
    vi.mocked(deps.openrouter!.chat.completions.create).mockResolvedValue(
      completion("google/gemini-3.8-flash", "Google"),
    );
    await createAiChat(deps)(V, params);
    expect(deps.vertex!.chat.completions.create).not.toHaveBeenCalled();
  });

  it("breakers are separate: Vertex failures never open the OpenRouter breaker", async () => {
    vi.mocked(deps.vertex!.chat.completions.create).mockRejectedValue(
      apiError(503),
    );
    vi.mocked(deps.openrouter!.chat.completions.create).mockResolvedValue(
      completion("google/gemini-3.8-flash", "Google"),
    );
    const aiChat = createAiChat(deps);
    for (let i = 0; i < 6; i++) await aiChat(V, params);
    expect(deps.vertexBreaker.isOpen()).toBe(true);
    expect(deps.breaker.isOpen()).toBe(false);
  });

  it("breakers are separate: OpenRouter failures never open the Vertex breaker", async () => {
    vi.mocked(deps.openrouter!.chat.completions.create).mockRejectedValue(
      apiError(503),
    );
    vi.mocked(deps.vertex!.chat.completions.create).mockResolvedValue(
      completion("gpt-4o-mini"),
    );
    const aiChat = createAiChat(deps);
    for (let i = 0; i < 6; i++) await aiChat(F, params);
    expect(deps.breaker.isOpen()).toBe(true);
    expect(deps.vertexBreaker.isOpen()).toBe(false);
  });

  it("abort on Vertex is rethrown without trying OpenRouter", async () => {
    const ac = new AbortController();
    ac.abort();
    vi.mocked(deps.vertex!.chat.completions.create).mockRejectedValue(
      new OpenAI.APIUserAbortError(),
    );
    await expect(
      createAiChat(deps)(V, params, { signal: ac.signal }),
    ).rejects.toThrow();
    expect(deps.openrouter!.chat.completions.create).not.toHaveBeenCalled();
  });

  it("auth failure: VertexAuthError → config report (throttled), then OpenRouter", async () => {
    vi.mocked(deps.vertex!.chat.completions.create).mockRejectedValue(
      new VertexAuthError(
        "Vertex login failed — check GOOGLE_VERTEX_SERVICE_ACCOUNT_EMAIL / _KEY",
      ),
    );
    vi.mocked(deps.openrouter!.chat.completions.create).mockResolvedValue(
      completion("google/gemini-3.8-flash", "Google"),
    );
    const aiChat = createAiChat(deps);
    await aiChat(V, params);
    await aiChat(V, params);
    expect(deps.report).toHaveBeenCalledTimes(1);
    expect(vi.mocked(deps.report).mock.calls[0][0].message).toMatch(
      /AI config error: test-vertex-row \(vertex\)/,
    );
    expect(deps.vertexBreaker.isOpen()).toBe(false);
  });

  it("402 text: OpenRouter balance on a Vertex-first row does not mention OpenAI", async () => {
    vi.mocked(deps.vertex!.chat.completions.create).mockRejectedValue(
      apiError(503),
    );
    vi.mocked(deps.openrouter!.chat.completions.create).mockRejectedValue(
      apiError(402),
    );
    await expect(createAiChat(deps)(V, params)).rejects.toThrow();
    const messages = vi.mocked(deps.report).mock.calls.map(([e]) => e.message);
    expect(messages.some((m) => /402/.test(m))).toBe(true);
    expect(messages.join(" ")).not.toMatch(/OpenAI/);
  });

  it("eval context (fallback off): Vertex failure is recorded and thrown, OpenRouter untried", async () => {
    vi.mocked(deps.vertex!.chat.completions.create).mockRejectedValue(
      apiError(400, "bad field"),
    );
    const ctx = ctxOff();
    await expect(
      withAiCallContext(ctx, () => createAiChat(deps)(V, params)),
    ).rejects.toThrow("bad field");
    expect(deps.openrouter!.chat.completions.create).not.toHaveBeenCalled();
    expect(ctx.calls[0]).toMatchObject({ error: { kind: "config" } });
  });

  it("eval context (fallback off) with no Vertex client measures OpenRouter", async () => {
    deps = makeDeps({ vertex: null });
    vi.mocked(deps.openrouter!.chat.completions.create).mockResolvedValue(
      completion("google/gemini-3.8-flash", "Google"),
    );
    await withAiCallContext(ctxOff(), () => createAiChat(deps)(V, params));
    expect(deps.openrouter!.chat.completions.create).toHaveBeenCalledTimes(1);
  });

  it("eval override model/set reaches the Vertex body", async () => {
    vi.mocked(deps.vertex!.chat.completions.create).mockResolvedValue(
      completion("google/gemini-4-argon"),
    );
    const ctx: AiCallContext = {
      overrides: {
        "test-vertex-row": {
          model: "google/gemini-4-argon",
          set: { reasoning_effort: "medium" },
        },
      } as unknown as AiCallContext["overrides"],
      fallback: "off",
      calls: [],
    };
    await withAiCallContext(ctx, () => createAiChat(deps)(V, params));
    expect(
      vi.mocked(deps.vertex!.chat.completions.create).mock.calls[0][0],
    ).toMatchObject({
      model: "google/gemini-4-argon",
      reasoning_effort: "medium",
    });
  });

  it("stream: true on a Vertex-first row throws before any call", async () => {
    await expect(
      createAiChat(deps)(V, { ...params, stream: true }),
    ).rejects.toThrow(/stream/);
    expect(deps.vertex!.chat.completions.create).not.toHaveBeenCalled();
  });
});

describe("aiChat (vertexBackup rows)", () => {
  // Synthetic row from the ai-models mock above; not in the AiFeature union.
  const B = "test-backup-row" as unknown as AiFeature;
  const FLASH = "google/gemini-3.8-flash";
  const client = () => ({ chat: { completions: { create: vi.fn() } } });
  const ctxWith = (over: Partial<AiCallContext> = {}): AiCallContext => ({
    overrides: {},
    fallback: "on",
    calls: [],
    ...over,
  });
  let deps: AiChatDeps;
  beforeEach(() => {
    deps = makeDeps({ vertex: client() });
  });
  const reportMessages = () =>
    vi.mocked(deps.report).mock.calls.map(([e]) => e.message);

  it("OpenRouter succeeds → Vertex never called", async () => {
    vi.mocked(deps.openrouter!.chat.completions.create).mockResolvedValue(
      completion("openai/gpt-6-luna", "Azure"),
    );
    await createAiChat(deps)(B, params);
    expect(deps.vertex!.chat.completions.create).not.toHaveBeenCalled();
  });

  it.each([
    ["transport", apiError(500)],
    ["balance", apiError(402)],
    ["config", apiError(400, "invalid model")],
    ["request", apiError(400, "maximum context length exceeded")],
  ] as const)(
    "OpenRouter fails (%s) → Vertex backup: Flash, backup adapt only, no provider, same options",
    async (_kind, err) => {
      vi.mocked(deps.openrouter!.chat.completions.create).mockRejectedValue(
        err,
      );
      vi.mocked(deps.vertex!.chat.completions.create).mockResolvedValue(
        completion(FLASH),
      );
      const ctx = ctxWith();
      const options = { timeout: 9 };
      const res = await withAiCallContext(ctx, () =>
        createAiChat(deps)(B, params, options),
      );
      expect(res.model).toBe(FLASH);
      const [body, opts] = vi.mocked(deps.vertex!.chat.completions.create).mock
        .calls[0];
      // temperature KEPT: the row's Luna adapt is not applied to the backup.
      // The cap gains thinking room (owner 2026-11-03).
      expect(body).toEqual({
        ...params,
        max_completion_tokens: 50 + VERTEX_BACKUP_REASONING_HEADROOM,
        model: FLASH,
        reasoning_effort: "low",
      });
      expect(body).not.toHaveProperty("provider");
      expect(opts).toBe(options);
      expect(ctx.calls.at(-1)).toMatchObject({
        answeredProvider: "vertex",
        fellBack: true,
      });
    },
  );

  // Owner 2026-11-03: a short caller deadline (finder-classify-turn 6 s) timed
  // Vertex out in the PR 3 gate; the backup leg may be given longer.
  it("backupTimeout replaces the timeout on the Vertex leg only, and no SDK call sees it", async () => {
    vi.mocked(deps.openrouter!.chat.completions.create).mockRejectedValue(
      apiError(503),
    );
    vi.mocked(deps.vertex!.chat.completions.create).mockResolvedValue(
      completion(FLASH),
    );
    await createAiChat(deps)(B, params, { timeout: 6, backupTimeout: 12 });
    expect(
      vi.mocked(deps.openrouter!.chat.completions.create).mock.calls[0][1],
    ).toEqual({ timeout: 6 });
    expect(
      vi.mocked(deps.vertex!.chat.completions.create).mock.calls[0][1],
    ).toEqual({ timeout: 12 });
  });

  // Owner 2026-11-03: Gemini 3.8 Flash cannot switch thinking off, and once
  // spent 189 of a 200-token cap on it in the PR 3 gate.
  it("a max_tokens cap also gains thinking room; a call with no cap gets none", async () => {
    vi.mocked(deps.openrouter!.chat.completions.create).mockRejectedValue(
      apiError(503),
    );
    vi.mocked(deps.vertex!.chat.completions.create).mockResolvedValue(
      completion(FLASH),
    );
    const { max_completion_tokens: _cap, ...uncapped } = params;
    await createAiChat(deps)(B, { ...uncapped, max_tokens: 20 });
    await createAiChat(deps)(B, uncapped);
    const [[withCap], [noCap]] = vi.mocked(deps.vertex!.chat.completions.create)
      .mock.calls;
    expect(withCap.max_tokens).toBe(20 + VERTEX_BACKUP_REASONING_HEADROOM);
    expect(noCap).not.toHaveProperty("max_tokens");
    expect(noCap).not.toHaveProperty("max_completion_tokens");
    expect(
      vi.mocked(deps.openrouter!.chat.completions.create).mock.calls[0][0]
        .max_tokens,
    ).toBe(20);
  });

  // Owner 2026-11-03: every 15 s "fast" caller gets 30 s on the backup leg.
  it("a 15 s fast-limit call gets 30 s on the Vertex leg; OpenRouter keeps 15 s", async () => {
    vi.mocked(deps.openrouter!.chat.completions.create).mockRejectedValue(
      apiError(503),
    );
    vi.mocked(deps.vertex!.chat.completions.create).mockResolvedValue(
      completion(FLASH),
    );
    await createAiChat(deps)(B, params, { timeout: 15_000 });
    expect(
      vi.mocked(deps.openrouter!.chat.completions.create).mock.calls[0][1],
    ).toEqual({ timeout: 15_000 });
    expect(
      vi.mocked(deps.vertex!.chat.completions.create).mock.calls[0][1],
    ).toEqual({ timeout: 30_000 });
  });

  it("json response_format and image parts reach the Vertex body unchanged", async () => {
    vi.mocked(deps.openrouter!.chat.completions.create).mockRejectedValue(
      apiError(503),
    );
    vi.mocked(deps.vertex!.chat.completions.create).mockResolvedValue(
      completion(FLASH),
    );
    const visionParams = {
      messages: [
        {
          role: "user" as const,
          content: [
            { type: "text" as const, text: "what is this" },
            {
              type: "image_url" as const,
              image_url: {
                url: "data:image/jpeg;base64,AAAA",
                detail: "low" as const,
              },
            },
          ],
        },
      ],
      response_format: { type: "json_object" as const },
    };
    await createAiChat(deps)(B, visionParams);
    const [body] = vi.mocked(deps.vertex!.chat.completions.create).mock
      .calls[0];
    expect(body.response_format).toEqual({ type: "json_object" });
    expect(body.messages).toEqual(visionParams.messages);
  });

  it("OpenRouter breaker open → straight to Vertex", async () => {
    for (let i = 0; i < 5; i++) deps.breaker.recordFailure();
    vi.mocked(deps.vertex!.chat.completions.create).mockResolvedValue(
      completion(FLASH),
    );
    await createAiChat(deps)(B, params);
    expect(deps.openrouter!.chat.completions.create).not.toHaveBeenCalled();
    expect(deps.vertex!.chat.completions.create).toHaveBeenCalledTimes(1);
  });

  it("Vertex not configured → rethrows the OpenRouter error, reports unavailable", async () => {
    deps = makeDeps({ vertex: null });
    const err = apiError(503);
    vi.mocked(deps.openrouter!.chat.completions.create).mockRejectedValue(err);
    await expect(createAiChat(deps)(B, params)).rejects.toBe(err);
    expect(reportMessages().some((m) => m.includes("unavailable"))).toBe(true);
  });

  it("both breakers open → throws 'both routes unavailable', never OpenAI", async () => {
    for (let i = 0; i < 5; i++) deps.breaker.recordFailure();
    for (let i = 0; i < 5; i++) deps.vertexBreaker.recordFailure();
    await expect(createAiChat(deps)(B, params)).rejects.toThrow(
      /both.*unavailable/,
    );
    expect(deps.vertex!.chat.completions.create).not.toHaveBeenCalled();
  });

  // Owner 2026-11-03: Vertex's shared capacity answered 429 on 2 of 84
  // calls in the PR 3 gate. One retry after ~1 s; never on a timeout.
  it("a Vertex 429 is retried once after VERTEX_BUSY_RETRY_MS, then answers", async () => {
    vi.mocked(deps.openrouter!.chat.completions.create).mockRejectedValue(
      apiError(503),
    );
    vi.mocked(deps.vertex!.chat.completions.create)
      .mockRejectedValueOnce(apiError(429))
      .mockResolvedValueOnce(completion(FLASH));
    const ctx = ctxWith();
    const res = await withAiCallContext(ctx, () =>
      createAiChat(deps)(B, params),
    );
    expect(res.model).toBe(FLASH);
    expect(deps.vertex!.chat.completions.create).toHaveBeenCalledTimes(2);
    expect(deps.sleep).toHaveBeenCalledWith(VERTEX_BUSY_RETRY_MS);
    expect(ctx.calls.at(-1)).toMatchObject({ answeredProvider: "vertex" });
  });

  it("a second Vertex 429 is thrown; there is no third try", async () => {
    vi.mocked(deps.openrouter!.chat.completions.create).mockRejectedValue(
      apiError(503),
    );
    vi.mocked(deps.vertex!.chat.completions.create).mockRejectedValue(
      apiError(429),
    );
    await expect(createAiChat(deps)(B, params)).rejects.toMatchObject({
      status: 429,
    });
    expect(deps.vertex!.chat.completions.create).toHaveBeenCalledTimes(2);
  });

  it("a Vertex timeout or 500 is not retried", async () => {
    vi.mocked(deps.openrouter!.chat.completions.create).mockRejectedValue(
      apiError(503),
    );
    for (const err of [new OpenAI.APIConnectionTimeoutError(), apiError(500)]) {
      vi.mocked(deps.vertex!.chat.completions.create).mockReset();
      vi.mocked(deps.vertex!.chat.completions.create).mockRejectedValue(err);
      await expect(createAiChat(deps)(B, params)).rejects.toBe(err);
      expect(deps.vertex!.chat.completions.create).toHaveBeenCalledTimes(1);
    }
    expect(deps.sleep).not.toHaveBeenCalled();
  });

  it("both fail → throws the Vertex error; a 500 counts on vertexBreaker", async () => {
    vi.mocked(deps.openrouter!.chat.completions.create).mockRejectedValue(
      apiError(503),
    );
    const vErr = apiError(500, "vertex down");
    vi.mocked(deps.vertex!.chat.completions.create).mockRejectedValue(vErr);
    const spy = vi.spyOn(deps.vertexBreaker, "recordFailure");
    await expect(createAiChat(deps)(B, params)).rejects.toBe(vErr);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(reportMessages().some((m) => m.includes("unavailable"))).toBe(true);
  });

  it("OpenRouter abort → rethrown, Vertex not called", async () => {
    const abort = new OpenAI.APIUserAbortError();
    vi.mocked(deps.openrouter!.chat.completions.create).mockRejectedValue(
      abort,
    );
    await expect(createAiChat(deps)(B, params)).rejects.toBe(abort);
    expect(deps.vertex!.chat.completions.create).not.toHaveBeenCalled();
  });

  it("abort during the Vertex backup → rethrown, not counted, no unavailable report", async () => {
    const ac = new AbortController();
    vi.mocked(deps.openrouter!.chat.completions.create).mockRejectedValue(
      apiError(503),
    );
    const abortErr = new Error("aborted");
    vi.mocked(deps.vertex!.chat.completions.create).mockImplementation(
      async () => {
        ac.abort();
        throw abortErr;
      },
    );
    const spy = vi.spyOn(deps.vertexBreaker, "recordFailure");
    await expect(
      createAiChat(deps)(B, params, { signal: ac.signal }),
    ).rejects.toBe(abortErr);
    expect(spy).not.toHaveBeenCalled();
    expect(reportMessages().some((m) => m.includes("unavailable"))).toBe(false);
  });

  it("no OpenRouter key → Vertex backup, never OpenAI", async () => {
    deps = makeDeps({ openrouter: null, vertex: client() });
    vi.mocked(deps.vertex!.chat.completions.create).mockResolvedValue(
      completion(FLASH),
    );
    const res = await createAiChat(deps)(B, params);
    expect(res.model).toBe(FLASH);
  });

  it("no OpenRouter key and no Vertex → config error naming both", async () => {
    deps = makeDeps({ openrouter: null, vertex: null });
    await expect(createAiChat(deps)(B, params)).rejects.toThrow(
      /OPENROUTER_API_KEY.*GOOGLE_VERTEX_/,
    );
  });

  it("eval context with fallback off → OpenRouter only; failure recorded, Vertex never tried", async () => {
    const err = apiError(503);
    vi.mocked(deps.openrouter!.chat.completions.create).mockRejectedValue(err);
    const ctx = ctxWith({ fallback: "off" });
    await expect(
      withAiCallContext(ctx, () => createAiChat(deps)(B, params)),
    ).rejects.toBe(err);
    expect(deps.vertex!.chat.completions.create).not.toHaveBeenCalled();
    expect(ctx.calls.at(-1)?.error?.kind).toBe("transport");
  });

  it("forceBackup: true → OpenRouter skipped, Vertex answers (even with fallback off)", async () => {
    vi.mocked(deps.vertex!.chat.completions.create).mockResolvedValue(
      completion(FLASH),
    );
    const ctx = ctxWith({ fallback: "off", forceBackup: true });
    await withAiCallContext(ctx, () => createAiChat(deps)(B, params));
    expect(deps.openrouter!.chat.completions.create).not.toHaveBeenCalled();
    expect(ctx.calls.at(-1)).toMatchObject({
      answeredProvider: "vertex",
      fellBack: true,
    });
  });

  it("forceBackup as a function of the call index", async () => {
    vi.mocked(deps.openrouter!.chat.completions.create).mockResolvedValue(
      completion("openai/gpt-6-luna", "Azure"),
    );
    vi.mocked(deps.vertex!.chat.completions.create).mockResolvedValue(
      completion(FLASH),
    );
    const ctx = ctxWith({ forceBackup: (i) => i === 1 });
    const aiChat = createAiChat(deps);
    await withAiCallContext(ctx, async () => {
      await aiChat(B, params);
      await aiChat(B, params);
    });
    expect(deps.openrouter!.chat.completions.create).toHaveBeenCalledTimes(1);
    expect(deps.vertex!.chat.completions.create).toHaveBeenCalledTimes(1);
    expect(ctx.calls.map((c) => c.answeredProvider)).toEqual([
      "Azure",
      "vertex",
    ]);
  });

  it("forceBackup on a Vertex-first row throws instead of being ignored", async () => {
    const ctx = ctxWith({ forceBackup: true });
    const V = "test-vertex-row" as unknown as AiFeature;
    await expect(
      withAiCallContext(ctx, () => createAiChat(deps)(V, params)),
    ).rejects.toThrow(/forceBackup on a row with no vertexBackup/);
    expect(deps.vertex!.chat.completions.create).not.toHaveBeenCalled();
    expect(deps.openrouter!.chat.completions.create).not.toHaveBeenCalled();
  });

  it("no OpenRouter key and Vertex breaker open → report says OpenRouter was not tried", async () => {
    deps = makeDeps({ openrouter: null, vertex: client() });
    for (let i = 0; i < 5; i++) deps.vertexBreaker.recordFailure();
    await expect(createAiChat(deps)(B, params)).rejects.toThrow(/unavailable/);
    const msg = reportMessages().find((m) => m.includes("unavailable"));
    expect(msg).toBeDefined();
    expect(msg).not.toContain("OpenRouter failed");
    expect(msg).toContain("config");
  });

  it("402 report names the Vertex backup, not OpenAI", async () => {
    vi.mocked(deps.openrouter!.chat.completions.create).mockRejectedValue(
      apiError(402),
    );
    vi.mocked(deps.vertex!.chat.completions.create).mockResolvedValue(
      completion(FLASH),
    );
    await createAiChat(deps)(B, params);
    const balance = reportMessages().find((m) => m.includes("402"));
    expect(balance).toContain("Vertex backup");
    expect(balance).not.toContain("OpenAI");
  });

  it("warn log carries provider vertex, backupModel and fallbackReason", async () => {
    vi.mocked(deps.openrouter!.chat.completions.create).mockRejectedValue(
      apiError(503),
    );
    vi.mocked(deps.vertex!.chat.completions.create).mockResolvedValue(
      completion(FLASH),
    );
    await createAiChat(deps)(B, params);
    expect(deps.log.warn).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: "vertex",
        backupModel: FLASH,
        fallbackReason: "transport",
      }),
      "ai call using fallback",
    );
  });
});

describe("aiChat (vertexBackup rows, streaming)", () => {
  const B = "test-backup-row" as unknown as AiFeature;
  const FLASH = "google/gemini-3.8-flash";
  const sparams = { ...params, stream: true as const };
  const client = () => ({ chat: { completions: { create: vi.fn() } } });
  const errChunk = () => ({
    ...chunk(""),
    error: { code: "server_error" },
    choices: [{ index: 0, delta: { content: "" }, finish_reason: "error" }],
  });
  const vchunk = (content: string) => ({
    ...chunk(content),
    model: FLASH,
    provider: undefined,
  });
  let deps: AiChatDeps;
  beforeEach(() => {
    deps = makeDeps({ vertex: client() });
  });
  const vertexStream = (items: (object | Error)[]) =>
    vi
      .mocked(deps.vertex!.chat.completions.create)
      .mockResolvedValue(fakeStream(items).iterable);

  it("a Vertex 429 on opening the stream is retried once", async () => {
    vi.mocked(deps.openrouter!.chat.completions.create).mockRejectedValue(
      apiError(503),
    );
    vi.mocked(deps.vertex!.chat.completions.create)
      .mockRejectedValueOnce(apiError(429))
      .mockResolvedValueOnce(fakeStream([vchunk("hi")]).iterable);
    const stream = await createAiChat(deps)(B, sparams);
    const got: string[] = [];
    for await (const c of stream) got.push(c.choices[0]?.delta?.content ?? "");
    expect(got.join("")).toBe("hi");
    expect(deps.vertex!.chat.completions.create).toHaveBeenCalledTimes(2);
  });

  it("OpenRouter create rejects → the Vertex stream, recorded as vertex", async () => {
    vi.mocked(deps.openrouter!.chat.completions.create).mockRejectedValue(
      apiError(503),
    );
    vertexStream([vchunk("Hel"), vchunk("lo")]);
    const ctx: AiCallContext = { overrides: {}, fallback: "on", calls: [] };
    const text = await withAiCallContext(ctx, async () =>
      collect(await createAiChat(deps)(B, sparams)),
    );
    expect(text).toBe("Hello");
    const [body] = vi.mocked(deps.vertex!.chat.completions.create).mock
      .calls[0];
    expect(body).toMatchObject({ stream: true, model: FLASH });
    expect(ctx.calls.at(-1)).toMatchObject({
      answeredProvider: "vertex",
      fellBack: true,
    });
  });

  it("OpenRouter's first event is an error chunk → the Vertex stream", async () => {
    vi.mocked(deps.openrouter!.chat.completions.create).mockResolvedValue(
      fakeStream([errChunk()]).iterable,
    );
    vertexStream([vchunk("ok")]);
    expect(await collect(await createAiChat(deps)(B, sparams))).toBe("ok");
  });

  it("OpenRouter fails after its first chunk → caller gets the error, no switch", async () => {
    vi.mocked(deps.openrouter!.chat.completions.create).mockResolvedValue(
      fakeStream([chunk("a"), new Error("mid-stream")]).iterable,
    );
    const stream = await createAiChat(deps)(B, sparams);
    await expect(collect(stream)).rejects.toThrow("mid-stream");
    expect(deps.vertex!.chat.completions.create).not.toHaveBeenCalled();
  });

  it.each([
    ["an error chunk", errChunk()],
    ["a thrown SDK error", apiError(500, "vertex sse error")],
  ])(
    "the Vertex stream's first event is %s → the call rejects, vertexBreaker counted",
    async (_label, first) => {
      vi.mocked(deps.openrouter!.chat.completions.create).mockRejectedValue(
        apiError(503),
      );
      vertexStream([first]);
      const spy = vi.spyOn(deps.vertexBreaker, "recordFailure");
      await expect(createAiChat(deps)(B, sparams)).rejects.toBeDefined();
      expect(spy).toHaveBeenCalledTimes(1);
    },
  );

  it("the Vertex stream fails mid-way → the caller gets the error", async () => {
    vi.mocked(deps.openrouter!.chat.completions.create).mockRejectedValue(
      apiError(503),
    );
    vertexStream([vchunk("a"), errChunk()]);
    const stream = await createAiChat(deps)(B, sparams);
    await expect(collect(stream)).rejects.toBeInstanceOf(InStreamError);
  });

  it("OpenRouter breaker open → the Vertex stream directly", async () => {
    for (let i = 0; i < 5; i++) deps.breaker.recordFailure();
    vertexStream([vchunk("ok")]);
    expect(await collect(await createAiChat(deps)(B, sparams))).toBe("ok");
    expect(deps.openrouter!.chat.completions.create).not.toHaveBeenCalled();
  });

  it("forceBackup with stream: true → the Vertex stream", async () => {
    vertexStream([vchunk("ok")]);
    const ctx: AiCallContext = {
      overrides: {},
      fallback: "off",
      calls: [],
      forceBackup: true,
    };
    const text = await withAiCallContext(ctx, async () =>
      collect(await createAiChat(deps)(B, sparams)),
    );
    expect(text).toBe("ok");
    expect(deps.openrouter!.chat.completions.create).not.toHaveBeenCalled();
  });
});

describe("Gemini thought signature fill", () => {
  const PLACEHOLDER = "skip_thought_signature_validator";
  const call = (id: string, sig?: string) => ({
    id,
    type: "function" as const,
    function: { name: "lookup", arguments: "{}" },
    ...(sig !== undefined && {
      extra_content: { google: { thought_signature: sig } },
    }),
  });
  const toolHistory = () => [
    { role: "user" as const, content: "what did I eat?" },
    {
      role: "assistant" as const,
      content: null,
      tool_calls: [call("a", "real-sig"), call("b")],
    },
    { role: "tool" as const, tool_call_id: "a", content: "x" },
    { role: "tool" as const, tool_call_id: "b", content: "y" },
  ];
  const sigsOf = (messages: unknown) =>
    (messages as { tool_calls?: ReturnType<typeof call>[] }[])
      .flatMap((m) => m.tool_calls ?? [])
      .map((c) => c.extra_content?.google.thought_signature);

  it("keeps a real signature and fills only the missing one", () => {
    expect(sigsOf(fillThoughtSignatures(toolHistory()))).toEqual([
      "real-sig",
      PLACEHOLDER,
    ]);
  });

  it("does not mutate its input; messages without tool_calls pass through deep-equal", () => {
    const input = toolHistory();
    const snapshot = structuredClone(input);
    const out = fillThoughtSignatures(input) as unknown[];
    expect(input).toEqual(snapshot);
    expect(out[0]).toEqual(input[0]);
    expect(out[2]).toEqual(input[2]);
    const plain = [{ role: "user", content: "hi" }];
    expect(fillThoughtSignatures(plain)).toEqual(plain);
  });

  it("vertexBackup row: the Vertex body gets the placeholder, the OpenRouter body has no extra_content", async () => {
    const deps = makeDeps({
      vertex: { chat: { completions: { create: vi.fn() } } },
    });
    vi.mocked(deps.openrouter!.chat.completions.create).mockRejectedValue(
      apiError(503),
    );
    vi.mocked(deps.vertex!.chat.completions.create).mockResolvedValue(
      completion("google/gemini-3.8-flash"),
    );
    const B = "test-backup-row" as unknown as AiFeature;
    const history = toolHistory().map((m) =>
      m.role === "assistant" ? { ...m, tool_calls: [call("a"), call("b")] } : m,
    );
    await createAiChat(deps)(B, {
      messages: history as AiChatParams["messages"],
    });
    const [orBody] = vi.mocked(deps.openrouter!.chat.completions.create).mock
      .calls[0];
    expect(JSON.stringify(orBody)).not.toContain("extra_content");
    const [vBody] = vi.mocked(deps.vertex!.chat.completions.create).mock
      .calls[0];
    expect(sigsOf(vBody.messages)).toEqual([PLACEHOLDER, PLACEHOLDER]);
  });

  it("Vertex-first row: the Vertex body gets the placeholder", async () => {
    const deps = makeDeps({
      vertex: { chat: { completions: { create: vi.fn() } } },
    });
    vi.mocked(deps.vertex!.chat.completions.create).mockResolvedValue(
      completion("google/gemini-3.8-flash"),
    );
    const V = "test-vertex-row" as unknown as AiFeature;
    await createAiChat(deps)(V, {
      messages: toolHistory() as AiChatParams["messages"],
    });
    const [vBody] = vi.mocked(deps.vertex!.chat.completions.create).mock
      .calls[0];
    expect(sigsOf(vBody.messages)).toEqual(["real-sig", PLACEHOLDER]);
  });
});

// The E2E run points OpenRouter at scripts/ci/stub-openai.mjs; allowlist like
// E2E_RELAXED_RATE_LIMITS, so an unset NODE_ENV keeps the real host.
describe("openRouterBaseUrl", () => {
  const STUB = "http://127.0.0.1:4010/v1";
  it("is OpenRouter's URL when no override is set", () => {
    expect(openRouterBaseUrl({ NODE_ENV: "development" })).toBe(
      "https://openrouter.ai/api/v1",
    );
  });
  it.each(["development", "test"])(
    "takes OPENROUTER_BASE_URL under NODE_ENV=%s",
    (env) => {
      expect(
        openRouterBaseUrl({ NODE_ENV: env, OPENROUTER_BASE_URL: STUB }),
      ).toBe(STUB);
    },
  );
  it.each([["production"], [undefined], ["staging"]])(
    "ignores OPENROUTER_BASE_URL under NODE_ENV=%s",
    (env) => {
      expect(
        openRouterBaseUrl({ NODE_ENV: env, OPENROUTER_BASE_URL: STUB }),
      ).toBe("https://openrouter.ai/api/v1");
    },
  );
});

describe("default OpenRouter client construction", () => {
  afterEach(() => {
    vi.doUnmock("openai");
    vi.resetModules();
    vi.unstubAllEnvs();
  });

  it("disables SDK retries (the Vertex backup is the retry)", async () => {
    const ctorOpts: Record<string, unknown>[] = [];
    vi.resetModules();
    vi.stubEnv("OPENROUTER_API_KEY", "test-key");
    vi.doMock("openai", async (importOriginal) => {
      const actual = await importOriginal<typeof import("openai")>();
      class Spy extends actual.default {
        constructor(opts: ConstructorParameters<typeof actual.default>[0]) {
          super(opts);
          ctorOpts.push(opts as Record<string, unknown>);
          // No network: the first call only has to construct the client.
          Object.defineProperty(this, "chat", {
            value: {
              completions: {
                create: () => Promise.reject(new Error("no network in test")),
              },
            },
          });
        }
      }
      return { ...actual, default: Spy };
    });
    const { aiChat } = await import("../ai-client");
    // Clients are built on the first call, not at import.
    await aiChat(F, params).catch(() => undefined);
    const openrouter = ctorOpts.find(
      (o) => o.baseURL === "https://openrouter.ai/api/v1",
    );
    expect(openrouter).toMatchObject({ maxRetries: 0 });
  });
});

describe("call records carry finish_reason and usage", () => {
  const B = "test-backup-row" as unknown as AiFeature;
  const FLASH = "google/gemini-3.8-flash";
  const ctx = (over: Partial<AiCallContext> = {}): AiCallContext => ({
    overrides: {},
    fallback: "on",
    calls: [],
    ...over,
  });
  const finishing = (c: ReturnType<typeof chunk>, finish: string | null) => ({
    ...c,
    choices: [{ ...c.choices[0], finish_reason: finish }],
  });

  it("a non-stream record carries finish_reason and usage", async () => {
    const deps = makeDeps();
    vi.mocked(deps.openrouter!.chat.completions.create).mockResolvedValue(
      completion("openai/gpt-4o-mini", "Azure"),
    );
    const c = ctx();
    await withAiCallContext(c, () => createAiChat(deps)(F, params));
    expect(c.calls[0]).toMatchObject({
      finishReason: "stop",
      usage: { prompt_tokens: 1, completion_tokens: 1 },
    });
  });

  it("a Vertex-backup non-stream record carries finish_reason and usage", async () => {
    const deps = makeDeps({
      vertex: { chat: { completions: { create: vi.fn() } } },
    });
    const res = completion(FLASH);
    vi.mocked(deps.vertex!.chat.completions.create).mockResolvedValue({
      ...res,
      choices: [{ ...res.choices[0], finish_reason: "length" }],
    });
    const c = ctx({ forceBackup: true });
    await withAiCallContext(c, () => createAiChat(deps)(B, params));
    expect(c.calls[0]).toMatchObject({
      answeredProvider: "vertex",
      finishReason: "length",
      usage: { completion_tokens: 1 },
    });
  });

  it("a stream record carries the last finish_reason and usage", async () => {
    const deps = makeDeps();
    vi.mocked(deps.openrouter!.chat.completions.create).mockResolvedValue(
      fakeStream([
        chunk("a"),
        finishing(chunk("b"), "stop"),
        { ...chunk(""), choices: [], usage: { completion_tokens: 2 } },
      ]).iterable,
    );
    const c = ctx();
    await withAiCallContext(c, async () =>
      collect(
        await createAiChat(deps)(F, {
          ...params,
          stream: true as const,
        }),
      ),
    );
    expect(c.calls[0]).toMatchObject({
      finishReason: "stop",
      usage: { completion_tokens: 2 },
    });
  });

  it("a stream with no finish_reason records null", async () => {
    const deps = makeDeps();
    vi.mocked(deps.openrouter!.chat.completions.create).mockResolvedValue(
      fakeStream([chunk("a"), chunk("b")]).iterable,
    );
    const c = ctx();
    await withAiCallContext(c, async () =>
      collect(
        await createAiChat(deps)(F, {
          ...params,
          stream: true as const,
        }),
      ),
    );
    expect(c.calls[0].finishReason).toBeNull();
  });
});

/**
 * Reliability audit 2026-11-19, L-obs-4: a sustained OpenRouter outage moved
 * every call to Vertex with only warn logs to show for it. The breaker opening
 * is the "all traffic has moved" moment, so that is what gets reported.
 */
describe("the OpenRouter breaker opening is reported", () => {
  const PROMPT = "ZZPROMPT-peanut-allergy";
  const PROVIDER_TEXT = "ZZPROVIDER-upstream-said";
  const ask = {
    ...params,
    messages: [{ role: "user" as const, content: PROMPT }],
  };
  let clock: number;
  let deps: AiChatDeps;
  const openReports = () =>
    vi
      .mocked(deps.report)
      .mock.calls.map(([e]) => e.message)
      .filter((m) => /breaker opened/i.test(m));

  beforeEach(() => {
    clock = 0;
    deps = makeDeps({
      now: () => clock,
      breaker: new CircuitBreaker({ now: () => clock }),
    });
    vi.mocked(deps.openrouter!.chat.completions.create).mockRejectedValue(
      apiError(503, PROVIDER_TEXT),
    );
    vi.mocked(deps.vertex!.chat.completions.create).mockResolvedValue(
      completion("gpt-4o-mini"),
    );
  });

  it("failures below the threshold only log", async () => {
    const aiChat = createAiChat(deps);
    for (let i = 0; i < 4; i++) await aiChat(F, ask);
    expect(deps.breaker.isOpen()).toBe(false);
    expect(deps.report).not.toHaveBeenCalled();
    expect(deps.log.warn).toHaveBeenCalledTimes(4);
  });

  it("the failure that opens it reports once, naming the failure kind only", async () => {
    const aiChat = createAiChat(deps);
    for (let i = 0; i < 5; i++) await aiChat(F, ask);
    expect(deps.breaker.isOpen()).toBe(true);
    expect(deps.report).toHaveBeenCalledTimes(1);
    const [error, context] = vi.mocked(deps.report).mock.calls[0];
    expect(context).toBe("ai-client");
    expect(error.message).toMatch(/breaker opened/i);
    expect(error.message).toContain("transport");
    expect(error.message).not.toContain(PROMPT);
    expect(error.message).not.toContain(PROVIDER_TEXT);
    expect(error.message).not.toContain(String(F));
  });

  it("calls that skip OpenRouter while it is open do not report again", async () => {
    const aiChat = createAiChat(deps);
    for (let i = 0; i < 8; i++) await aiChat(F, ask);
    expect(deps.openrouter!.chat.completions.create).toHaveBeenCalledTimes(5);
    expect(openReports()).toHaveLength(1);
    expect(deps.log.warn).toHaveBeenCalledTimes(8);
  });

  it("a failed trial after the cooldown re-opens it without a second report inside the window", async () => {
    const aiChat = createAiChat(deps);
    for (let i = 0; i < 5; i++) await aiChat(F, ask);
    clock = 61_000; // cooldown over: the next call tries OpenRouter and fails
    await aiChat(F, ask);
    expect(deps.openrouter!.chat.completions.create).toHaveBeenCalledTimes(6);
    expect(deps.breaker.isOpen()).toBe(true);
    expect(openReports()).toHaveLength(1);
  });

  it("an outage still running after the throttle window is reported again", async () => {
    const aiChat = createAiChat(deps);
    for (let i = 0; i < 5; i++) await aiChat(F, ask);
    clock = 10 * 60_000;
    await aiChat(F, ask);
    expect(openReports()).toHaveLength(2);
  });

  it("the report is one per outage, not one per feature", async () => {
    const aiChat = createAiChat(deps);
    for (let i = 0; i < 4; i++) await aiChat(F, ask);
    await aiChat(F2, ask);
    clock = 61_000;
    await aiChat(F, ask);
    expect(openReports()).toHaveLength(1);
  });

  it("a config error never opens the breaker, so it never sends this report", async () => {
    vi.mocked(deps.openrouter!.chat.completions.create).mockRejectedValue(
      apiError(400, "unknown model"),
    );
    const aiChat = createAiChat(deps);
    for (let i = 0; i < 6; i++) await aiChat(F, ask);
    expect(openReports()).toHaveLength(0);
  });

  it("fallback off (an eval run): the breaker opens but no traffic moved, so no report", async () => {
    const aiChat = createAiChat(deps);
    const evalCtx: AiCallContext = {
      overrides: {},
      fallback: "off",
      calls: [],
    };
    for (let i = 0; i < 5; i++)
      await expect(
        withAiCallContext(evalCtx, () => aiChat(F, ask)),
      ).rejects.toThrow();
    expect(deps.breaker.isOpen()).toBe(true);
    expect(openReports()).toHaveLength(0);
  });

  it("a Vertex-first row whose OpenRouter leg opens the breaker reports it too", async () => {
    const V = "test-vertex-row" as unknown as AiFeature;
    vi.mocked(deps.vertex!.chat.completions.create).mockRejectedValue(
      apiError(503),
    );
    const aiChat = createAiChat(deps);
    for (let i = 0; i < 5; i++) await expect(aiChat(V, ask)).rejects.toThrow();
    expect(deps.breaker.isOpen()).toBe(true);
    expect(openReports()).toHaveLength(1);
  });
});

/**
 * Coach v2 step 1: production turns open a context (fallback on, no
 * overrides) and save these fields on the reply, so every record carries its
 * route, timing, cost and tool names — error paths included.
 */
describe("call records carry route, timing, cost and tool names", () => {
  const B = "test-backup-row" as unknown as AiFeature;
  const VF = "test-vertex-row" as unknown as AiFeature;
  const prodCtx = (): AiCallContext => ({
    overrides: {},
    fallback: "on",
    calls: [],
  });
  /** A clock the fakes move forward; aiChat reads it through deps.now. */
  const makeClock = () => {
    const clock = { t: 1000 };
    return { clock, now: () => clock.t };
  };
  const toolCompletion = (names: string[]) => ({
    ...completion("openai/gpt-4o-mini", "Azure"),
    choices: [
      {
        index: 0,
        message: {
          role: "assistant",
          content: null,
          tool_calls: names.map((name, i) => ({
            id: `t${i}`,
            type: "function",
            function: { name, arguments: '{"secret":"never saved"}' },
          })),
        },
        finish_reason: "tool_calls",
      },
    ],
  });
  /** A stream whose items each move the clock by `step` ms before arriving. */
  const timedStream = (
    clock: { t: number },
    step: number,
    items: (object | Error)[],
  ) => ({
    [Symbol.asyncIterator]() {
      let i = 0;
      return {
        async next() {
          if (i >= items.length) return { done: true, value: undefined };
          clock.t += step;
          const item = items[i++];
          if (item instanceof Error) throw item;
          return { done: false, value: item };
        },
        async return() {
          return { done: true, value: undefined };
        },
      };
    },
  });

  it("an OpenRouter answer records route, latency, cost and no tools", async () => {
    const { clock, now } = makeClock();
    const deps = makeDeps({ now });
    vi.mocked(deps.openrouter!.chat.completions.create).mockImplementation(
      async () => {
        clock.t += 250;
        return completion("openai/gpt-4o-mini", "Azure");
      },
    );
    const c = prodCtx();
    await withAiCallContext(c, () => createAiChat(deps)(F, params));
    expect(c.calls).toHaveLength(1);
    expect(c.calls[0]).toMatchObject({
      route: "openrouter",
      fellBack: false,
      latencyMs: 250,
      costUsd: 0.0001,
      toolNames: [],
    });
    expect(c.calls[0].fallbackReason).toBeUndefined();
    expect(c.calls[0].timeToFirstTokenMs).toBeUndefined();
  });

  it("records the tool names the model called, never their arguments", async () => {
    const deps = makeDeps();
    vi.mocked(deps.openrouter!.chat.completions.create).mockResolvedValue(
      toolCompletion(["log_food", "search_recipes"]),
    );
    const c = prodCtx();
    await withAiCallContext(c, () => createAiChat(deps)(F, params));
    expect(c.calls[0].toolNames).toEqual(["log_food", "search_recipes"]);
    expect(JSON.stringify(c.calls)).not.toContain("never saved");
  });

  it("an OpenRouter failure answered by the Vertex backup is ONE record with its reason", async () => {
    const deps = makeDeps();
    vi.mocked(deps.openrouter!.chat.completions.create).mockRejectedValue(
      apiError(503),
    );
    const { cost: _cost, ...vertexUsage } = completion("x").usage;
    vi.mocked(deps.vertex!.chat.completions.create).mockResolvedValue({
      ...completion("google/gemini-3.8-flash"),
      usage: vertexUsage,
    });
    const c = prodCtx();
    await withAiCallContext(c, () => createAiChat(deps)(B, params));
    expect(c.calls).toHaveLength(1);
    expect(c.calls[0]).toMatchObject({
      route: "vertex",
      answeredProvider: "vertex",
      fellBack: true,
      fallbackReason: "transport",
    });
    // Vertex reports no price: left unset, never guessed.
    expect(c.calls[0].costUsd).toBeUndefined();
  });

  it("an open breaker is the fallback reason", async () => {
    const deps = makeDeps();
    for (let i = 0; i < 10; i++) deps.breaker.recordFailure();
    expect(deps.breaker.isOpen()).toBe(true);
    vi.mocked(deps.vertex!.chat.completions.create).mockResolvedValue(
      completion("google/gemini-3.8-flash"),
    );
    const c = prodCtx();
    await withAiCallContext(c, () => createAiChat(deps)(B, params));
    expect(c.calls[0]).toMatchObject({
      route: "vertex",
      fallbackReason: "circuit-open",
    });
  });

  it("both routes failing with the fallback on records one error and still throws", async () => {
    const { clock, now } = makeClock();
    const deps = makeDeps({ now });
    vi.mocked(deps.openrouter!.chat.completions.create).mockRejectedValue(
      apiError(503),
    );
    vi.mocked(deps.vertex!.chat.completions.create).mockImplementation(
      async () => {
        clock.t += 40;
        throw apiError(500, "vertex down");
      },
    );
    const c = prodCtx();
    await expect(
      withAiCallContext(c, () => createAiChat(deps)(B, params)),
    ).rejects.toThrow();
    expect(c.calls).toHaveLength(1);
    expect(c.calls[0]).toMatchObject({
      answeredModel: null,
      fellBack: true,
      fallbackReason: "transport",
      route: "vertex",
      error: { kind: "transport", moderated: false },
    });
    expect(c.calls[0].latencyMs).toBeGreaterThanOrEqual(40);
  });

  it("a config throw before any request is recorded too", async () => {
    const deps = makeDeps({ openrouter: null, vertex: null });
    const c = prodCtx();
    await expect(
      withAiCallContext(c, () => createAiChat(deps)(F, params)),
    ).rejects.toThrow();
    expect(c.calls).toHaveLength(1);
    expect(c.calls[0].error).toBeDefined();
  });

  it("a stream records time to first token (not the role-only chunk), tool names and cost", async () => {
    const { clock, now } = makeClock();
    const deps = makeDeps({ now });
    const toolDelta = (index: number, name?: string) => ({
      ...chunk(null),
      choices: [
        {
          index: 0,
          delta: {
            tool_calls: [
              {
                index,
                ...(name ? { id: `t${index}`, type: "function" } : {}),
                function: name
                  ? { name, arguments: "" }
                  : { arguments: '{"a":1}' },
              },
            ],
          },
          finish_reason: null,
        },
      ],
    });
    vi.mocked(deps.openrouter!.chat.completions.create).mockResolvedValue(
      timedStream(clock, 100, [
        chunk(null), // role only: +100
        chunk("Hi"), // first token: +200
        toolDelta(0, "log_food"),
        toolDelta(0), // argument fragment of the same call
        toolDelta(1, "get_day"),
        {
          ...chunk(null),
          choices: [],
          usage: { prompt_tokens: 3, completion_tokens: 4, cost: 0.003 },
        },
      ]),
    );
    const c = prodCtx();
    await withAiCallContext(c, async () =>
      collect(
        await createAiChat(deps)(F, { ...params, stream: true as const }),
      ),
    );
    expect(c.calls).toHaveLength(1);
    expect(c.calls[0]).toMatchObject({
      route: "openrouter",
      timeToFirstTokenMs: 200,
      latencyMs: 600,
      costUsd: 0.003,
      toolNames: ["log_food", "get_day"],
    });
  });

  it("a stream that fails after the first event records the error", async () => {
    const deps = makeDeps();
    vi.mocked(deps.openrouter!.chat.completions.create).mockResolvedValue(
      fakeStream([chunk("a"), apiError(502, "mid-stream")]).iterable,
    );
    const c = prodCtx();
    await expect(
      withAiCallContext(c, async () =>
        collect(
          await createAiChat(deps)(F, { ...params, stream: true as const }),
        ),
      ),
    ).rejects.toThrow();
    expect(c.calls).toHaveLength(1);
    expect(c.calls[0].error).toMatchObject({ kind: "transport" });
  });

  it("a stopped stream (consumer left) records no error", async () => {
    const deps = makeDeps();
    vi.mocked(deps.openrouter!.chat.completions.create).mockResolvedValue(
      fakeStream([chunk("a"), chunk("b")]).iterable,
    );
    const c = prodCtx();
    await withAiCallContext(c, async () => {
      for await (const _ of await createAiChat(deps)(F, {
        ...params,
        stream: true as const,
      }))
        break;
    });
    expect(c.calls).toHaveLength(1);
    expect(c.calls[0].error).toBeUndefined();
  });

  it("a Vertex-first row answered by OpenRouter after a Vertex failure says why", async () => {
    const deps = makeDeps();
    vi.mocked(deps.vertex!.chat.completions.create).mockRejectedValue(
      apiError(503),
    );
    vi.mocked(deps.openrouter!.chat.completions.create).mockResolvedValue(
      completion("google/gemini-3.8-flash", "Google"),
    );
    const c = prodCtx();
    await withAiCallContext(c, () => createAiChat(deps)(VF, params));
    expect(c.calls).toHaveLength(1);
    expect(c.calls[0]).toMatchObject({
      route: "openrouter",
      fellBack: true,
      fallbackReason: "transport",
    });
  });

  it("a Vertex-first row answered by Vertex records the vertex route", async () => {
    const deps = makeDeps();
    vi.mocked(deps.vertex!.chat.completions.create).mockResolvedValue(
      completion("google/gemini-3.8-flash"),
    );
    const c = prodCtx();
    await withAiCallContext(c, () => createAiChat(deps)(VF, params));
    expect(c.calls[0]).toMatchObject({ route: "vertex", fellBack: false });
  });

  it("an OpenRouter failure with no Vertex backup to try records the openrouter route, not a fallback", async () => {
    const deps = makeDeps({ vertex: null });
    vi.mocked(deps.openrouter!.chat.completions.create).mockRejectedValue(
      apiError(503),
    );
    const c = prodCtx();
    await expect(
      withAiCallContext(c, () => createAiChat(deps)(B, params)),
    ).rejects.toThrow();
    expect(c.calls).toHaveLength(1);
    expect(c.calls[0]).toMatchObject({
      route: "openrouter",
      fellBack: false,
      error: { kind: "transport" },
    });
    expect(c.calls[0].fallbackReason).toBeUndefined();
  });

  it("a Vertex-first row whose two routes both fail records the OpenRouter leg and why it was taken", async () => {
    const deps = makeDeps();
    vi.mocked(deps.vertex!.chat.completions.create).mockRejectedValue(
      apiError(503),
    );
    vi.mocked(deps.openrouter!.chat.completions.create).mockRejectedValue(
      apiError(502),
    );
    const c = prodCtx();
    await expect(
      withAiCallContext(c, () => createAiChat(deps)(VF, params)),
    ).rejects.toThrow();
    expect(c.calls).toHaveLength(1);
    expect(c.calls[0]).toMatchObject({
      route: "openrouter",
      fellBack: true,
      fallbackReason: "transport",
      error: { kind: "transport" },
    });
  });

  it("a Vertex-first row whose Vertex breaker is open says it fell back", async () => {
    const deps = makeDeps();
    for (let i = 0; i < 10; i++) deps.vertexBreaker.recordFailure();
    expect(deps.vertexBreaker.isOpen()).toBe(true);
    vi.mocked(deps.openrouter!.chat.completions.create).mockResolvedValue(
      completion("google/gemini-3.8-flash", "Google"),
    );
    const c = prodCtx();
    await withAiCallContext(c, () => createAiChat(deps)(VF, params));
    expect(c.calls[0]).toMatchObject({
      route: "openrouter",
      fellBack: true,
      fallbackReason: "circuit-open",
    });
  });

  it("time to first token is when the first token arrived, not when the caller began reading", async () => {
    const { clock, now } = makeClock();
    const deps = makeDeps({ now });
    vi.mocked(deps.openrouter!.chat.completions.create).mockResolvedValue(
      timedStream(clock, 100, [chunk("Hi"), chunk(" there")]),
    );
    const c = prodCtx();
    await withAiCallContext(c, async () => {
      const stream = await createAiChat(deps)(F, {
        ...params,
        stream: true as const,
      });
      clock.t += 400; // the caller does other work before reading
      await collect(stream);
    });
    expect(c.calls[0].timeToFirstTokenMs).toBe(100);
  });
});

// The "What was sent to AI" log: each route a request takes is recorded as it
// leaves, so a failed or stopped request is listed too.
describe("aiChat: the log of what was sent", () => {
  const V = "test-vertex-row" as unknown as AiFeature;
  const create = (client: AiChatDeps["openrouter"]) =>
    vi.mocked(client!.chat.completions.create);
  async function* chunks() {
    yield { model: "m", choices: [{ index: 0, delta: { content: "hi" } }] };
  }

  it("records OpenRouter and its host before the request leaves", async () => {
    const deps = makeDeps();
    create(deps.openrouter).mockImplementation(async () => {
      expect(deps.logSend).toHaveBeenCalledTimes(1);
      return completion("openai/gpt-4o-mini", "Azure");
    });
    await createAiChat(deps)(F, params);
    expect(vi.mocked(deps.logSend).mock.calls).toEqual([
      [F, ["openrouter", "azure"], undefined],
    ]);
  });

  it("adds Google when the backup takes over", async () => {
    const deps = makeDeps();
    create(deps.openrouter).mockRejectedValue(apiError(500));
    create(deps.vertex).mockResolvedValue(completion("gemini"));
    await createAiChat(deps)(F, params);
    expect(vi.mocked(deps.logSend).mock.calls).toEqual([
      [F, ["openrouter", "azure"], undefined],
      [F, ["google-vertex"], undefined],
    ]);
  });

  it("records both routes of a row that starts at Google", async () => {
    const deps = makeDeps();
    create(deps.vertex).mockRejectedValue(apiError(500));
    create(deps.openrouter).mockResolvedValue(completion("gemini"));
    await createAiChat(deps)(V, params);
    expect(vi.mocked(deps.logSend).mock.calls).toEqual([
      [V, ["google-vertex"], undefined],
      [V, ["openrouter", "google-vertex"], undefined],
    ]);
  });

  it("records streams on both routes", async () => {
    const deps = makeDeps();
    create(deps.openrouter).mockRejectedValue(apiError(500));
    create(deps.vertex).mockResolvedValue(chunks());
    await createAiChat(deps)(F, { ...params, stream: true });
    expect(vi.mocked(deps.logSend).mock.calls).toEqual([
      [F, ["openrouter", "azure"], undefined],
      [F, ["google-vertex"], undefined],
    ]);
  });

  it("keeps a request that was stopped", async () => {
    const deps = makeDeps();
    const controller = new AbortController();
    create(deps.openrouter).mockImplementation(async () => {
      controller.abort();
      throw new OpenAI.APIUserAbortError();
    });
    await expect(
      createAiChat(deps)(F, params, { signal: controller.signal }),
    ).rejects.toThrow();
    expect(deps.logSend).toHaveBeenCalledTimes(1);
  });

  it("passes the caller's exact kinds to the log on both routes, and never to the AI library", async () => {
    const deps = makeDeps();
    create(deps.openrouter).mockRejectedValue(apiError(500));
    create(deps.vertex).mockResolvedValue(completion("gemini"));
    const logged = {
      sent: ["message" as const],
      lookedUp: ["pantry" as const],
    };
    await createAiChat(deps)(F, params, { timeout: 5000, logged });
    expect(
      vi.mocked(deps.logSend).mock.calls.map(([, , kinds]) => kinds),
    ).toEqual([logged, logged]);
    for (const client of [deps.openrouter, deps.vertex]) {
      const options = create(client).mock.calls[0][1];
      expect(options).toMatchObject({ timeout: expect.any(Number) });
      expect(options).not.toHaveProperty("logged");
    }
  });

  it("records nothing for a route it skips", async () => {
    const deps = makeDeps({ openrouter: null });
    create(deps.vertex).mockResolvedValue(completion("gemini"));
    await createAiChat(deps)(F, params);
    expect(vi.mocked(deps.logSend).mock.calls).toEqual([
      [F, ["google-vertex"], undefined],
    ]);
  });
});
