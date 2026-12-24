import { describe, it, expect, vi, beforeEach } from "vitest";
import type { CoachBlock } from "@shared/schemas/coach-blocks";

import {
  lastUserLine,
  recordAssistantReply,
  recordUserLine,
} from "../voice-record";
import { getVoiceCardState, takeCardBlocks } from "../voice-card-state";
import type { VoiceSession } from "../voice-session";

const mockStorage = vi.hoisted(() => ({
  createChatMessage: vi.fn(),
}));
vi.mock("../../../storage", () => ({ storage: mockStorage }));

const mockCards = vi.hoisted(() => ({ createWriteCardBlock: vi.fn() }));
vi.mock("../../coach-pro-chat/write-card-context", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("../../coach-pro-chat/write-card-context")
  >()),
  createWriteCardBlock: mockCards.createWriteCardBlock,
}));

const mockLog = vi.hoisted(() => ({
  debug: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
  fatal: vi.fn(),
  trace: vi.fn(),
}));
vi.mock("../../../lib/logger", async (importOriginal) => {
  const orig = await importOriginal<typeof import("../../../lib/logger")>();
  return {
    ...orig,
    logger: mockLog,
    rootLogger: mockLog,
    createServiceLogger: () => mockLog,
  };
});

/** A plain stand-in: the record reads only these fields. */
function makeSession(over: Partial<VoiceSession> = {}): VoiceSession {
  return {
    sessionId: "s",
    userId: "u1",
    conversationId: 5,
    tz: "UTC",
    allergyCard: true,
    toolOpts: { writeCards: true },
    isEnded: false,
    ...over,
  } as VoiceSession;
}

const FOOD_CARD = {
  type: "write_card",
  cardId: "card-food",
  kind: "food",
  payload: { items: [], mealType: "breakfast", day: "today" },
  status: "live",
} as unknown as CoachBlock;

const ALLERGY_CARD = {
  type: "write_card",
  cardId: "card-allergy",
  kind: "allergy",
  payload: { allergen: "shellfish" },
  status: "live",
} as unknown as CoachBlock;

const ALLERGY_ACTION = {
  type: "action_card",
  title: "Add shellfish to your allergies",
  subtitle: "So Coach and your scans always flag it",
  action: { type: "add_allergy", allergen: "shellfish" },
  actionLabel: "Add allergy",
};

const withAllergyAction = (text: string) =>
  `${text}\n\`\`\`coach_blocks\n${JSON.stringify([ALLERGY_ACTION])}\n\`\`\``;

beforeEach(() => {
  vi.clearAllMocks();
  mockStorage.createChatMessage.mockResolvedValue({ id: 1 });
  mockCards.createWriteCardBlock.mockResolvedValue(ALLERGY_CARD);
});

describe("recordUserLine", () => {
  it("stores the spoken line as a user message marked voice, and returns its id", async () => {
    const session = makeSession();
    mockStorage.createChatMessage.mockResolvedValue({ id: 41 });
    await expect(recordUserLine(session, "What's a good snack?")).resolves.toBe(
      41,
    );
    expect(mockStorage.createChatMessage).toHaveBeenCalledWith(
      5,
      "u1",
      "user",
      "What's a good snack?",
      { voice: true },
    );
    expect(lastUserLine(session)).toEqual({
      id: 41,
      text: "What's a good snack?",
    });
  });

  it("stores and keeps the line trimmed, as the chat's send trims it (a hand-off's Regenerate must match)", async () => {
    const session = makeSession();
    mockStorage.createChatMessage.mockResolvedValue({ id: 42 });
    await recordUserLine(session, "  What's a good snack? \n");
    expect(mockStorage.createChatMessage).toHaveBeenCalledWith(
      5,
      "u1",
      "user",
      "What's a good snack?",
      { voice: true },
    );
    expect(lastUserLine(session)).toEqual({
      id: 42,
      text: "What's a good snack?",
    });
  });

  it("keeps the line's text even when storing it fails (the hand-off still has it)", async () => {
    const session = makeSession();
    mockStorage.createChatMessage.mockRejectedValue(new Error("db down"));
    await expect(recordUserLine(session, "Hello")).rejects.toThrow();
    expect(lastUserLine(session)).toEqual({ id: null, text: "Hello" });
  });
});

describe("recordAssistantReply", () => {
  it("stores the spoken reply as an assistant message marked voice", async () => {
    const session = makeSession();
    await recordAssistantReply(session, {
      transcript: "Try yogurt. It has protein.",
      blocks: [],
      responseId: "r1",
    });
    expect(mockStorage.createChatMessage).toHaveBeenCalledWith(
      5,
      "u1",
      "assistant",
      "Try yogurt. It has protein.",
      { voice: true },
    );
  });

  it("carries the response's card blocks", async () => {
    const session = makeSession();
    await recordAssistantReply(session, {
      transcript: "I've put that on screen. Save it?",
      blocks: [FOOD_CARD],
      responseId: "r1",
    });
    expect(mockStorage.createChatMessage).toHaveBeenCalledWith(
      5,
      "u1",
      "assistant",
      "I've put that on screen. Save it?",
      { voice: true, blocks: [FOOD_CARD] },
    );
  });

  it("stores nothing for an empty reply with no cards", async () => {
    await recordAssistantReply(makeSession(), {
      transcript: "  ",
      blocks: [],
      responseId: "r1",
    });
    expect(mockStorage.createChatMessage).not.toHaveBeenCalled();
  });

  it("an allergy action block in a voice reply becomes an allergy card", async () => {
    const session = makeSession();
    await recordAssistantReply(session, {
      transcript: withAllergyAction("It's on screen. Check it and tap Save."),
      blocks: [],
      responseId: "r1",
    });
    expect(mockCards.createWriteCardBlock).toHaveBeenCalledWith(
      { kind: "allergy", args: { allergen: "shellfish" } },
      expect.objectContaining({ conversationId: 5, userId: "u1", tz: "UTC" }),
    );
    expect(mockStorage.createChatMessage).toHaveBeenCalledWith(
      5,
      "u1",
      "assistant",
      "It's on screen. Check it and tap Save.",
      { voice: true, blocks: [ALLERGY_CARD] },
    );
    // The card is the call's live card: one card on screen at a time.
    expect(getVoiceCardState(session).liveCardId).toBe("card-allergy");
  });

  it("keeps the cards for the next reply when the message is not stored, the allergy card included", async () => {
    mockStorage.createChatMessage.mockRejectedValue(new Error("db down"));
    const session = makeSession();
    await expect(
      recordAssistantReply(session, {
        transcript: withAllergyAction("It's on screen."),
        blocks: [],
        responseId: "r1",
      }),
    ).rejects.toThrow("db down");
    expect(takeCardBlocks(session)).toEqual([ALLERGY_CARD]);

    // An action card has no row: only write cards wait.
    const other = makeSession({ allergyCard: false });
    await expect(
      recordAssistantReply(other, {
        transcript: withAllergyAction("Add it in your profile."),
        blocks: [FOOD_CARD],
        responseId: "r1",
      }),
    ).rejects.toThrow("db down");
    expect(takeCardBlocks(other)).toEqual([FOOD_CARD]);
  });

  it("keeps the action card when the app can't draw the allergy card", async () => {
    await recordAssistantReply(makeSession({ allergyCard: false }), {
      transcript: withAllergyAction("Add it in your profile."),
      blocks: [],
      responseId: "r1",
    });
    expect(mockCards.createWriteCardBlock).not.toHaveBeenCalled();
    expect(mockStorage.createChatMessage).toHaveBeenCalledWith(
      5,
      "u1",
      "assistant",
      "Add it in your profile.",
      { voice: true, blocks: [ALLERGY_ACTION] },
    );
  });

  it("makes no allergy card beside a card the response already made", async () => {
    await recordAssistantReply(makeSession(), {
      transcript: withAllergyAction("Logged. Save it?"),
      blocks: [FOOD_CARD],
      responseId: "r1",
    });
    expect(mockCards.createWriteCardBlock).not.toHaveBeenCalled();
  });
});
