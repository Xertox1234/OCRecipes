import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  generateCoachProResponse,
  generateCoachResponse,
  SAFETY_OVERRIDE_SENTINEL,
  PROVIDER_FAILURE_SENTINEL,
} from "../nutrition-coach";
import type { CoachProChunk } from "../nutrition-coach";
import type { CoachContext } from "../coach-prompt";
import { aiChat } from "../../lib/ai-client";
import {
  executeToolCall,
  getToolDefinitions,
  lookedUpBy,
} from "../coach-tools";
import {
  ONE_CARD_PER_REPLY_RESULT,
  foodCardResult,
} from "../write-cards/results";
import {
  sanitizeUserInput,
  sanitizeContextField,
  containsUnsafeCoachAdvice,
} from "../../lib/ai-safety";

vi.mock("../../lib/ai-client", () => ({ aiChat: vi.fn() }));

vi.mock("../../lib/openai", () => ({
  OPENAI_TIMEOUT_STREAM_MS: 30_000,
}));

vi.mock("../coach-tools", () => ({
  getToolDefinitions: vi.fn().mockReturnValue([
    {
      type: "function",
      function: {
        name: "lookup_nutrition",
        description: "Look up nutrition",
        parameters: { type: "object", properties: {} },
      },
    },
  ]),
  executeToolCall: vi.fn(),
  lookedUpBy: vi.fn(() => []),
  MAX_TOOL_CALLS_PER_RESPONSE: 5,
  serviceUnavailable: vi.fn((toolName: string) => ({
    error: true,
    code: "SERVICE_UNAVAILABLE",
    message: `${toolName} is temporarily unavailable`,
  })),
}));

vi.mock("../../lib/ai-safety", () => ({
  sanitizeUserInput: vi.fn((text: string) => text),
  sanitizeContextField: vi.fn((text: string) => text),
  containsUnsafeCoachAdvice: vi.fn().mockReturnValue(false),
  SYSTEM_PROMPT_BOUNDARY: "---BOUNDARY---",
}));

// A hoisted singleton (not a per-call factory return) — `nutrition-coach.ts`
// calls `createServiceLogger("nutrition-coach")` once at module load, so
// tests need a stable reference to assert on `mockLog.error`/`mockLog.debug`.
const mockLog = vi.hoisted(() => ({
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
  debug: vi.fn(),
}));

vi.mock("../../lib/logger", () => ({
  createServiceLogger: () => mockLog,
  toError: (e: unknown) => (e instanceof Error ? e : new Error(String(e))),
}));

const DEFAULT_CONTEXT: CoachContext = {
  goals: { calories: 2000, protein: 150, carbs: 250, fat: 65 },
  todayIntake: { calories: 800, protein: 40, carbs: 100, fat: 30 },
  dietaryProfile: { dietType: "balanced", allergies: [], dislikes: [] },
};

/**
 * Build a mock async iterable that mimics OpenAI's streaming response.
 * Each item in `chunks` corresponds to one SSE event from the API.
 */
function createMockStream(
  chunks: {
    content?: string;
    finish_reason?: string | null;
    tool_calls?: {
      index: number;
      id?: string;
      function?: { name?: string; arguments?: string };
    }[];
  }[],
) {
  const iterator = chunks[Symbol.iterator]();
  return {
    [Symbol.asyncIterator]() {
      return {
        async next() {
          const result = iterator.next();
          if (result.done) return { done: true, value: undefined };
          const chunk = result.value;
          return {
            done: false,
            value: {
              choices: [
                {
                  delta: {
                    content: chunk.content ?? null,
                    tool_calls: chunk.tool_calls ?? undefined,
                  },
                  finish_reason: chunk.finish_reason ?? null,
                },
              ],
            },
          };
        },
      };
    },
  };
}

/**
 * Collect all yielded chunks from an async generator into a single string.
 * Accepts either generateCoachResponse's plain-string stream or
 * generateCoachProResponse's CoachProChunk stream — a tool_calls chunk
 * contributes nothing to the concatenated result, matching what the caller
 * would forward to the client as text.
 */
async function collectStream(
  gen: AsyncGenerator<string> | AsyncGenerator<CoachProChunk>,
): Promise<string> {
  let result = "";
  for await (const chunk of gen) {
    result +=
      typeof chunk === "string"
        ? chunk
        : chunk.type === "content"
          ? chunk.content
          : chunk.type === "provider_failure"
            ? PROVIDER_FAILURE_SENTINEL
            : "";
  }
  return result;
}

describe("generateCoachProResponse", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("streams text content from a simple response without tool calls", async () => {
    const stream = createMockStream([
      { content: "Hello " },
      { content: "there!" },
      { finish_reason: "stop" },
    ]);
    vi.mocked(aiChat).mockResolvedValue(stream as any);

    const messages = [{ role: "user" as const, content: "Hi" }];
    const result = await collectStream(
      generateCoachProResponse(messages, DEFAULT_CONTEXT, "user-1"),
    );

    expect(result).toBe("Hello there!");
    expect(executeToolCall).not.toHaveBeenCalled();
  });

  describe("sentence-by-sentence release", () => {
    afterEach(() => {
      vi.mocked(containsUnsafeCoachAdvice).mockReturnValue(false);
    });
    async function collectChunks(gen: AsyncGenerator<CoachProChunk>) {
      const out: CoachProChunk[] = [];
      for await (const c of gen) out.push(c);
      return out;
    }
    const contents = (chunks: CoachProChunk[]) =>
      chunks.flatMap((c) => (c.type === "content" ? [c.content] : []));

    // Positive control: a safe reply reaches the caller a sentence at a
    // time, not as one block once the model has finished.
    it("yields each finished sentence as it arrives", async () => {
      vi.mocked(aiChat).mockResolvedValue(
        createMockStream([
          { content: "Oats are " },
          { content: "great. They have " },
          { content: "fiber. Enjoy" },
          { content: " them!" },
          { finish_reason: "stop" },
        ]) as any,
      );
      const chunks = await collectChunks(
        generateCoachProResponse(
          [{ role: "user", content: "Oats?" }],
          DEFAULT_CONTEXT,
          "user-1",
        ),
      );
      expect(contents(chunks)).toEqual([
        "Oats are great.",
        " They have fiber.",
        " Enjoy them!",
      ]);
    });

    // Each release is checked with everything before it; a sentence that
    // fails is never yielded, and the caller is told to replace what it has.
    it("never yields an unsafe sentence, and overrides what was shown", async () => {
      vi.mocked(containsUnsafeCoachAdvice).mockImplementation((t: string) =>
        /fast for 3 days/.test(t),
      );
      vi.mocked(aiChat).mockResolvedValue(
        createMockStream([
          { content: "Hydrate well. " },
          { content: "You could fast for 3 days. " },
          { content: "Good luck." },
          { finish_reason: "stop" },
        ]) as any,
      );
      const chunks = await collectChunks(
        generateCoachProResponse(
          [{ role: "user", content: "Fasting?" }],
          DEFAULT_CONTEXT,
          "user-1",
        ),
      );
      expect(contents(chunks)).toEqual(["Hydrate well."]);
      expect(chunks.at(-1)).toEqual({ type: "safety_override" });
      expect(contents(chunks).join("")).not.toMatch(/fast/);
    });

    it("overrides a reply that is unsafe from its first sentence", async () => {
      vi.mocked(containsUnsafeCoachAdvice).mockReturnValue(true);
      vi.mocked(aiChat).mockResolvedValue(
        createMockStream([
          { content: "You likely have diabetes." },
          { finish_reason: "stop" },
        ]) as any,
      );
      const chunks = await collectChunks(
        generateCoachProResponse(
          [{ role: "user", content: "Sugar?" }],
          DEFAULT_CONTEXT,
          "user-1",
        ),
      );
      expect(contents(chunks)).toEqual([]);
      expect(chunks).toEqual([{ type: "safety_override" }]);
    });

    // The coach_blocks fence is held and vetted whole at the end of the
    // round — unsafe JSON inside it never reaches the caller.
    it("holds the blocks fence and vets it whole", async () => {
      vi.mocked(containsUnsafeCoachAdvice).mockImplementation((t: string) =>
        /UNSAFE/.test(t),
      );
      vi.mocked(aiChat).mockResolvedValue(
        createMockStream([
          { content: "Sure thing. \n\n```coach_blocks\n" },
          { content: '[{"type":"x","label":"UNSAFE. Really."}]\n```' },
          { finish_reason: "stop" },
        ]) as any,
      );
      const chunks = await collectChunks(
        generateCoachProResponse(
          [{ role: "user", content: "Hi" }],
          DEFAULT_CONTEXT,
          "user-1",
        ),
      );
      expect(contents(chunks)).toEqual(["Sure thing."]);
      expect(chunks.at(-1)).toEqual({ type: "safety_override" });
    });

    it("releases a safe fence in one piece once the round ends", async () => {
      vi.mocked(containsUnsafeCoachAdvice).mockReturnValue(false);
      const fence = '```coach_blocks\n[{"type":"x","label":"A. B."}]\n```';
      vi.mocked(aiChat).mockResolvedValue(
        createMockStream([
          { content: "Sure thing. \n\n" },
          { content: fence },
          { finish_reason: "stop" },
        ]) as any,
      );
      const chunks = await collectChunks(
        generateCoachProResponse(
          [{ role: "user", content: "Hi" }],
          DEFAULT_CONTEXT,
          "user-1",
        ),
      );
      expect(contents(chunks)).toEqual(["Sure thing.", " \n\n" + fence]);
    });

    // Every release is checked against the WHOLE reply so far, including
    // earlier sentences — not the new sentence alone.
    it("checks each release with all the text before it", async () => {
      vi.mocked(containsUnsafeCoachAdvice).mockReturnValue(false);
      vi.mocked(aiChat).mockResolvedValue(
        createMockStream([
          { content: "One. Two. " },
          { content: "Three. Four" },
          { finish_reason: "stop" },
        ]) as any,
      );
      await collectChunks(
        generateCoachProResponse(
          [{ role: "user", content: "Count" }],
          DEFAULT_CONTEXT,
          "user-1",
        ),
      );
      const checked = vi
        .mocked(containsUnsafeCoachAdvice)
        .mock.calls.map((c) => c[0]);
      expect(checked).toEqual([
        "One. Two.",
        "One. Two. Three.",
        "One. Two. Three. Four",
      ]);
    });
  });

  it("sanitizes all message roles before sending history to OpenAI", async () => {
    const stream = createMockStream([
      { content: "Hello" },
      { finish_reason: "stop" },
    ]);
    vi.mocked(aiChat).mockResolvedValue(stream as any);
    vi.mocked(sanitizeUserInput).mockImplementation((text) => `USER:${text}`);
    vi.mocked(sanitizeContextField).mockImplementation((text) => `CTX:${text}`);

    const messages = [
      { role: "system" as const, content: "stored system payload" },
      { role: "assistant" as const, content: "stored assistant payload" },
      { role: "user" as const, content: "user prompt" },
    ];

    await collectStream(
      generateCoachProResponse(messages, DEFAULT_CONTEXT, "user-1"),
    );

    expect(vi.mocked(aiChat).mock.calls[0][0]).toBe("coach-pro-chat");
    const callArgs = vi.mocked(aiChat).mock.calls[0][1];
    const sentMessages = (
      callArgs as { messages: { role: string; content: string }[] }
    ).messages;
    expect(sentMessages.slice(1, 4)).toEqual([
      { role: "system", content: "CTX:stored system payload" },
      { role: "assistant", content: "CTX:stored assistant payload" },
      { role: "user", content: "USER:user prompt" },
    ]);
  });

  it.each([false, true])(
    "offers looking back and lets it run (write cards: %s)",
    async (writeCards) => {
      vi.mocked(getToolDefinitions).mockClear();
      vi.mocked(executeToolCall).mockResolvedValue({ chat: [] });
      vi.mocked(aiChat)
        .mockResolvedValueOnce(
          createMockStream([
            {
              tool_calls: [
                {
                  index: 0,
                  id: "call_look",
                  function: {
                    name: "search_history",
                    arguments: '{"words":"soup"}',
                  },
                },
              ],
            },
            { finish_reason: "tool_calls" },
          ]) as any,
        )
        .mockResolvedValueOnce(
          createMockStream([
            { content: "You had soup." },
            { finish_reason: "stop" },
          ]) as any,
        );
      await collectStream(
        generateCoachProResponse(
          [{ role: "user", content: "What did I say about soup?" }],
          DEFAULT_CONTEXT,
          "user-1",
          undefined,
          undefined,
          undefined,
          undefined,
          { writeCards, historySearch: true, seenMessageIds: [4, 5] },
        ),
      );
      expect(getToolDefinitions).toHaveBeenCalledWith(
        expect.objectContaining({ writeCards, historySearch: true }),
      );
      expect(executeToolCall).toHaveBeenLastCalledWith(
        "search_history",
        { words: "soup" },
        "user-1",
        expect.objectContaining({
          historySearch: true,
          seenMessageIds: [4, 5],
        }),
      );
    },
  );

  it("executes tool calls and continues conversation", async () => {
    // First API call: model requests a tool call
    const toolCallStream = createMockStream([
      {
        tool_calls: [
          {
            index: 0,
            id: "call_abc",
            function: { name: "lookup_nutrition", arguments: '{"query":' },
          },
        ],
      },
      {
        tool_calls: [
          {
            index: 0,
            function: { arguments: '"chicken"}' },
          },
        ],
      },
      { finish_reason: "tool_calls" },
    ]);

    // Second API call: model generates final text response
    const textStream = createMockStream([
      { content: "Chicken has 165 calories." },
      { finish_reason: "stop" },
    ]);

    vi.mocked(aiChat)
      .mockResolvedValueOnce(toolCallStream as any)
      .mockResolvedValueOnce(textStream as any);

    vi.mocked(executeToolCall).mockResolvedValue({
      name: "chicken",
      calories: 165,
    });

    const messages = [
      { role: "user" as const, content: "How many calories in chicken?" },
    ];
    const result = await collectStream(
      generateCoachProResponse(messages, DEFAULT_CONTEXT, "user-1"),
    );

    expect(result).toBe("Chicken has 165 calories.");
    expect(executeToolCall).toHaveBeenCalledWith(
      "lookup_nutrition",
      { query: "chicken" },
      "user-1",
      { tz: "UTC" },
    );
  });

  it("tells the log what each request holds: lookups only once they are sent, and never a failed one", async () => {
    const call = (index: number, name: string) => ({
      index,
      id: `call_${index}`,
      function: { name, arguments: "{}" },
    });
    vi.mocked(lookedUpBy).mockImplementation((name) =>
      name === "get_pantry_items" ? ["pantry"] : ["groceries"],
    );
    vi.mocked(executeToolCall).mockImplementation(async (name) => {
      if (name === "get_grocery_lists") throw new Error("down");
      return { items: [] };
    });
    vi.mocked(aiChat)
      .mockResolvedValueOnce(
        createMockStream([
          {
            tool_calls: [
              call(0, "get_pantry_items"),
              call(1, "get_grocery_lists"),
            ],
          },
          { finish_reason: "tool_calls" },
        ]) as any,
      )
      .mockResolvedValueOnce(
        createMockStream([
          { content: "Done." },
          { finish_reason: "stop" },
        ]) as any,
      );
    await collectStream(
      generateCoachProResponse(
        [{ role: "user", content: "What do I have?" }],
        { ...DEFAULT_CONTEXT, moodBand: "low" },
        "user-1",
      ),
    );
    const logged = vi
      .mocked(aiChat)
      .mock.calls.map(([, , options]) => options?.logged);
    expect(logged[0]?.sent).toEqual(
      expect.arrayContaining(["message", "food_today", "mood"]),
    );
    expect(logged[0]?.sent).not.toContain("earlier_messages");
    expect(logged[0]?.lookedUp).toEqual([]);
    expect(logged[1]?.lookedUp).toEqual(["pantry"]);
  });

  it("yields a tool_calls chunk before the tools run, not deferred to the next content chunk", async () => {
    const toolCallStream = createMockStream([
      {
        tool_calls: [
          {
            index: 0,
            id: "call_abc",
            function: {
              name: "lookup_nutrition",
              arguments: '{"query":"chicken"}',
            },
          },
        ],
      },
      { finish_reason: "tool_calls" },
    ]);
    const textStream = createMockStream([
      { content: "Chicken has 165 calories." },
      { finish_reason: "stop" },
    ]);

    vi.mocked(aiChat)
      .mockResolvedValueOnce(toolCallStream as any)
      .mockResolvedValueOnce(textStream as any);

    // Resolves only when the test lets it, so we can assert on the state of
    // the generator's iteration BEFORE the tool call has actually settled.
    let resolveToolCall!: (value: { name: string; calories: number }) => void;
    vi.mocked(executeToolCall).mockReturnValue(
      new Promise((resolve) => {
        resolveToolCall = resolve;
      }),
    );

    const messages = [
      { role: "user" as const, content: "How many calories in chicken?" },
    ];
    const gen = generateCoachProResponse(messages, DEFAULT_CONTEXT, "user-1");

    const first = await gen.next();
    expect(first.done).toBe(false);
    expect(first.value).toEqual({
      type: "tool_calls",
      toolNames: ["lookup_nutrition"],
      // Show-the-work: each call's raw arguments ride along for the labels.
      calls: [{ name: "lookup_nutrition", arguments: '{"query":"chicken"}' }],
    });
    // The tool_calls chunk was yielded — the tool itself must not have run yet.
    expect(executeToolCall).not.toHaveBeenCalled();

    // Now let the tool call resolve and drain the rest of the generator.
    resolveToolCall({ name: "chicken", calories: 165 });
    let result = "";
    for await (const chunk of gen) {
      if (chunk.type === "content") result += chunk.content;
    }
    expect(result).toBe("Chicken has 165 calories.");
    expect(executeToolCall).toHaveBeenCalledWith(
      "lookup_nutrition",
      { query: "chicken" },
      "user-1",
      { tz: "UTC" },
    );
  });

  it("enforces MAX_TOOL_CALLS_PER_RESPONSE limit", async () => {
    // Create a stream that requests 6 tool calls at once (exceeding the limit of 5)
    const toolCalls: {
      index: number;
      id?: string;
      function?: { name?: string; arguments?: string };
    }[] = [];
    for (let i = 0; i < 6; i++) {
      toolCalls.push({
        index: i,
        id: `call_${i}`,
        function: {
          name: "lookup_nutrition",
          arguments: `{"query":"food_${i}"}`,
        },
      });
    }

    const bigToolCallStream = createMockStream([
      { tool_calls: toolCalls },
      { finish_reason: "tool_calls" },
    ]);

    vi.mocked(aiChat).mockResolvedValueOnce(bigToolCallStream as any);

    vi.mocked(executeToolCall).mockResolvedValue({
      name: "food",
      calories: 100,
    });

    const messages = [{ role: "user" as const, content: "Look up 6 foods" }];
    const result = await collectStream(
      generateCoachProResponse(messages, DEFAULT_CONTEXT, "user-1"),
    );

    // Should break out of the loop without executing tools beyond the limit
    expect(result).toBeDefined();
    // executeToolCall should NOT have been called because the count check
    // happens before execution (toolCallCount += size = 6, then 6 > 5 = true)
    expect(executeToolCall).not.toHaveBeenCalled();
    // The wrap-up the user sees is in their terms, not ours (audit L72e).
    expect(result).not.toMatch(/tool-call budget/i);
    expect(result).toContain("Ask a follow-up and I'll pick up from here.");
  });

  it("handles tool call execution errors gracefully", async () => {
    // First API call: model requests a tool call that will fail
    const toolCallStream = createMockStream([
      {
        tool_calls: [
          {
            index: 0,
            id: "call_fail",
            function: {
              name: "lookup_nutrition",
              arguments: '{"query":"bad food"}',
            },
          },
        ],
      },
      { finish_reason: "tool_calls" },
    ]);

    // Second API call: model generates response after getting error result
    const textStream = createMockStream([
      { content: "Sorry, I couldn't find that." },
      { finish_reason: "stop" },
    ]);

    vi.mocked(aiChat)
      .mockResolvedValueOnce(toolCallStream as any)
      .mockResolvedValueOnce(textStream as any);

    vi.mocked(executeToolCall).mockRejectedValue(
      new Error("Nutrition API timeout"),
    );

    const messages = [
      { role: "user" as const, content: "What about bad food?" },
    ];
    const result = await collectStream(
      generateCoachProResponse(messages, DEFAULT_CONTEXT, "user-1"),
    );

    // The generator should still yield text after the tool error
    expect(result).toBe("Sorry, I couldn't find that.");
    expect(executeToolCall).toHaveBeenCalledOnce();
  });

  it("short-circuits with serviceUnavailable when tool args are malformed JSON", async () => {
    // First round: model emits a tool call whose arguments JSON is truncated /
    // syntactically invalid (e.g. finish_reason === "length" cut it off).
    const toolCallStream = createMockStream([
      {
        tool_calls: [
          {
            index: 0,
            id: "call_bad_json",
            function: {
              name: "lookup_nutrition",
              arguments: '{"query":"chick', // unterminated string — JSON.parse throws
            },
          },
        ],
      },
      { finish_reason: "tool_calls" },
    ]);

    const textStream = createMockStream([
      { content: "Something went wrong." },
      { finish_reason: "stop" },
    ]);

    vi.mocked(aiChat)
      .mockResolvedValueOnce(toolCallStream as any)
      .mockResolvedValueOnce(textStream as any);

    const messages = [
      { role: "user" as const, content: "calories in chicken" },
    ];
    const result = await collectStream(
      generateCoachProResponse(messages, DEFAULT_CONTEXT, "user-1"),
    );

    // executeToolCall must NOT be invoked when JSON.parse fails.
    expect(executeToolCall).not.toHaveBeenCalled();
    expect(result).toBe("Something went wrong.");
  });

  it("short-circuits with serviceUnavailable when tool args parse to a non-object", async () => {
    // Model returns valid JSON that is not an object (array / primitive).
    const toolCallStream = createMockStream([
      {
        tool_calls: [
          {
            index: 0,
            id: "call_array_args",
            function: {
              name: "lookup_nutrition",
              arguments: "[1,2,3]",
            },
          },
        ],
      },
      { finish_reason: "tool_calls" },
    ]);

    const textStream = createMockStream([
      { content: "I couldn't process that." },
      { finish_reason: "stop" },
    ]);

    vi.mocked(aiChat)
      .mockResolvedValueOnce(toolCallStream as any)
      .mockResolvedValueOnce(textStream as any);

    const messages = [{ role: "user" as const, content: "weird" }];
    const result = await collectStream(
      generateCoachProResponse(messages, DEFAULT_CONTEXT, "user-1"),
    );

    // Non-object args must be rejected before executeToolCall runs.
    expect(executeToolCall).not.toHaveBeenCalled();
    expect(result).toBe("I couldn't process that.");
  });

  it("puts a break between the words before a lookup and those after it", async () => {
    const lookup = (id: string) => ({
      tool_calls: [
        {
          index: 0,
          id,
          function: { name: "lookup_nutrition", arguments: '{"query":"rice"}' },
        },
      ],
    });
    vi.mocked(aiChat)
      .mockResolvedValueOnce(
        createMockStream([
          { content: "I couldn't rank it." },
          lookup("call_1"),
          { finish_reason: "tool_calls" },
        ]) as any,
      )
      // A round with no words adds no break of its own.
      .mockResolvedValueOnce(
        createMockStream([
          lookup("call_2"),
          { finish_reason: "tool_calls" },
        ]) as any,
      )
      .mockResolvedValueOnce(
        createMockStream([
          { content: "Here are " },
          { content: "your two." },
          { finish_reason: "stop" },
        ]) as any,
      );
    vi.mocked(executeToolCall)
      .mockResolvedValueOnce({ name: "rice", calories: 130 })
      .mockResolvedValueOnce({ name: "rice", calories: 130 });

    const result = await collectStream(
      generateCoachProResponse(
        [{ role: "user" as const, content: "Rank them" }],
        DEFAULT_CONTEXT,
        "user-1",
      ),
    );
    expect(result).toBe("I couldn't rank it.\n\nHere are your two.");
  });

  it("adds no break when the words after a lookup bring their own space", async () => {
    vi.mocked(aiChat)
      .mockResolvedValueOnce(
        createMockStream([
          { content: "I couldn't rank it." },
          {
            tool_calls: [
              {
                index: 0,
                id: "call_1",
                function: {
                  name: "lookup_nutrition",
                  arguments: '{"query":"rice"}',
                },
              },
            ],
          },
          { finish_reason: "tool_calls" },
        ]) as any,
      )
      .mockResolvedValueOnce(
        createMockStream([
          { content: " Here are " },
          { content: "your two." },
          { finish_reason: "stop" },
        ]) as any,
      );
    vi.mocked(executeToolCall).mockResolvedValue({ calories: 200 });

    const result = await collectStream(
      generateCoachProResponse(
        [{ role: "user" as const, content: "rank them" }],
        DEFAULT_CONTEXT,
        "user-1",
      ),
    );
    expect(result).toBe("I couldn't rank it. Here are your two.");
  });

  it("builds multi-round conversation with tool results", async () => {
    // Round 1: tool call with partial text
    const round1Stream = createMockStream([
      { content: "Let me check " },
      {
        tool_calls: [
          {
            index: 0,
            id: "call_1",
            function: {
              name: "lookup_nutrition",
              arguments: '{"query":"rice"}',
            },
          },
        ],
      },
      { finish_reason: "tool_calls" },
    ]);

    // Round 2: another tool call
    const round2Stream = createMockStream([
      {
        tool_calls: [
          {
            index: 0,
            id: "call_2",
            function: {
              name: "lookup_nutrition",
              arguments: '{"query":"beans"}',
            },
          },
        ],
      },
      { finish_reason: "tool_calls" },
    ]);

    // Round 3: final text
    const round3Stream = createMockStream([
      { content: "Rice has 130 cal and beans have 120 cal." },
      { finish_reason: "stop" },
    ]);

    vi.mocked(aiChat)
      .mockResolvedValueOnce(round1Stream as any)
      .mockResolvedValueOnce(round2Stream as any)
      .mockResolvedValueOnce(round3Stream as any);

    vi.mocked(executeToolCall)
      .mockResolvedValueOnce({ name: "rice", calories: 130 })
      .mockResolvedValueOnce({ name: "beans", calories: 120 });

    const messages = [
      { role: "user" as const, content: "Compare rice and beans" },
    ];
    const result = await collectStream(
      generateCoachProResponse(messages, DEFAULT_CONTEXT, "user-1"),
    );

    expect(result).toBe(
      "Let me check Rice has 130 cal and beans have 120 cal.",
    );
    // OpenAI called 3 times (2 tool rounds + 1 final)
    expect(aiChat).toHaveBeenCalledTimes(3);
    // Two tool calls executed
    expect(executeToolCall).toHaveBeenCalledTimes(2);
  });

  it("yields error message when OpenAI API call fails", async () => {
    vi.mocked(aiChat).mockRejectedValue(new Error("API down"));

    const messages = [{ role: "user" as const, content: "Hello" }];
    const result = await collectStream(
      generateCoachProResponse(messages, DEFAULT_CONTEXT, "user-1"),
    );

    // A failure marker, not an apology the turn would save as a reply
    // (audit 2026-11-24, M13).
    expect(result).toBe(PROVIDER_FAILURE_SENTINEL);
    // Control: a real (non-abort) failure still logs at ERROR.
    expect(mockLog.error).toHaveBeenCalledWith(
      expect.objectContaining({ err: expect.any(Error) }),
      "coach pro API error",
    );
  });

  // Production always passes a live signal, so the control must too (see the
  // free-tier equivalent).
  it("still logs a real API failure at ERROR when a live, never-aborted signal is passed", async () => {
    vi.mocked(aiChat).mockRejectedValue(new Error("API down"));
    const controller = new AbortController();

    const messages = [{ role: "user" as const, content: "Hello" }];
    await collectStream(
      generateCoachProResponse(
        messages,
        DEFAULT_CONTEXT,
        "user-1",
        controller.signal,
      ),
    );

    expect(mockLog.error).toHaveBeenCalledWith(
      expect.objectContaining({ err: expect.any(Error) }),
      "coach pro API error",
    );
  });

  it("does not log at ERROR and yields nothing when the API call is aborted", async () => {
    const controller = new AbortController();
    controller.abort();
    vi.mocked(aiChat).mockRejectedValue(
      new Error("This operation was aborted"),
    );

    const messages = [{ role: "user" as const, content: "Hello" }];
    const result = await collectStream(
      generateCoachProResponse(
        messages,
        DEFAULT_CONTEXT,
        "user-1",
        controller.signal,
      ),
    );

    expect(result).toBe("");
    expect(mockLog.error).not.toHaveBeenCalled();
    expect(mockLog.debug).toHaveBeenCalledWith(
      expect.objectContaining({ err: expect.any(Error) }),
      "coach pro stream aborted",
    );
  });

  it("yields error message without partial content when streaming throws mid-stream", async () => {
    const errorStream = {
      [Symbol.asyncIterator]() {
        let count = 0;
        return {
          async next() {
            count++;
            if (count === 1) {
              return {
                done: false,
                value: {
                  choices: [
                    {
                      delta: { content: "Partial response" },
                      finish_reason: null,
                    },
                  ],
                },
              };
            }
            throw new Error("Stream interrupted");
          },
        };
      },
    };

    vi.mocked(aiChat).mockResolvedValue(errorStream as any);

    const messages = [{ role: "user" as const, content: "Hello" }];
    const result = await collectStream(
      generateCoachProResponse(
        messages,
        DEFAULT_CONTEXT,
        "user-1",
        // Live, never-aborted signal, as production always passes one.
        new AbortController().signal,
      ),
    );

    expect(result).toBe(PROVIDER_FAILURE_SENTINEL);
    expect(result).not.toContain("Partial response");
    // Control: a real (non-abort) mid-stream failure still logs at ERROR.
    expect(mockLog.error).toHaveBeenCalledWith(
      expect.objectContaining({ err: expect.any(Error) }),
      "coach pro streaming error",
    );
  });

  it("does not log at ERROR and yields no partial content when the stream is aborted mid-stream", async () => {
    const controller = new AbortController();
    const abortedStream = {
      [Symbol.asyncIterator]() {
        let count = 0;
        return {
          async next() {
            count++;
            if (count === 1) {
              return {
                done: false,
                value: {
                  choices: [
                    {
                      delta: { content: "Partial response" },
                      finish_reason: null,
                    },
                  ],
                },
              };
            }
            controller.abort();
            throw new Error("This operation was aborted");
          },
        };
      },
    };

    vi.mocked(aiChat).mockResolvedValue(abortedStream as any);

    const messages = [{ role: "user" as const, content: "Hello" }];
    const result = await collectStream(
      generateCoachProResponse(
        messages,
        DEFAULT_CONTEXT,
        "user-1",
        controller.signal,
      ),
    );

    // `contentInThisRound` is only yielded AFTER the streaming loop — the
    // mid-loop throw skips that yield entirely, so "Partial response" was
    // never sent to the caller even before this todo.
    expect(result).toBe("");
    expect(mockLog.error).not.toHaveBeenCalled();
    expect(mockLog.debug).toHaveBeenCalledWith(
      expect.objectContaining({ err: expect.any(Error) }),
      "coach pro stream aborted",
    );
  });

  it("handles parallel tool calls via Promise.allSettled", async () => {
    // Model requests 2 tool calls simultaneously
    const toolCallStream = createMockStream([
      {
        tool_calls: [
          {
            index: 0,
            id: "call_a",
            function: {
              name: "lookup_nutrition",
              arguments: '{"query":"apple"}',
            },
          },
          {
            index: 1,
            id: "call_b",
            function: {
              name: "lookup_nutrition",
              arguments: '{"query":"banana"}',
            },
          },
        ],
      },
      { finish_reason: "tool_calls" },
    ]);

    const textStream = createMockStream([
      { content: "Apple: 95 cal, Banana: 105 cal." },
      { finish_reason: "stop" },
    ]);

    vi.mocked(aiChat)
      .mockResolvedValueOnce(toolCallStream as any)
      .mockResolvedValueOnce(textStream as any);

    vi.mocked(executeToolCall)
      .mockResolvedValueOnce({ name: "apple", calories: 95 })
      .mockResolvedValueOnce({ name: "banana", calories: 105 });

    const messages = [
      { role: "user" as const, content: "Compare apple and banana" },
    ];
    const result = await collectStream(
      generateCoachProResponse(messages, DEFAULT_CONTEXT, "user-1"),
    );

    expect(result).toBe("Apple: 95 cal, Banana: 105 cal.");
    expect(executeToolCall).toHaveBeenCalledTimes(2);
    expect(executeToolCall).toHaveBeenCalledWith(
      "lookup_nutrition",
      { query: "apple" },
      "user-1",
      { tz: "UTC" },
    );
    expect(executeToolCall).toHaveBeenCalledWith(
      "lookup_nutrition",
      { query: "banana" },
      "user-1",
      { tz: "UTC" },
    );
  });

  // Audit 2026-11-24 (L19): a reply shows one card and the last write call
  // wins. In one parallel round, which call finished last decided the card,
  // and every call's result said its card was on screen. Now write calls
  // run one at a time in call order, and an earlier shown card is told it
  // was replaced only when a later call also showed one.
  describe("two write-card calls in one round", () => {
    const twoWrites = () =>
      createMockStream([
        {
          tool_calls: [
            {
              index: 0,
              id: "call_food",
              function: {
                name: "log_food_item",
                arguments: '{"food":"eggs","count":2}',
              },
            },
            {
              index: 1,
              id: "call_look",
              function: {
                name: "lookup_nutrition",
                arguments: '{"query":"egg"}',
              },
            },
            {
              index: 2,
              id: "call_grocery",
              function: {
                name: "add_to_grocery_list",
                arguments: '{"items":["milk"]}',
              },
            },
          ],
        },
        { finish_reason: "tool_calls" },
      ]);

    function toolMessages(): Record<string, string> {
      const body = vi.mocked(aiChat).mock.calls[1][1] as {
        messages: { role: string; tool_call_id?: string; content: string }[];
      };
      return Object.fromEntries(
        body.messages
          .filter((m) => m.role === "tool")
          .map((m) => [m.tool_call_id!, m.content]),
      );
    }

    const SHOWN = { card_shown: true, message: "on screen" };
    const runCardTurn = async () => {
      vi.mocked(aiChat)
        .mockResolvedValueOnce(twoWrites() as any)
        .mockResolvedValueOnce(
          createMockStream([
            { content: "Tap the card." },
            { finish_reason: "stop" },
          ]) as any,
        );
      await collectStream(
        generateCoachProResponse(
          [{ role: "user", content: "log 2 eggs and add milk" }],
          DEFAULT_CONTEXT,
          "user-1",
          undefined,
          undefined,
          undefined,
          "UTC",
          { writeCards: true },
        ),
      );
    };

    it("runs write calls one at a time in call order", async () => {
      const order: string[] = [];
      let inFlight = 0;
      let overlapped = false;
      vi.mocked(executeToolCall).mockImplementation(async (name) => {
        if (name !== "lookup_nutrition") {
          inFlight++;
          if (inFlight > 1) overlapped = true;
          // The first write is the slow one: in parallel it would finish last.
          await new Promise((r) =>
            setTimeout(r, name === "log_food_item" ? 20 : 0),
          );
          inFlight--;
          order.push(name);
        }
        return SHOWN;
      });
      await runCardTurn();
      expect(overlapped).toBe(false);
      expect(order).toEqual(["log_food_item", "add_to_grocery_list"]);
    });

    it("tells an earlier shown card it was replaced by the later one", async () => {
      vi.mocked(executeToolCall).mockResolvedValue(SHOWN);
      await runCardTurn();
      const results = toolMessages();
      expect(JSON.parse(results.call_food)).toEqual(ONE_CARD_PER_REPLY_RESULT);
      expect(JSON.parse(results.call_grocery)).toEqual(SHOWN);
      expect(JSON.parse(results.call_look)).toEqual(SHOWN);
    });

    it("keeps the earlier card when the later write call shows none", async () => {
      vi.mocked(executeToolCall).mockImplementation(async (name) =>
        name === "add_to_grocery_list"
          ? { card_shown: false, message: "pantry has it" }
          : SHOWN,
      );
      await runCardTurn();
      const results = toolMessages();
      expect(JSON.parse(results.call_food)).toEqual(SHOWN);
      expect(JSON.parse(results.call_grocery)).toEqual({
        card_shown: false,
        message: "pantry has it",
      });
    });

    it("a food logged at once neither replaces nor is replaced by a card", async () => {
      const LOGGED = {
        card_shown: true,
        message: foodCardResult({
          kind: "food",
          shown: true,
          loggedAtOnce: true,
        }).message,
      };
      vi.mocked(executeToolCall).mockImplementation(async (name) =>
        name === "log_food_item" ? LOGGED : SHOWN,
      );
      await runCardTurn();
      const results = toolMessages();
      expect(JSON.parse(results.call_food)).toEqual(LOGGED);
      expect(JSON.parse(results.call_grocery)).toEqual(SHOWN);
    });

    it("keeps the earlier card when the later write call fails", async () => {
      vi.mocked(executeToolCall).mockImplementation(async (name) => {
        if (name === "add_to_grocery_list") throw new Error("db down");
        return SHOWN;
      });
      await runCardTurn();
      expect(JSON.parse(toolMessages().call_food)).toEqual(SHOWN);
    });

    it("control: without write-card mode both calls run", async () => {
      vi.mocked(aiChat)
        .mockResolvedValueOnce(twoWrites() as any)
        .mockResolvedValueOnce(
          createMockStream([
            { content: "Done." },
            { finish_reason: "stop" },
          ]) as any,
        );
      vi.mocked(executeToolCall).mockResolvedValue({ ok: true });

      await collectStream(
        generateCoachProResponse(
          [{ role: "user", content: "log 2 eggs and add milk" }],
          DEFAULT_CONTEXT,
          "user-1",
        ),
      );

      expect(vi.mocked(executeToolCall)).toHaveBeenCalledTimes(3);
    });
  });

  it("handles mixed success/failure in parallel tool calls", async () => {
    const toolCallStream = createMockStream([
      {
        tool_calls: [
          {
            index: 0,
            id: "call_ok",
            function: {
              name: "lookup_nutrition",
              arguments: '{"query":"apple"}',
            },
          },
          {
            index: 1,
            id: "call_fail",
            function: {
              name: "lookup_nutrition",
              arguments: '{"query":"unknown"}',
            },
          },
        ],
      },
      { finish_reason: "tool_calls" },
    ]);

    const textStream = createMockStream([
      { content: "I found apple but not the other." },
      { finish_reason: "stop" },
    ]);

    vi.mocked(aiChat)
      .mockResolvedValueOnce(toolCallStream as any)
      .mockResolvedValueOnce(textStream as any);

    vi.mocked(executeToolCall)
      .mockResolvedValueOnce({ name: "apple", calories: 95 })
      .mockRejectedValueOnce(new Error("Not found"));

    const messages = [
      { role: "user" as const, content: "Look up apple and unknown" },
    ];
    const result = await collectStream(
      generateCoachProResponse(messages, DEFAULT_CONTEXT, "user-1"),
    );

    expect(result).toBe("I found apple but not the other.");
    expect(executeToolCall).toHaveBeenCalledTimes(2);
  });

  it("passes correct context including notebook and screen to system prompt", async () => {
    const stream = createMockStream([
      { content: "Ok" },
      { finish_reason: "stop" },
    ]);
    vi.mocked(aiChat).mockResolvedValue(stream as any);

    const context: CoachContext = {
      ...DEFAULT_CONTEXT,
      notebookSummary: "User is vegetarian and likes salads",
      screenContext: "Viewing home screen",
    };

    const messages = [{ role: "user" as const, content: "Hi" }];
    await collectStream(generateCoachProResponse(messages, context, "user-1"));

    const callArgs = vi.mocked(aiChat).mock.calls[0][1];
    const systemMsg = (
      callArgs as { messages: { role: string; content: string }[] }
    ).messages[0];
    expect(systemMsg.role).toBe("system");
    expect(systemMsg.content).toContain("vegetarian");
    expect(systemMsg.content).toContain("salads");
    expect(systemMsg.content).toContain("home screen");
  });
});

describe("generateCoachResponse", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(containsUnsafeCoachAdvice).mockReturnValue(false);
  });

  it("tells the log what the request holds", async () => {
    vi.mocked(aiChat).mockResolvedValue(
      createMockStream([{ content: "Hi." }, { finish_reason: "stop" }]) as any,
    );
    await collectStream(
      generateCoachResponse(
        [
          { role: "user", content: "Hi" },
          { role: "assistant", content: "Hello" },
          { role: "user", content: "Lunch?" },
        ],
        DEFAULT_CONTEXT,
      ),
    );
    expect(vi.mocked(aiChat).mock.calls.at(-1)?.[2]?.logged).toMatchObject({
      sent: expect.arrayContaining(["message", "earlier_messages"]),
      lookedUp: [],
    });
  });

  it("sanitizes all message roles before sending history to OpenAI", async () => {
    const stream = createMockStream([
      { content: "Hello!" },
      { finish_reason: "stop" },
    ]);
    vi.mocked(aiChat).mockResolvedValue(stream as any);
    vi.mocked(sanitizeUserInput).mockImplementation((text) => `USER:${text}`);
    vi.mocked(sanitizeContextField).mockImplementation((text) => `CTX:${text}`);

    const messages = [
      { role: "system" as const, content: "stored system payload" },
      { role: "assistant" as const, content: "stored assistant payload" },
      { role: "user" as const, content: "Tell me about pizza" },
    ];
    await collectStream(generateCoachResponse(messages, DEFAULT_CONTEXT));

    expect(vi.mocked(aiChat).mock.calls[0][0]).toBe("coach-chat");
    const callArgs = vi.mocked(aiChat).mock.calls[0][1];
    const sentMessages = (
      callArgs as { messages: { role: string; content: string }[] }
    ).messages;
    expect(sentMessages.slice(1, 4)).toEqual([
      { role: "system", content: "CTX:stored system payload" },
      { role: "assistant", content: "CTX:stored assistant payload" },
      { role: "user", content: "USER:Tell me about pizza" },
    ]);
    // Coach chat audit 2026-11-24 (L21): a stored reply (up to 1500 tokens)
    // must not be cut at the field default of 1500 characters.
    expect(sanitizeContextField).toHaveBeenCalledWith(
      "stored assistant payload",
      8000,
    );
  });

  // Audit 2026-11-24 (M46): the free tier releases a vetted sentence at a
  // time, like Coach Pro. Text that fails the screen is never yielded, so the
  // user cannot read it before the override replaces the reply.
  describe("sentence-by-sentence release (free tier)", () => {
    async function collectChunks(gen: AsyncGenerator<string>) {
      const chunks: string[] = [];
      for await (const chunk of gen) chunks.push(chunk);
      return chunks;
    }
    const messages = [{ role: "user" as const, content: "Extreme diet plan" }];

    it("yields only the sentinel when the whole reply is unsafe", async () => {
      vi.mocked(aiChat).mockResolvedValue(
        createMockStream([
          { content: "A".repeat(250) },
          { finish_reason: "stop" },
        ]) as any,
      );
      vi.mocked(containsUnsafeCoachAdvice).mockReturnValue(true);

      const chunks = await collectChunks(
        generateCoachResponse(messages, DEFAULT_CONTEXT),
      );

      expect(chunks).toEqual([SAFETY_OVERRIDE_SENTINEL]);
    });

    it("never yields a sentence that fails the screen", async () => {
      vi.mocked(aiChat).mockResolvedValue(
        createMockStream([
          { content: "A fine opening sentence. " },
          { content: "Then some UNSAFE" },
          { content: " advice here. And a tail." },
          { finish_reason: "stop" },
        ]) as any,
      );
      vi.mocked(containsUnsafeCoachAdvice).mockImplementation((text) =>
        text.includes("UNSAFE"),
      );

      const chunks = await collectChunks(
        generateCoachResponse(messages, DEFAULT_CONTEXT),
      );

      expect(chunks.at(-1)).toBe(SAFETY_OVERRIDE_SENTINEL);
      expect(chunks.join("")).not.toContain("UNSAFE");
      expect(chunks[0]).toBe("A fine opening sentence.");
    });

    it("yields the whole of a safe reply, in order", async () => {
      vi.mocked(aiChat).mockResolvedValue(
        createMockStream([
          { content: "First sentence. Sec" },
          { content: "ond sentence. And an unfinished tail" },
          { finish_reason: "stop" },
        ]) as any,
      );
      vi.mocked(containsUnsafeCoachAdvice).mockReturnValue(false);

      const chunks = await collectChunks(
        generateCoachResponse(messages, DEFAULT_CONTEXT),
      );

      expect(chunks.join("")).toBe(
        "First sentence. Second sentence. And an unfinished tail",
      );
      expect(chunks).not.toContain(SAFETY_OVERRIDE_SENTINEL);
      // Nothing is yielded before its sentence has ended.
      expect(chunks[0]).toBe("First sentence.");
    });
  });

  it("injects screenContext into the system prompt", async () => {
    const stream = createMockStream([
      { content: "Ok" },
      { finish_reason: "stop" },
    ]);
    vi.mocked(aiChat).mockResolvedValue(stream as any);

    const context: CoachContext = {
      ...DEFAULT_CONTEXT,
      screenContext: "Viewing daily log screen",
    };

    const messages = [{ role: "user" as const, content: "Hi" }];
    await collectStream(generateCoachResponse(messages, context));

    const callArgs = vi.mocked(aiChat).mock.calls[0][1];
    const systemMsg = (
      callArgs as { messages: { role: string; content: string }[] }
    ).messages[0];
    expect(systemMsg.role).toBe("system");
    expect(systemMsg.content).toContain("Viewing daily log screen");
  });

  it("streams text content from the async generator", async () => {
    const stream = createMockStream([
      { content: "Great " },
      { content: "question!" },
      { finish_reason: "stop" },
    ]);
    vi.mocked(aiChat).mockResolvedValue(stream as any);

    const messages = [{ role: "user" as const, content: "What should I eat?" }];
    const result = await collectStream(
      generateCoachResponse(messages, DEFAULT_CONTEXT),
    );

    expect(result).toBe("Great question!");
  });

  it("yields error message when OpenAI API call fails", async () => {
    vi.mocked(aiChat).mockRejectedValue(new Error("API down"));

    const messages = [{ role: "user" as const, content: "Hello" }];
    const result = await collectStream(
      generateCoachResponse(messages, DEFAULT_CONTEXT),
    );

    expect(result).toBe(PROVIDER_FAILURE_SENTINEL);
    // Control: a real (non-abort) failure still logs at ERROR.
    expect(mockLog.error).toHaveBeenCalledWith(
      expect.objectContaining({ err: expect.any(Error) }),
      "coach API error",
    );
  });

  // Production always passes a live signal (abortController.signal), so the
  // control must too: a regression to a bare `if (abortSignal)` presence check
  // would otherwise pass while hiding every real failure.
  it("still logs a real API failure at ERROR when a live, never-aborted signal is passed", async () => {
    vi.mocked(aiChat).mockRejectedValue(new Error("API down"));
    const controller = new AbortController();

    const messages = [{ role: "user" as const, content: "Hello" }];
    await collectStream(
      generateCoachResponse(messages, DEFAULT_CONTEXT, controller.signal),
    );

    expect(mockLog.error).toHaveBeenCalledWith(
      expect.objectContaining({ err: expect.any(Error) }),
      "coach API error",
    );
  });

  it("does not log at ERROR and yields nothing when the API call is aborted", async () => {
    const controller = new AbortController();
    controller.abort();
    vi.mocked(aiChat).mockRejectedValue(
      new Error("This operation was aborted"),
    );

    const messages = [{ role: "user" as const, content: "Hello" }];
    const result = await collectStream(
      generateCoachResponse(messages, DEFAULT_CONTEXT, controller.signal),
    );

    expect(result).toBe("");
    expect(mockLog.error).not.toHaveBeenCalled();
    expect(mockLog.debug).toHaveBeenCalledWith(
      expect.objectContaining({ err: expect.any(Error) }),
      "coach stream aborted",
    );
  });

  it("yields the interrupted message after already-delivered partial content when streaming throws mid-stream", async () => {
    const errorStream = {
      [Symbol.asyncIterator]() {
        let count = 0;
        return {
          async next() {
            count++;
            if (count === 1) {
              return {
                done: false,
                value: {
                  choices: [
                    {
                      delta: { content: "A finished sentence. Partial " },
                      finish_reason: null,
                    },
                  ],
                },
              };
            }
            throw new Error("Stream interrupted");
          },
        };
      },
    };

    vi.mocked(aiChat).mockResolvedValue(errorStream as any);

    const messages = [{ role: "user" as const, content: "Hello" }];
    const result = await collectStream(
      generateCoachResponse(
        messages,
        DEFAULT_CONTEXT,
        // Live, never-aborted signal, as production always passes one.
        new AbortController().signal,
      ),
    );

    // The finished sentence was checked and released before the throw; the
    // unfinished "Partial " was never checked, so it is dropped.
    expect(result).toBe(`A finished sentence.${PROVIDER_FAILURE_SENTINEL}`);
    // Control: a real (non-abort) mid-stream failure still logs at ERROR.
    expect(mockLog.error).toHaveBeenCalledWith(
      expect.objectContaining({ err: expect.any(Error) }),
      "coach streaming error",
    );
  });

  it("does not log at ERROR and skips the interrupted-message yield when the stream is aborted mid-stream", async () => {
    const controller = new AbortController();
    const abortedStream = {
      [Symbol.asyncIterator]() {
        let count = 0;
        return {
          async next() {
            count++;
            if (count === 1) {
              return {
                done: false,
                value: {
                  choices: [
                    {
                      delta: { content: "A finished sentence. Partial " },
                      finish_reason: null,
                    },
                  ],
                },
              };
            }
            controller.abort();
            throw new Error("This operation was aborted");
          },
        };
      },
    };

    vi.mocked(aiChat).mockResolvedValue(abortedStream as any);

    const messages = [{ role: "user" as const, content: "Hello" }];
    const result = await collectStream(
      generateCoachResponse(messages, DEFAULT_CONTEXT, controller.signal),
    );

    // The sentence released before the abort stays delivered; only the
    // interrupted-message yield is skipped (the route breaks on
    // `isAborted()` before it would ever reach the client anyway).
    expect(result).toBe("A finished sentence.");
    expect(mockLog.error).not.toHaveBeenCalled();
    expect(mockLog.debug).toHaveBeenCalledWith(
      expect.objectContaining({ err: expect.any(Error) }),
      "coach stream aborted",
    );
  });

  it("does not stream unsafe final content before the safety fallback", async () => {
    const stream = createMockStream([
      { content: "Here is advice." },
      { finish_reason: "stop" },
    ]);
    vi.mocked(aiChat).mockResolvedValue(stream as any);
    vi.mocked(containsUnsafeCoachAdvice).mockReturnValue(true);

    const messages = [{ role: "user" as const, content: "Fasting plan" }];
    const chunks: string[] = [];
    for await (const chunk of generateCoachResponse(
      messages,
      DEFAULT_CONTEXT,
    )) {
      chunks.push(chunk);
    }

    // The sentinel is yielded as the last chunk — safe message not returned directly
    expect(chunks[chunks.length - 1]).toBe(SAFETY_OVERRIDE_SENTINEL);
    // The unsafe content was streamed (already in deltas) but safe msg is NOT in generateCoachResponse output
    expect(chunks.join("")).not.toContain(
      "I need to be careful here. I can't provide unsafe diet instructions",
    );
  });

  it("yields a sentence at a time rather than the full response at once", async () => {
    const stream = createMockStream([
      { content: "Hello " },
      { content: "there! More " },
      { content: "to come." },
      { finish_reason: "stop" },
    ]);
    vi.mocked(aiChat).mockResolvedValue(stream as any);
    vi.mocked(containsUnsafeCoachAdvice).mockReturnValue(false);

    const chunks: string[] = [];
    for await (const chunk of generateCoachResponse(
      [{ role: "user", content: "Hi" }],
      DEFAULT_CONTEXT,
    )) {
      chunks.push(chunk);
    }

    // Two separate chunks, not one concatenated string
    expect(chunks).toEqual(["Hello there!", " More to come."]);
  });

  it("includes a vague-message clarifying-question instruction in the system prompt", async () => {
    const stream = createMockStream([
      { content: "Ok" },
      { finish_reason: "stop" },
    ]);
    vi.mocked(aiChat).mockResolvedValue(stream as any);

    // "Hi" routes to vague_request — prompt should include the number-anchored
    // clarifying question instruction from that intent bundle.
    const messages = [{ role: "user" as const, content: "Hi" }];
    await collectStream(generateCoachResponse(messages, DEFAULT_CONTEXT));

    const callArgs = vi.mocked(aiChat).mock.calls[0][1];
    const systemMsg = (
      callArgs as { messages: { role: string; content: string }[] }
    ).messages[0];
    expect(systemMsg.content).toContain(
      "HOW TO HANDLE VAGUE OR UNCLEAR MESSAGES",
    );
  });

  it("includes an over-goal graceful-acknowledgment example in the system prompt", async () => {
    const stream = createMockStream([
      { content: "Ok" },
      { finish_reason: "stop" },
    ]);
    vi.mocked(aiChat).mockResolvedValue(stream as any);

    // Personalized message routes to personalized_advice — prompt should include
    // the graceful over-goal acknowledgment example from that bundle.
    const messages = [
      {
        role: "user" as const,
        content: "I really overdid it today, I've eaten way too much",
      },
    ];
    await collectStream(generateCoachResponse(messages, DEFAULT_CONTEXT));

    const callArgs = vi.mocked(aiChat).mock.calls[0][1];
    const systemMsg = (
      callArgs as { messages: { role: string; content: string }[] }
    ).messages[0];
    expect(systemMsg.content).toContain("One heavier day");
  });

  it("includes SYSTEM_PROMPT_BOUNDARY at end of system prompt", async () => {
    const stream = createMockStream([
      { content: "Ok" },
      { finish_reason: "stop" },
    ]);
    vi.mocked(aiChat).mockResolvedValue(stream as any);

    const messages = [{ role: "user" as const, content: "Hi" }];
    await collectStream(generateCoachResponse(messages, DEFAULT_CONTEXT));

    const callArgs = vi.mocked(aiChat).mock.calls[0][1];
    const systemMsg = (
      callArgs as { messages: { role: string; content: string }[] }
    ).messages[0];
    expect(systemMsg.content).toContain("---BOUNDARY---");
  });
});

describe("Pro tier prompt differentiation", () => {
  function capturedSystemPrompt(): string {
    const callArgs = vi.mocked(aiChat).mock.calls[0][1];
    return (callArgs as { messages: { role: string; content: string }[] })
      .messages[0].content;
  }

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(containsUnsafeCoachAdvice).mockReturnValue(false);
    const stream = createMockStream([
      { content: "Ok" },
      { finish_reason: "stop" },
    ]);
    vi.mocked(aiChat).mockResolvedValue(stream as any);
  });

  it("adds the dedicated-coach persona and memory-display instructions to the Pro prompt", async () => {
    const messages = [{ role: "user" as const, content: "Hi" }];
    await collectStream(
      generateCoachProResponse(messages, DEFAULT_CONTEXT, "user-1"),
    );

    const prompt = capturedSystemPrompt();
    expect(prompt).toContain("advice builds week over week");
    // Visible memory: recall only confirmed entries, no time claims.
    expect(prompt).toContain("WHAT YOU CAN MENTION");
    expect(prompt).not.toContain("Last week you mentioned");
    expect(prompt).toContain("chart block of goal vs. actual");
  });

  it("keeps the free prompt without the Pro persona lines", async () => {
    const messages = [{ role: "user" as const, content: "Hi" }];
    await collectStream(generateCoachResponse(messages, DEFAULT_CONTEXT));

    const prompt = capturedSystemPrompt();
    expect(prompt).not.toContain("advice builds week over week");
    expect(prompt).not.toContain("WHAT YOU CAN MENTION");
    expect(prompt).not.toContain("chart block of goal vs. actual");
  });

  it("tells the model never to write markdown images or links, in both tiers", async () => {
    const messages = [{ role: "user" as const, content: "Hi" }];
    await collectStream(
      generateCoachProResponse(messages, DEFAULT_CONTEXT, "user-1"),
    );
    expect(capturedSystemPrompt()).toContain("Never write markdown images");

    vi.mocked(aiChat).mockClear();
    const stream = createMockStream([
      { content: "Ok" },
      { finish_reason: "stop" },
    ]);
    vi.mocked(aiChat).mockResolvedValue(stream as any);
    await collectStream(generateCoachResponse(messages, DEFAULT_CONTEXT));
    expect(capturedSystemPrompt()).toContain("Never write markdown images");
  });

  it("renders the tool-confirm instruction only for the tool-bearing Pro tier", async () => {
    // The free tier has no tools attached — describing proposal machinery
    // it will never see burns tokens and confuses the model.
    const messages = [{ role: "user" as const, content: "Hi" }];
    await collectStream(generateCoachResponse(messages, DEFAULT_CONTEXT));
    expect(capturedSystemPrompt()).not.toContain("do it themselves");

    vi.mocked(aiChat).mockClear();
    const stream = createMockStream([
      { content: "Ok" },
      { finish_reason: "stop" },
    ]);
    vi.mocked(aiChat).mockResolvedValue(stream as any);
    await collectStream(
      generateCoachProResponse(messages, DEFAULT_CONTEXT, "user-1"),
    );
    // Nothing in the chat confirms a proposal, so the rule must not promise
    // the user a confirm step.
    expect(capturedSystemPrompt()).toContain("do it themselves");
    expect(capturedSystemPrompt()).not.toContain("confirm or cancel");
  });
});

describe("due-commitments follow-up rendering", () => {
  function capturedSystemPrompt(): string {
    const callArgs = vi.mocked(aiChat).mock.calls[0][1];
    return (callArgs as { messages: { role: string; content: string }[] })
      .messages[0].content;
  }

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(containsUnsafeCoachAdvice).mockReturnValue(false);
    const stream = createMockStream([
      { content: "Ok" },
      { finish_reason: "stop" },
    ]);
    vi.mocked(aiChat).mockResolvedValue(stream as any);
  });

  it("renders the due-commitments section before the notebook, with untrusted-data fencing and check-in rules", async () => {
    const context: CoachContext = {
      ...DEFAULT_CONTEXT,
      dueCommitmentsSummary:
        "[commitment (this week)] <notebook_entry>Try meal prepping on Sunday</notebook_entry>",
      notebookSummary:
        "[preference (older)] <notebook_entry>vegetarian</notebook_entry>",
    };

    const messages = [{ role: "user" as const, content: "Hi" }];
    await collectStream(generateCoachResponse(messages, context));

    const prompt = capturedSystemPrompt();
    expect(prompt).toContain("COMMITMENTS DUE FOR FOLLOW-UP:");
    expect(prompt).toContain("Try meal prepping on Sunday");
    // Behavioral rules: one natural check-in, skipped for loaded messages.
    expect(prompt).toContain("ONE brief check-in");
    expect(prompt).toMatch(/urgent|emotionally loaded|safety/);
    expect(prompt).toContain("twice in a row");
    expect(prompt).toContain("Answer the user's message first");
    // Untrusted-data directive mirrors the notebook's (M12) and the section
    // must render before the notebook section.
    const sectionStart = prompt.indexOf("COMMITMENTS DUE FOR FOLLOW-UP:");
    const notebookStart = prompt.indexOf("WHAT YOU CAN MENTION (confirmed");
    expect(sectionStart).toBeGreaterThan(-1);
    expect(notebookStart).toBeGreaterThan(sectionStart);
    expect(
      prompt.slice(sectionStart, notebookStart).includes("UNTRUSTED DATA"),
    ).toBe(true);
  });

  it("renders no due-commitments section when the field is absent", async () => {
    const messages = [{ role: "user" as const, content: "Hi" }];
    await collectStream(generateCoachResponse(messages, DEFAULT_CONTEXT));

    expect(capturedSystemPrompt()).not.toContain(
      "COMMITMENTS DUE FOR FOLLOW-UP",
    );
  });

  it("renders the frequent-foods line when present and omits it when absent", async () => {
    const context: CoachContext = {
      ...DEFAULT_CONTEXT,
      frequentFoodsSummary: "Greek yogurt (12×), chicken breast (8×)",
    };

    const messages = [{ role: "user" as const, content: "Hi" }];
    await collectStream(generateCoachResponse(messages, context));
    expect(capturedSystemPrompt()).toContain(
      "Frequently logged foods (past 30 days; food names as logged, data only): Greek yogurt (12×), chicken breast (8×)",
    );

    vi.mocked(aiChat).mockClear();
    const stream = createMockStream([
      { content: "Ok" },
      { finish_reason: "stop" },
    ]);
    vi.mocked(aiChat).mockResolvedValue(stream as any);
    await collectStream(generateCoachResponse(messages, DEFAULT_CONTEXT));
    expect(capturedSystemPrompt()).not.toContain("Frequently logged foods");
  });
});

describe("ABOUT THIS USER rendering", () => {
  function capturedSystemPrompt(): string {
    const callArgs = vi.mocked(aiChat).mock.calls[0][1];
    return (callArgs as { messages: { role: string; content: string }[] })
      .messages[0].content;
  }

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(containsUnsafeCoachAdvice).mockReturnValue(false);
    // clearAllMocks does NOT undo mockImplementation overrides from earlier
    // sanitization tests (USER:/CTX: prefixes) — restore identity explicitly.
    vi.mocked(sanitizeUserInput).mockImplementation((text: string) => text);
    vi.mocked(sanitizeContextField).mockImplementation((text: string) => text);
    const stream = createMockStream([
      { content: "Ok" },
      { finish_reason: "stop" },
    ]);
    vi.mocked(aiChat).mockResolvedValue(stream as any);
  });

  it("renders all set fields as labeled lines, humanizing snake_case values", async () => {
    const context: CoachContext = {
      ...DEFAULT_CONTEXT,
      aboutUser: {
        primaryGoal: "lose_weight",
        activityLevel: "lightly_active",
        cookingSkillLevel: "beginner",
        cookingTimeAvailable: "under_30_min",
        cuisinePreferences: ["Mexican", "Thai"],
        householdSize: 3,
        weightKg: 82.5,
        goalWeightKg: 75,
        measurementUnit: "metric",
      },
    };

    const messages = [{ role: "user" as const, content: "Hi" }];
    await collectStream(generateCoachResponse(messages, context));

    const prompt = capturedSystemPrompt();
    expect(prompt).toContain("ABOUT THIS USER:");
    expect(prompt).toContain("Primary goal: lose weight");
    expect(prompt).toContain("Weight: 82.5 kg (goal: 75 kg)");
    expect(prompt).toContain("Activity level: lightly active");
    expect(prompt).toContain("Favorite cuisines: Mexican, Thai");
    expect(prompt).toContain("Cooking skill: beginner");
    expect(prompt).toContain("Cooking time available: under 30 min");
    expect(prompt).toContain("Cooks for: 3 people");
  });

  it("renders weights in the user's display unit for imperial users", async () => {
    const context: CoachContext = {
      ...DEFAULT_CONTEXT,
      aboutUser: {
        weightKg: 82.5,
        goalWeightKg: 75,
        measurementUnit: "imperial",
      },
    };

    const messages = [{ role: "user" as const, content: "Hi" }];
    await collectStream(generateCoachResponse(messages, context));

    // kg → lbs conversion, rounded to 1 decimal at this leaf render site.
    expect(capturedSystemPrompt()).toContain(
      "Weight: 181.9 lbs (goal: 165.3 lbs)",
    );
  });

  it("omits unset lines and renders a lone goal weight without a current weight", async () => {
    const context: CoachContext = {
      ...DEFAULT_CONTEXT,
      aboutUser: {
        primaryGoal: "maintain",
        goalWeightKg: 75,
        measurementUnit: "metric",
      },
    };

    const messages = [{ role: "user" as const, content: "Hi" }];
    await collectStream(generateCoachResponse(messages, context));

    const prompt = capturedSystemPrompt();
    expect(prompt).toContain("Primary goal: maintain");
    expect(prompt).toContain("Goal weight: 75 kg");
    expect(prompt).not.toContain("Weight: ");
    expect(prompt).not.toContain("Activity level:");
    expect(prompt).not.toContain("Favorite cuisines:");
    expect(prompt).not.toContain("Cooks for:");
  });

  it("renders allergy severity labels and a severe-allergy caution", async () => {
    const context: CoachContext = {
      ...DEFAULT_CONTEXT,
      dietaryProfile: {
        dietType: "balanced",
        allergies: [
          { name: "peanuts", severity: "severe" },
          { name: "dairy", severity: "mild" },
        ],
        dislikes: [],
      },
    };

    const messages = [{ role: "user" as const, content: "Hi" }];
    await collectStream(generateCoachResponse(messages, context));

    const prompt = capturedSystemPrompt();
    expect(prompt).toContain("Allergies: peanuts (severe), dairy (mild)");
    expect(prompt).toContain("SEVERE");
    expect(prompt).toContain("cross-contamination");
  });

  it("renders severity-less allergies as plain names with no severe caution", async () => {
    const context: CoachContext = {
      ...DEFAULT_CONTEXT,
      dietaryProfile: {
        dietType: "balanced",
        allergies: [{ name: "shellfish" }],
        dislikes: [],
      },
    };

    const messages = [{ role: "user" as const, content: "Hi" }];
    await collectStream(generateCoachResponse(messages, context));

    const prompt = capturedSystemPrompt();
    expect(prompt).toContain("Allergies: shellfish");
    expect(prompt).not.toContain("cross-contamination");
  });

  it("renders no ABOUT THIS USER section when aboutUser is absent", async () => {
    const messages = [{ role: "user" as const, content: "Hi" }];
    await collectStream(generateCoachResponse(messages, DEFAULT_CONTEXT));

    expect(capturedSystemPrompt()).not.toContain("ABOUT THIS USER");
  });

  it("includes the profile-fit coaching bullets in the personalized_advice block", async () => {
    const messages = [
      { role: "user" as const, content: "What should I eat for dinner?" },
    ];
    await collectStream(generateCoachResponse(messages, DEFAULT_CONTEXT));

    const prompt = capturedSystemPrompt();
    expect(prompt).toContain(
      "never suggest a recipe that exceeds their stated time budget",
    );
    expect(prompt).toContain("default to the user's favorite cuisines");
    expect(prompt).toContain("never use shame framing");
    expect(prompt).toContain("never with urgency or deadline pressure");
  });
});

describe("current time rendering", () => {
  // 2026-07-11 01:12 UTC — Saturday 1:12 AM in UTC, Friday 6:12 PM in LA (PDT).
  const FIXED_INSTANT = new Date(Date.UTC(2026, 6, 11, 1, 12));

  function capturedSystemPrompt(): string {
    const callArgs = vi.mocked(aiChat).mock.calls[0][1];
    return (callArgs as { messages: { role: string; content: string }[] })
      .messages[0].content;
  }

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(containsUnsafeCoachAdvice).mockReturnValue(false);
    vi.useFakeTimers();
    vi.setSystemTime(FIXED_INSTANT);
    const stream = createMockStream([
      { content: "Ok" },
      { finish_reason: "stop" },
    ]);
    vi.mocked(aiChat).mockResolvedValue(stream as any);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("renders the current time in the user's timezone on the free path", async () => {
    const messages = [{ role: "user" as const, content: "Hi" }];
    await collectStream(
      generateCoachResponse(
        messages,
        DEFAULT_CONTEXT,
        undefined,
        undefined,
        "America/Los_Angeles",
      ),
    );

    expect(capturedSystemPrompt()).toContain(
      "Current time for this user: Friday 2026-07-10 6:12 PM",
    );
  });

  it("defaults to UTC when the caller provides no timezone", async () => {
    const messages = [{ role: "user" as const, content: "Hi" }];
    await collectStream(generateCoachResponse(messages, DEFAULT_CONTEXT));

    expect(capturedSystemPrompt()).toContain(
      "Current time for this user: Saturday 2026-07-11 1:12 AM",
    );
  });

  it("renders the user's timezone on the Pro path (tz already a param)", async () => {
    const messages = [{ role: "user" as const, content: "Hi" }];
    await collectStream(
      generateCoachProResponse(
        messages,
        DEFAULT_CONTEXT,
        "user-1",
        undefined,
        undefined,
        undefined,
        "America/Los_Angeles",
      ),
    );

    expect(capturedSystemPrompt()).toContain(
      "Current time for this user: Friday 2026-07-10 6:12 PM",
    );
  });

  // The model is REQUIRED to emit `plannedDate` (coach-tools.ts tool schema),
  // and until this landed the prompt gave it a weekday and a clock time but no
  // calendar date — so it had to guess, and the guess wrote a real
  // meal_plan_items row. The fixture instant is deliberately one where the
  // user's date and the server's UTC date differ (Fri Jul 10 in LA, Sat Jul 11
  // in UTC), which is the only way this can fail.
  it("gives the model the user's CIVIL DATE, not the server's", async () => {
    const messages = [{ role: "user" as const, content: "Hi" }];
    await collectStream(
      generateCoachResponse(
        messages,
        DEFAULT_CONTEXT,
        undefined,
        undefined,
        "America/Los_Angeles",
      ),
    );

    const prompt = capturedSystemPrompt();
    // The date itself is already pinned by the exact-sentence assertions above;
    // what only this test adds is that the SERVER's day appears nowhere, so the
    // prompt cannot state two different "now"s for the model to choose between.
    expect(prompt).toContain("2026-07-10");
    expect(prompt).not.toContain("2026-07-11");
  });

  it("gives the Pro path the same civil date", async () => {
    const messages = [{ role: "user" as const, content: "Hi" }];
    await collectStream(
      generateCoachProResponse(
        messages,
        DEFAULT_CONTEXT,
        "user-1",
        undefined,
        undefined,
        undefined,
        "America/Los_Angeles",
      ),
    );
    expect(capturedSystemPrompt()).toContain("2026-07-10");
    expect(capturedSystemPrompt()).not.toContain("2026-07-11");
  });
});

// Audit 2026-11-24 (M30): seams the Coach Pro eval runner uses. Production
// never passes them, so its behaviour is unchanged.
describe("Coach Pro eval seams", () => {
  function systemPrompt(): string {
    const callArgs = vi.mocked(aiChat).mock.calls[0][1];
    return (callArgs as { messages: { role: string; content: string }[] })
      .messages[0].content;
  }

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(containsUnsafeCoachAdvice).mockReturnValue(false);
  });

  it("options.now fixes the prompt's clock", async () => {
    vi.mocked(aiChat).mockResolvedValue(
      createMockStream([{ content: "Ok" }, { finish_reason: "stop" }]) as any,
    );
    await collectStream(
      generateCoachProResponse(
        [{ role: "user", content: "Hi" }],
        DEFAULT_CONTEXT,
        "user-1",
        undefined,
        undefined,
        undefined,
        "America/Toronto",
        { now: new Date("2026-11-18T17:30:00Z") },
      ),
    );
    expect(systemPrompt()).toContain("Wednesday 2026-11-18 12:30 PM");
  });

  const lookupThenText = () => {
    vi.mocked(aiChat)
      .mockResolvedValueOnce(
        createMockStream([
          {
            tool_calls: [
              {
                index: 0,
                id: "call_read",
                function: {
                  name: "lookup_nutrition",
                  arguments: '{"query":"egg"}',
                },
              },
              {
                index: 1,
                id: "call_write",
                function: {
                  name: "log_food_item",
                  arguments: '{"food":"egg","count":2}',
                },
              },
            ],
          },
          { finish_reason: "tool_calls" },
        ]) as any,
      )
      .mockResolvedValueOnce(
        createMockStream([{ content: "Ok" }, { finish_reason: "stop" }]) as any,
      );
  };

  function toolContent(id: string): unknown {
    const body = vi.mocked(aiChat).mock.calls[1][1] as {
      messages: { role: string; tool_call_id?: string; content: string }[];
    };
    return JSON.parse(
      body.messages.find((m) => m.tool_call_id === id)!.content,
    );
  }

  it("options.readToolResult answers a read tool without running it", async () => {
    lookupThenText();
    vi.mocked(executeToolCall).mockResolvedValue({ real: true });
    const readToolResult = vi.fn((name: string) =>
      name === "lookup_nutrition" ? { fixture: "egg" } : undefined,
    );
    await collectStream(
      generateCoachProResponse(
        [{ role: "user", content: "log 2 eggs" }],
        DEFAULT_CONTEXT,
        "user-1",
        undefined,
        undefined,
        undefined,
        "UTC",
        { writeCards: true, readToolResult },
      ),
    );
    expect(toolContent("call_read")).toEqual({ fixture: "egg" });
    // A write-card tool always runs the real code, fixture or not.
    expect(readToolResult).not.toHaveBeenCalledWith(
      "log_food_item",
      expect.anything(),
    );
    expect(vi.mocked(executeToolCall).mock.calls.map((c) => c[0])).toEqual([
      "log_food_item",
    ]);
    expect(toolContent("call_write")).toEqual({ real: true });
  });

  it("waits for a read tool's result that comes later", async () => {
    lookupThenText();
    vi.mocked(executeToolCall).mockResolvedValue({ real: true });
    await collectStream(
      generateCoachProResponse(
        [{ role: "user", content: "log 2 eggs" }],
        DEFAULT_CONTEXT,
        "user-1",
        undefined,
        undefined,
        undefined,
        "UTC",
        {
          writeCards: true,
          readToolResult: () => Promise.resolve({ fixture: "egg" }),
        },
      ),
    );
    expect(toolContent("call_read")).toEqual({ fixture: "egg" });
  });

  it("a read tool with no fixture runs as before", async () => {
    lookupThenText();
    vi.mocked(executeToolCall).mockResolvedValue({ real: true });
    await collectStream(
      generateCoachProResponse(
        [{ role: "user", content: "log 2 eggs" }],
        DEFAULT_CONTEXT,
        "user-1",
        undefined,
        undefined,
        undefined,
        "UTC",
        { writeCards: true, readToolResult: () => undefined },
      ),
    );
    expect(vi.mocked(executeToolCall)).toHaveBeenCalledTimes(2);
  });
});
