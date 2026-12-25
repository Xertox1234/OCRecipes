import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { Response } from "express";
import type { ChatMessage } from "@shared/schema";
import type { AuthenticatedRequest } from "../../middleware/auth";
import { storage } from "../../storage";
import {
  isRecipeFinderEnabled,
  isRecipeOfferEnabled,
  decideRecipeChefEntry,
  isActionCurrent,
  classifyTurn,
} from "../../services/recipe-finder";
import type { TurnFeatures } from "../../services/chat-turn";
import { admitTurn, type AdmitTurnArgs } from "../chat-admit";
import {
  installAiSendWriter,
  logAiSend,
  resetAiSendLogForTests,
} from "../../lib/ai-send-log";
import { runForUser } from "../../lib/request-context";
import { buildCoachBrief } from "../../services/coach-brief";
import type { RenderedBrief } from "@shared/lib/opening-brief";

vi.mock("../../storage", () => ({
  storage: {
    getChatMessages: vi.fn(),
    createFinderUserMessage: vi.fn(),
    createChatMessageWithLimitCheck: vi.fn(),
    createChatMessage: vi.fn(),
    acknowledgeReminders: vi.fn(),
  },
}));

vi.mock("../../services/coach-brief", () => ({
  buildCoachBrief: vi.fn(),
}));

vi.mock("../../services/recipe-finder", () => ({
  isRecipeFinderEnabled: vi.fn(),
  isRecipeOfferEnabled: vi.fn(),
  decideRecipeChefEntry: vi.fn(),
  getLatestFinderBlock: vi.fn(() => null),
  isActionCurrent: vi.fn(),
  classifyTurn: vi.fn(),
}));

vi.mock("../../services/chat-turn", () => ({
  CONVERSATION_CONFIG: {
    coach: {
      dailyLimit: () => 10,
      limitMessage: () => "Coach limit reached",
    },
    recipe: {
      dailyLimit: () => 3,
      limitMessage: () => "Recipe limit reached",
    },
    remix: {
      dailyLimit: () => 3,
      limitMessage: () => "Remix limit reached",
    },
  },
}));

const userMessage = { id: 501, content: "hi" } as unknown as ChatMessage;
const action: NonNullable<AdmitTurnArgs["finderAction"]> = {
  flowId: "flow-1",
  type: "generate",
};

function fakeRes() {
  const res = {
    status: vi.fn(),
    json: vi.fn(),
    write: vi.fn(),
    end: vi.fn(),
    setHeader: vi.fn(),
    flushHeaders: vi.fn(),
  };
  res.status.mockReturnValue(res);
  return res;
}

function args(overrides: Partial<AdmitTurnArgs> = {}): AdmitTurnArgs {
  return {
    req: { userId: "u1" } as AuthenticatedRequest,
    res: fakeRes() as unknown as Response,
    conversationId: 7,
    conversationType: "coach",
    features: {
      coachPro: true,
      coachProDailyMessages: 50,
    } as unknown as TurnFeatures,
    sanitizedContent: "hi",
    finderAction: undefined,
    ...overrides,
  };
}

const resOf = (a: AdmitTurnArgs) =>
  a.res as unknown as ReturnType<typeof fakeRes>;

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(isRecipeFinderEnabled).mockReturnValue(true);
  vi.mocked(isRecipeOfferEnabled).mockReturnValue(false);
  vi.mocked(storage.getChatMessages).mockResolvedValue([]);
  vi.mocked(isActionCurrent).mockReturnValue(true);
  vi.mocked(storage.createChatMessageWithLimitCheck).mockResolvedValue(
    userMessage,
  );
});

describe("admitTurn — the log of what was sent to AI", () => {
  const writer = vi.fn().mockResolvedValue(undefined);
  beforeEach(() => installAiSendWriter(writer));
  afterEach(resetAiSendLogForTests);

  it.each([
    ["coach", "coach"],
    ["recipe", "recipe_chat"],
    ["remix", "recipe_chat"],
  ] as const)(
    "a %s message's later requests are one %s entry with its message",
    async (conversationType, occasion) => {
      vi.mocked(decideRecipeChefEntry).mockReturnValue({ kind: "legacy" });
      await runForUser("u1", async () => {
        await admitTurn(args({ conversationType }));
        logAiSend("recipe-chat", ["openrouter"]);
      });
      expect(writer).toHaveBeenLastCalledWith(
        expect.objectContaining({ occasion, messageId: 501 }),
      );
    },
  );

  it("the request that sorts a message, before it is saved, is a recipe chat's too", async () => {
    vi.mocked(decideRecipeChefEntry).mockReturnValue({
      kind: "classify",
      recipeTitle: "Soup",
    });
    vi.mocked(classifyTurn).mockImplementation(async () => {
      logAiSend("finder-classify-turn", ["openrouter"]);
      return "other";
    });
    await runForUser("u1", () =>
      admitTurn(args({ conversationType: "recipe" })),
    );
    expect(writer).toHaveBeenCalledWith(
      expect.objectContaining({ occasion: "recipe_chat", messageId: null }),
    );
  });
});

describe("admitTurn — finder action gate", () => {
  it.each([
    ["the finder flag is off", { flag: false, type: "coach", coachPro: true }],
    ["it is a remix chat", { flag: true, type: "remix", coachPro: true }],
    [
      "a Coach user is not Coach Pro",
      { flag: true, type: "coach", coachPro: false },
    ],
  ] as const)("409s a finder action when %s", async (_label, c) => {
    vi.mocked(isRecipeFinderEnabled).mockReturnValue(c.flag);
    const a = args({
      conversationType: c.type,
      finderAction: action,
      features: { coachPro: c.coachPro } as unknown as TurnFeatures,
    });

    expect(await admitTurn(a)).toBeNull();
    expect(resOf(a).status).toHaveBeenCalledWith(409);
    expect(storage.createFinderUserMessage).not.toHaveBeenCalled();
    expect(storage.createChatMessageWithLimitCheck).not.toHaveBeenCalled();
  });
});

describe("admitTurn — finder action", () => {
  it("ends quietly on a stale action, before writing any row", async () => {
    vi.mocked(isActionCurrent).mockReturnValue(false);
    const a = args({ finderAction: action });

    expect(await admitTurn(a)).toBeNull();
    expect(resOf(a).flushHeaders).toHaveBeenCalled();
    expect(resOf(a).write).toHaveBeenCalledWith(
      `data: ${JSON.stringify({ done: true })}\n\n`,
    );
    expect(resOf(a).end).toHaveBeenCalled();
    expect(storage.createFinderUserMessage).not.toHaveBeenCalled();
  });

  it("ends quietly on a duplicate tap", async () => {
    vi.mocked(storage.createFinderUserMessage).mockResolvedValue({
      status: "duplicate",
    } as Awaited<ReturnType<typeof storage.createFinderUserMessage>>);
    const a = args({ finderAction: action });

    expect(await admitTurn(a)).toBeNull();
    expect(resOf(a).end).toHaveBeenCalled();
    expect(resOf(a).status).not.toHaveBeenCalled();
  });

  it("429s when the Coach Pro daily limit is reached", async () => {
    vi.mocked(storage.createFinderUserMessage).mockResolvedValue({
      status: "limit_reached",
    } as Awaited<ReturnType<typeof storage.createFinderUserMessage>>);
    const a = args({ finderAction: action });

    expect(await admitTurn(a)).toBeNull();
    expect(resOf(a).status).toHaveBeenCalledWith(429);
    expect(resOf(a).json).toHaveBeenCalledWith(
      expect.objectContaining({ code: "DAILY_LIMIT_REACHED" }),
    );
  });

  it("counts a Coach tap against the daily limit when the offer flag is off", async () => {
    vi.mocked(storage.createFinderUserMessage).mockResolvedValue({
      status: "created",
      message: userMessage,
    } as Awaited<ReturnType<typeof storage.createFinderUserMessage>>);
    const a = args({ finderAction: action });

    const out = await admitTurn(a);
    expect(out?.userMessage).toBe(userMessage);
    // Coach chat: no recipe-finder input — the coach stream handles the tap.
    expect(out?.recipeFinderInput).toBeNull();
    expect(storage.createFinderUserMessage).toHaveBeenCalledWith(
      7,
      "u1",
      "hi",
      {
        action: { flowId: "flow-1", type: "generate" },
        coachDailyLimit: 50,
      },
    );
    expect(storage.createChatMessageWithLimitCheck).not.toHaveBeenCalled();
  });

  it("does not count a Coach tap when the offer flag is on", async () => {
    vi.mocked(isRecipeOfferEnabled).mockReturnValue(true);
    vi.mocked(storage.createFinderUserMessage).mockResolvedValue({
      status: "created",
      message: userMessage,
    } as Awaited<ReturnType<typeof storage.createFinderUserMessage>>);

    await admitTurn(args({ finderAction: action }));
    expect(storage.createFinderUserMessage).toHaveBeenCalledWith(
      7,
      "u1",
      "hi",
      {
        action: { flowId: "flow-1", type: "generate" },
      },
    );
  });

  it("hands a RecipeChef action to the finder as recipe-finder input", async () => {
    vi.mocked(storage.createFinderUserMessage).mockResolvedValue({
      status: "created",
      message: userMessage,
    } as Awaited<ReturnType<typeof storage.createFinderUserMessage>>);

    const out = await admitTurn(
      args({ conversationType: "recipe", finderAction: action }),
    );
    expect(out?.recipeFinderInput).toEqual({ kind: "action", action });
  });
});

describe("admitTurn — RecipeChef typed turn", () => {
  it("starts the finder on a classified new request, without the generation count", async () => {
    vi.mocked(decideRecipeChefEntry).mockReturnValue({
      kind: "classify",
      recipeTitle: "Tacos",
    } as ReturnType<typeof decideRecipeChefEntry>);
    vi.mocked(classifyTurn).mockResolvedValue("new_request");
    vi.mocked(storage.createFinderUserMessage).mockResolvedValue({
      status: "created",
      message: userMessage,
    } as Awaited<ReturnType<typeof storage.createFinderUserMessage>>);

    const out = await admitTurn(args({ conversationType: "recipe" }));
    expect(out?.recipeFinderInput).toEqual({ kind: "start", text: "hi" });
    expect(storage.createChatMessageWithLimitCheck).not.toHaveBeenCalled();
  });

  it("ends quietly when the finder row is not created", async () => {
    vi.mocked(decideRecipeChefEntry).mockReturnValue({
      kind: "finder",
      input: { kind: "start", text: "hi" },
    } as ReturnType<typeof decideRecipeChefEntry>);
    vi.mocked(storage.createFinderUserMessage).mockResolvedValue({
      status: "duplicate",
    } as Awaited<ReturnType<typeof storage.createFinderUserMessage>>);
    const a = args({ conversationType: "recipe" });

    expect(await admitTurn(a)).toBeNull();
    expect(resOf(a).end).toHaveBeenCalled();
  });

  it("falls through to the counted path for an ordinary follow-up", async () => {
    vi.mocked(decideRecipeChefEntry).mockReturnValue({
      kind: "classify",
      recipeTitle: "Tacos",
    } as ReturnType<typeof decideRecipeChefEntry>);
    vi.mocked(classifyTurn).mockResolvedValue("refine_current");

    const out = await admitTurn(args({ conversationType: "recipe" }));
    expect(out?.userMessage).toBe(userMessage);
    expect(out?.recipeFinderInput).toBeNull();
    expect(storage.createChatMessageWithLimitCheck).toHaveBeenCalledWith(
      7,
      "u1",
      "hi",
      3,
      "recipe",
    );
  });
});

describe("admitTurn — counted path", () => {
  it("429s with the conversation's limit message when the daily limit is hit", async () => {
    vi.mocked(storage.createChatMessageWithLimitCheck).mockResolvedValue(
      undefined as unknown as ChatMessage,
    );
    const a = args();

    expect(await admitTurn(a)).toBeNull();
    expect(resOf(a).status).toHaveBeenCalledWith(429);
    expect(resOf(a).json).toHaveBeenCalledWith({
      error: "Coach limit reached",
      code: "DAILY_LIMIT_REACHED",
    });
  });

  it("excludes finder taps from the Coach count when the offer flag is on", async () => {
    vi.mocked(isRecipeOfferEnabled).mockReturnValue(true);

    await admitTurn(args());
    expect(storage.createChatMessageWithLimitCheck).toHaveBeenCalledWith(
      7,
      "u1",
      "hi",
      10,
      "coach",
      { excludeFinderTaps: true },
    );
  });

  it("does not read finder history for a plain Coach message", async () => {
    await admitTurn(args());
    expect(storage.getChatMessages).not.toHaveBeenCalled();
  });
});

// Regenerate is free for a free user (owner decision 2026-11-30); the limit
// check decides, bound to the regenerated turn. Coach Pro's redo is counted.
describe("admitTurn — Regenerate", () => {
  const freeUser = {
    coachPro: false,
    coachProDailyMessages: 0,
  } as unknown as TurnFeatures;

  it("hands a free user's Regenerate to the limit check as a free redo", async () => {
    vi.mocked(isRecipeFinderEnabled).mockReturnValue(false);
    const out = await admitTurn(args({ features: freeUser, regenerateOf: 41 }));
    expect(out?.userMessage).toBe(userMessage);
    expect(storage.createChatMessageWithLimitCheck).toHaveBeenCalledWith(
      7,
      "u1",
      "hi",
      10,
      "coach",
      { regenerate: { messageId: 41, free: true } },
    );
  });

  it("a Coach Pro Regenerate is not free (Pro unchanged)", async () => {
    vi.mocked(isRecipeFinderEnabled).mockReturnValue(false);
    await admitTurn(args({ regenerateOf: 41 }));
    expect(storage.createChatMessageWithLimitCheck).toHaveBeenCalledWith(
      7,
      "u1",
      "hi",
      10,
      "coach",
      { regenerate: { messageId: 41, free: false } },
    );
  });

  it("409s a target the limit check will not replace, and never says 'limit'", async () => {
    const { RegenerateTargetError } = await import("../../storage/chat-errors");
    vi.mocked(storage.createChatMessageWithLimitCheck).mockRejectedValue(
      new RegenerateTargetError(),
    );
    const a = args({ features: freeUser, regenerateOf: 41 });
    expect(await admitTurn(a)).toBeNull();
    expect(resOf(a).status).toHaveBeenCalledWith(409);
    expect(resOf(a).json).toHaveBeenCalledWith(
      expect.objectContaining({ code: "CONFLICT" }),
    );
  });

  it("a redo refused at the limit is a 429 as before", async () => {
    vi.mocked(storage.createChatMessageWithLimitCheck).mockResolvedValue(null);
    const a = args({ features: freeUser, regenerateOf: 41 });
    expect(await admitTurn(a)).toBeNull();
    expect(resOf(a).status).toHaveBeenCalledWith(429);
  });

  it.each([
    ["a recipe chat", { conversationType: "recipe" as const }],
    ["a remix chat", { conversationType: "remix" as const }],
    ["a finder tap", { finderAction: action }],
  ])("409s a Regenerate of %s before any write", async (_label, extra) => {
    const a = args({ regenerateOf: 41, ...extra });
    expect(await admitTurn(a)).toBeNull();
    expect(resOf(a).status).toHaveBeenCalledWith(409);
    expect(storage.createChatMessageWithLimitCheck).not.toHaveBeenCalled();
    expect(storage.createFinderUserMessage).not.toHaveBeenCalled();
  });

  it("adds no opening brief to a Regenerate", async () => {
    vi.mocked(isRecipeFinderEnabled).mockReturnValue(false);
    await admitTurn(
      args({ features: freeUser, regenerateOf: 41, openingBrief: "full" }),
    );
    expect(buildCoachBrief).not.toHaveBeenCalled();
  });
});

describe("admitTurn — opening brief", () => {
  const brief: RenderedBrief = {
    greeting: "Good afternoon.",
    recap: "Nothing logged yet today.",
    stats: [],
    pointer: null,
    reminder: null,
    suggestions: [],
    text: "Good afternoon.\n\nNothing logged yet today.",
  };
  beforeEach(() => {
    vi.mocked(isRecipeFinderEnabled).mockReturnValue(false);
    vi.mocked(buildCoachBrief).mockResolvedValue(brief);
    vi.mocked(storage.createChatMessageWithLimitCheck).mockResolvedValue(
      userMessage,
    );
  });

  const briefOpt = (call = 0) =>
    vi.mocked(storage.createChatMessageWithLimitCheck).mock.calls[call][5]
      ?.openingBrief;

  // L98: the limit check saves the brief (and clears reminders) in its own
  // transaction, so a 429 leaves neither behind.
  it("hands the server-rendered brief to the limit check", async () => {
    const a = args({
      openingBrief: "full",
      req: {
        userId: "u1",
        headers: { "x-timezone": "America/Los_Angeles" },
      } as unknown as AuthenticatedRequest,
    });
    await admitTurn(a);
    expect(buildCoachBrief).toHaveBeenCalledWith(
      "u1",
      a.features,
      "America/Los_Angeles",
      "full",
    );
    expect(briefOpt()).toEqual({
      content: brief.text,
      metadata: { kind: "opening_brief" },
    });
    expect(storage.createChatMessage).not.toHaveBeenCalled();
    expect(storage.acknowledgeReminders).not.toHaveBeenCalled();
  });

  // The saved row draws its stat tiles from this, so they stay once the
  // first message is sent. Rendered here from the user's data, not sent.
  it("saves the brief's stat tiles with it", async () => {
    const stats = [
      { value: "1,949", label: "Remaining" },
      { value: "146 g", label: "Protein to go" },
    ];
    vi.mocked(buildCoachBrief).mockResolvedValue({ ...brief, stats });
    await admitTurn(args({ openingBrief: "full" }));
    expect(briefOpt()).toEqual({
      content: brief.text,
      metadata: { kind: "opening_brief", stats },
    });
  });

  it("saves nothing itself when the limit is reached", async () => {
    vi.mocked(storage.createChatMessageWithLimitCheck).mockResolvedValue(null);
    expect(await admitTurn(args({ openingBrief: "full" }))).toBeNull();
    expect(storage.createChatMessage).not.toHaveBeenCalled();
    expect(storage.acknowledgeReminders).not.toHaveBeenCalled();
  });

  it("adds no brief once the conversation has messages", async () => {
    vi.mocked(storage.getChatMessages).mockResolvedValue([
      { id: 1 } as unknown as ChatMessage,
    ]);
    await admitTurn(args({ openingBrief: "full" }));
    expect(buildCoachBrief).not.toHaveBeenCalled();
    expect(briefOpt()).toBeUndefined();
  });

  it("adds no brief without the flag", async () => {
    await admitTurn(args());
    expect(buildCoachBrief).not.toHaveBeenCalled();
  });

  it.each(["recipe", "remix"] as const)(
    "adds no brief to a %s conversation",
    async (conversationType) => {
      await admitTurn(args({ openingBrief: "full", conversationType }));
      expect(buildCoachBrief).not.toHaveBeenCalled();
    },
  );

  it("still admits the message when the brief fails to build", async () => {
    vi.mocked(buildCoachBrief).mockRejectedValue(new Error("db down"));
    const admitted = await admitTurn(args({ openingBrief: "short" }));
    expect(admitted?.userMessage).toBe(userMessage);
    expect(briefOpt()).toBeUndefined();
  });
});
