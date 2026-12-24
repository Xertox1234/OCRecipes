import { describe, it, expect, vi, beforeEach } from "vitest";
import type { CoachWriteCard, CoachWriteCardSavedRefs } from "@shared/schema";

import { createMockCoachWriteCard } from "../../../__tests__/factories";
import { storage } from "../../../storage";
import { executeToolCall } from "../../coach-tools";
import { createWriteCardBlock } from "../../coach-pro-chat/write-card-context";
import { performWriteCardSave, WriteCardEditError } from "../../write-cards";
import { noteTurnChecked, noteTurnCommitted } from "../user-turn-state";
import {
  getVoiceCardState,
  noteCardMade,
  noteReplyDone,
  noteReplyStarted,
  noteUserSpoke,
  takeCardBlocks,
} from "../voice-card-state";
import { VoiceSession, type SidebandSocket } from "../voice-session";
import {
  CARD_ON_SCREEN_ERROR,
  dropToolReply,
  replyAfterTools,
  runVoiceTool,
} from "../voice-tools";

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

vi.mock("../../../storage", () => ({
  storage: {
    getWriteCard: vi.fn(),
    getLiveWriteCard: vi.fn(),
    saveWriteCard: vi.fn(),
    withdrawWriteCard: vi.fn(),
  },
}));

vi.mock("../../coach-tools", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../coach-tools")>()),
  executeToolCall: vi.fn(),
}));

// The chat's proposal logic, reduced: it records the proposal on the reply.
vi.mock("../../coach-pro-chat/write-card-proposal", () => ({
  createWriteCardProposalHandler: vi.fn(
    (a: { reply: { writeCardProposal: unknown } }) =>
      async (p: { kind: string }) => {
        a.reply.writeCardProposal = p;
        return { kind: p.kind, shown: true };
      },
  ),
}));
vi.mock("../../coach-pro-chat/write-card-context", () => ({
  createWriteCardBlock: vi.fn(),
}));

vi.mock("../../write-cards", async (importOriginal) => {
  const orig = await importOriginal<typeof import("../../write-cards")>();
  return {
    ...orig,
    performWriteCardSave: vi.fn(),
    writeCardReceiptFor: vi.fn(() => "Logged 2 eggs."),
    afterWriteCardSave: vi.fn().mockResolvedValue(undefined),
  };
});

const CARD = "6f1c2b9e-1a2b-4c3d-8e9f-0a1b2c3d4e5f";
const CARD_2 = "7a1c2b9e-1a2b-4c3d-8e9f-0a1b2c3d4e5f";

type Sent = {
  type: string;
  item?: { type: string; call_id?: string; output?: string };
  response?: { metadata?: Record<string, string> };
};

class FakeSocket implements SidebandSocket {
  sent: Sent[] = [];
  private listeners: Record<string, ((d?: unknown) => void)[]> = {
    message: [],
    close: [],
  };
  send(data: string): void {
    this.sent.push(JSON.parse(data) as Sent);
  }
  close(): void {
    for (const fn of this.listeners.close) fn();
  }
  on(ev: "message" | "close", fn: (d?: unknown) => void): void {
    this.listeners[ev].push(fn);
  }
  emit(event: object): void {
    for (const fn of this.listeners.message) fn(JSON.stringify(event));
  }
  ofType(type: string): Sent[] {
    return this.sent.filter((e) => e.type === type);
  }
}

function makeSession() {
  const socket = new FakeSocket();
  const session = new VoiceSession({
    sessionId: "s",
    socket,
    callId: "rtc_1",
    userId: "1",
    conversationId: 5,
    tz: "UTC",
    toolOpts: { writeCards: true },
    now: () => Date.now(),
    setInterval: () => 0 as unknown as ReturnType<typeof setInterval>,
    clearInterval: () => undefined,
    hangup: vi.fn().mockResolvedValue(undefined),
    claimMinute: vi.fn().mockResolvedValue(true),
    minutesLeftToday: 19,
  });
  return { session, socket };
}

/** The function_call_output the session sent, parsed. */
function outputOf(socket: FakeSocket, callId: string): Record<string, unknown> {
  const item = socket.sent.find(
    (e) => e.type === "conversation.item.create" && e.item?.call_id === callId,
  )?.item;
  expect(item?.type).toBe("function_call_output");
  return JSON.parse(item?.output ?? "null") as Record<string, unknown>;
}

function liveCard(over: Partial<CoachWriteCard> = {}): CoachWriteCard {
  return createMockCoachWriteCard({
    id: CARD,
    userId: "1",
    conversationId: 5,
    kind: "food",
    status: "live",
    ...over,
  });
}

const call = (
  name: string,
  args: string,
  responseId: string,
  callId = `call-${name}-${responseId}`,
) => ({ callId, name, arguments: args, responseId });

/** A user turn is committed and passes the check now. */
function userAnswers(session: VoiceSession, itemId: string) {
  noteTurnCommitted(session, itemId);
  noteUserSpoke(session, itemId);
  noteTurnChecked(session, itemId, "answered");
}

/** The read-back reply (r2) finished, then the user answered. */
function yesAfterReadBack(session: VoiceSession) {
  noteReplyStarted(session, "r2", getVoiceCardState(session).liveCardId);
  noteReplyDone(session, "r2");
  userAnswers(session, "u1");
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(executeToolCall).mockImplementation(
    async (name, args, _userId, opts) => {
      if (name === "get_family") return { members: [] };
      if (name === "log_food_item" || name === "add_family_allergy") {
        const outcome = await opts?.onWriteCardProposal?.({
          kind: name === "log_food_item" ? "food" : "family",
          args,
        } as Parameters<
          NonNullable<NonNullable<typeof opts>["onWriteCardProposal"]>
        >[0]);
        return { card: outcome };
      }
      throw new Error(`Unknown tool: ${name}`);
    },
  );
  vi.mocked(createWriteCardBlock).mockResolvedValue({
    type: "write_card",
    cardId: CARD,
    kind: "food",
    payload: { items: [], mealType: "breakfast", day: "today" },
    status: "live",
  } as Awaited<ReturnType<typeof createWriteCardBlock>>);
  vi.mocked(storage.getWriteCard).mockResolvedValue(liveCard());
  // No live card in the conversation until a test says so.
  vi.mocked(storage.getLiveWriteCard).mockResolvedValue(undefined);
  vi.mocked(storage.withdrawWriteCard).mockResolvedValue(undefined);
  vi.mocked(performWriteCardSave).mockResolvedValue({
    scannedItemIds: [9],
  });
  vi.mocked(storage.saveWriteCard).mockImplementation(
    async (id, _userId, perform) => {
      const card = liveCard({ id });
      const tx = {} as unknown as Parameters<typeof perform>[0];
      const savedRefs = await perform(tx, card);
      return {
        status: "saved",
        card: { ...card, status: "saved", savedRefs },
      };
    },
  );
});

describe("runVoiceTool", () => {
  it("a read tool sends its output item, then one server reply at response.done", async () => {
    const { session, socket } = makeSession();
    const result = await runVoiceTool(session, call("get_family", "{}", "r1"));
    expect(result).toEqual({ members: [] });
    expect(outputOf(socket, "call-get_family-r1")).toEqual({ members: [] });
    expect(socket.sent.map((e) => e.type)).toEqual([
      "conversation.item.create",
    ]);
    replyAfterTools(session, "r1");
    expect(socket.sent.map((e) => e.type)).toEqual([
      "conversation.item.create",
      "response.create",
    ]);
    expect(socket.sent[1].response?.metadata?.ocr_origin).toBe("server");
    expect(executeToolCall).toHaveBeenCalledWith(
      "get_family",
      {},
      "1",
      expect.objectContaining({ tz: "UTC", writeCards: true }),
    );
  });

  it("its own function_call_output item does not trip the tamper guard", async () => {
    const { session, socket } = makeSession();
    await runVoiceTool(session, call("get_family", "{}", "r1"));
    socket.emit({
      type: "conversation.item.added",
      item: {
        type: "function_call_output",
        call_id: "call-get_family-r1",
        output: "{}",
      },
    });
    expect(session.isEnded).toBe(false);
  });

  it("log_food_item makes a card: liveCardId is set and the output names it", async () => {
    const { session, socket } = makeSession();
    await runVoiceTool(session, call("log_food_item", '{"items":[]}', "r1"));
    expect(createWriteCardBlock).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "food" }),
      expect.objectContaining({ conversationId: 5, userId: "1", tz: "UTC" }),
      null,
    );
    expect(getVoiceCardState(session).liveCardId).toBe(CARD);
    expect(outputOf(socket, "call-log_food_item-r1")).toMatchObject({
      cardId: CARD,
    });
    // The block waits for the written record (Task 7).
    expect(takeCardBlocks(session)).toEqual([
      expect.objectContaining({ cardId: CARD }),
    ]);
    expect(takeCardBlocks(session)).toEqual([]);
  });

  it("says no card was made when the card can't be built", async () => {
    vi.mocked(createWriteCardBlock).mockResolvedValueOnce(null);
    const { session, socket } = makeSession();
    await runVoiceTool(session, call("log_food_item", '{"items":[]}', "r1"));
    expect(getVoiceCardState(session).liveCardId).toBeNull();
    const out = outputOf(socket, "call-log_food_item-r1");
    expect(out.cardId).toBeUndefined();
    expect(out.error).toEqual(expect.any(String));
  });

  it("confirm_card: refused in the same response, saved after a user turn in a later one", async () => {
    const { session, socket } = makeSession();
    await runVoiceTool(session, call("log_food_item", "{}", "r1"));

    const same = await runVoiceTool(
      session,
      call("confirm_card", JSON.stringify({ cardId: CARD }), "r1"),
    );
    expect(same).toEqual({ error: expect.any(String) });

    // The reply that reads the card back: a later response, no user turn yet.
    const unasked = await runVoiceTool(
      session,
      call("confirm_card", JSON.stringify({ cardId: CARD }), "r2", "c-r2"),
    );
    expect(unasked).toEqual({ error: expect.any(String) });
    expect(storage.saveWriteCard).not.toHaveBeenCalled();

    yesAfterReadBack(session);
    const saved = await runVoiceTool(
      session,
      call("confirm_card", JSON.stringify({ cardId: CARD }), "r3", "c-r3"),
    );
    expect(saved).toEqual({ saved: true, receipt: "Logged 2 eggs." });
    expect(outputOf(socket, "c-r3")).toEqual(saved);
    expect(storage.saveWriteCard).toHaveBeenCalledWith(
      CARD,
      "1",
      expect.any(Function),
    );
    // The save route's code ran, and the saved refs carry the voice mark.
    expect(performWriteCardSave).toHaveBeenCalledTimes(1);
    const result = await vi.mocked(storage.saveWriteCard).mock.results[0].value;
    expect(
      (result as { card: { savedRefs: CoachWriteCardSavedRefs } }).card
        .savedRefs,
    ).toEqual({ scannedItemIds: [9], savedBy: "voice" });
    expect(getVoiceCardState(session).liveCardId).toBeNull();
  });

  it("confirm_card refuses an id that is not the read-back card", async () => {
    const { session } = makeSession();
    await runVoiceTool(session, call("log_food_item", "{}", "r1"));
    yesAfterReadBack(session);
    const r = await runVoiceTool(
      session,
      call("confirm_card", JSON.stringify({ cardId: CARD_2 }), "r3"),
    );
    expect(r).toEqual({ error: expect.any(String) });
    expect(storage.saveWriteCard).not.toHaveBeenCalled();
  });

  it("confirm_card never saves an allergy card", async () => {
    const { session } = makeSession();
    noteCardMade(session, { cardId: CARD, responseId: "r1" });
    yesAfterReadBack(session);
    vi.mocked(storage.getWriteCard).mockResolvedValue(
      liveCard({ kind: "allergy" }),
    );
    const r = await runVoiceTool(
      session,
      call("confirm_card", JSON.stringify({ cardId: CARD }), "r3"),
    );
    expect(r).toEqual({ error: expect.any(String) });
    expect(storage.saveWriteCard).not.toHaveBeenCalled();
  });

  it("confirm_card refuses a card no longer live (tapped or replaced) and clears it", async () => {
    const { session } = makeSession();
    await runVoiceTool(session, call("log_food_item", "{}", "r1"));
    yesAfterReadBack(session);
    vi.mocked(storage.getWriteCard).mockResolvedValue(
      liveCard({ status: "saved" }),
    );
    const r = await runVoiceTool(
      session,
      call("confirm_card", JSON.stringify({ cardId: CARD }), "r3"),
    );
    expect(r).toEqual({ error: expect.any(String) });
    expect(storage.saveWriteCard).not.toHaveBeenCalled();
    expect(getVoiceCardState(session).liveCardId).toBeNull();
  });

  it("confirm_card turns a save refusal into a short error", async () => {
    const { session } = makeSession();
    await runVoiceTool(session, call("log_food_item", "{}", "r1"));
    yesAfterReadBack(session);
    vi.mocked(performWriteCardSave).mockRejectedValueOnce(
      new WriteCardEditError("These changes can't be saved."),
    );
    const r = await runVoiceTool(
      session,
      call("confirm_card", JSON.stringify({ cardId: CARD }), "r3"),
    );
    expect(r).toEqual({ error: "These changes can't be saved." });
  });

  it("never saves a family add-an-allergy card: it writes an allergy, so tap only", async () => {
    const familyAllergy = { profileId: 3, name: "Sam", allergens: ["peanuts"] };
    vi.mocked(createWriteCardBlock).mockResolvedValueOnce({
      type: "write_card",
      cardId: CARD,
      kind: "family",
      payload: familyAllergy,
      status: "live",
    } as unknown as Awaited<ReturnType<typeof createWriteCardBlock>>);
    vi.mocked(storage.getWriteCard).mockResolvedValue(
      liveCard({ kind: "family", payload: familyAllergy }),
    );
    const { session } = makeSession();
    await runVoiceTool(session, call("add_family_allergy", "{}", "r1"));
    yesAfterReadBack(session);
    const r = await runVoiceTool(
      session,
      call("confirm_card", JSON.stringify({ cardId: CARD }), "r3"),
    );
    expect(r).toEqual({
      error: "The user saves an allergy card by tapping Save.",
    });
    expect(storage.saveWriteCard).not.toHaveBeenCalled();
  });

  it("never saves a family card whose payload can't be read (fails closed)", async () => {
    const { session } = makeSession();
    noteCardMade(session, { cardId: CARD, responseId: "r1" });
    yesAfterReadBack(session);
    vi.mocked(storage.getWriteCard).mockResolvedValue(
      liveCard({ kind: "family", payload: { junk: true } }),
    );
    const r = await runVoiceTool(
      session,
      call("confirm_card", JSON.stringify({ cardId: CARD }), "r3"),
    );
    expect(r).toEqual({ error: expect.any(String) });
    expect(storage.saveWriteCard).not.toHaveBeenCalled();
  });

  it("refuses a second proposal while a card is live, without replacing it", async () => {
    const { session } = makeSession();
    await runVoiceTool(session, call("log_food_item", "{}", "r1"));
    vi.mocked(storage.getLiveWriteCard).mockResolvedValue(liveCard());
    const r = await runVoiceTool(
      session,
      call("log_food_item", "{}", "r3", "c2"),
    );
    expect(r).toEqual({ error: "Save or dismiss the card on screen first." });
    expect(createWriteCardBlock).toHaveBeenCalledTimes(1);
    expect(getVoiceCardState(session).liveCardId).toBe(CARD);
  });

  it("takes a new proposal once storage says the old card is no longer live", async () => {
    const { session } = makeSession();
    await runVoiceTool(session, call("log_food_item", "{}", "r1"));
    // Saved by a tap: the conversation has no live card.
    vi.mocked(storage.getLiveWriteCard).mockResolvedValue(undefined);
    vi.mocked(createWriteCardBlock).mockResolvedValueOnce({
      type: "write_card",
      cardId: CARD_2,
      kind: "food",
      payload: { items: [], mealType: "breakfast", day: "today" },
      status: "live",
    } as Awaited<ReturnType<typeof createWriteCardBlock>>);
    const r = await runVoiceTool(
      session,
      call("log_food_item", "{}", "r3", "c2"),
    );
    expect(r).toMatchObject({ cardId: CARD_2 });
    expect(getVoiceCardState(session).liveCardId).toBe(CARD_2);
  });

  it("a yes heard before the read-back finished does not arm the save", async () => {
    const { session } = makeSession();
    await runVoiceTool(session, call("log_food_item", "{}", "r1"));
    noteReplyStarted(session, "r2", CARD);
    // The user talks before the card is read back.
    userAnswers(session, "u2");
    const early = await runVoiceTool(
      session,
      call("confirm_card", JSON.stringify({ cardId: CARD }), "r2", "c-r2"),
    );
    expect(early).toEqual({ error: expect.any(String) });

    // The read-back ends; nothing heard since: still refused.
    noteReplyDone(session, "r2");
    const unanswered = await runVoiceTool(
      session,
      call("confirm_card", JSON.stringify({ cardId: CARD }), "r3", "c-r3"),
    );
    expect(unanswered).toEqual({ error: expect.any(String) });
    expect(storage.saveWriteCard).not.toHaveBeenCalled();

    userAnswers(session, "u3");
    const saved = await runVoiceTool(
      session,
      call("confirm_card", JSON.stringify({ cardId: CARD }), "r4", "c-r4"),
    );
    expect(saved).toMatchObject({ saved: true });
  });

  it("the card's own response ending is not the read-back", async () => {
    const { session } = makeSession();
    await runVoiceTool(session, call("log_food_item", "{}", "r1"));
    noteReplyDone(session, "r1");
    userAnswers(session, "u4");
    const r = await runVoiceTool(
      session,
      call("confirm_card", JSON.stringify({ cardId: CARD }), "r2", "c-r2"),
    );
    expect(r).toEqual({ error: expect.any(String) });
  });

  it("two write tools at once in one response make exactly one card", async () => {
    const { session, socket } = makeSession();
    await Promise.all([
      runVoiceTool(session, call("log_food_item", "{}", "r1", "a")),
      runVoiceTool(session, call("log_food_item", "{}", "r1", "b")),
    ]);
    expect(createWriteCardBlock).toHaveBeenCalledTimes(1);
    const outs = [outputOf(socket, "a"), outputOf(socket, "b")];
    expect(outs.filter((o) => o.cardId === CARD)).toHaveLength(1);
    expect(outs.filter((o) => o.error === CARD_ON_SCREEN_ERROR)).toHaveLength(
      1,
    );
  });

  it("refuses a proposal while typed chat has a card live in the conversation", async () => {
    vi.mocked(storage.getLiveWriteCard).mockResolvedValue(
      liveCard({ id: CARD_2 }),
    );
    const { session } = makeSession();
    const r = await runVoiceTool(session, call("log_food_item", "{}", "r1"));
    expect(r).toEqual({ error: CARD_ON_SCREEN_ERROR });
    expect(createWriteCardBlock).not.toHaveBeenCalled();
    expect(storage.getLiveWriteCard).toHaveBeenCalledWith(5, "1");
  });

  it("a card left from an earlier day does not block a new one", async () => {
    vi.mocked(storage.getLiveWriteCard).mockResolvedValue(
      liveCard({
        id: CARD_2,
        createdAt: new Date(Date.now() - 36 * 3600_000),
      }),
    );
    const { session } = makeSession();
    const r = await runVoiceTool(session, call("log_food_item", "{}", "r1"));
    expect(r).toMatchObject({ cardId: CARD });
  });

  it("a write tool for a stopped response makes no card", async () => {
    const { session } = makeSession();
    dropToolReply(session, "r1");
    const r = await runVoiceTool(session, call("log_food_item", "{}", "r1"));
    expect(r).toEqual({ error: expect.any(String) });
    expect(createWriteCardBlock).not.toHaveBeenCalled();
    expect(getVoiceCardState(session).liveCardId).toBeNull();
  });

  it("a card being built when its response is stopped is taken back", async () => {
    const { session } = makeSession();
    vi.mocked(createWriteCardBlock).mockImplementationOnce(async () => {
      // The backstop stops the reply while the row is written; the real
      // builder then sees isAborted() and takes its row back (returns null).
      dropToolReply(session, "r1");
      return null;
    });
    const r = await runVoiceTool(session, call("log_food_item", "{}", "r1"));
    const ctx = vi.mocked(createWriteCardBlock).mock.calls[0][1];
    expect(ctx.isAborted?.()).toBe(true);
    expect(r).toEqual({ error: expect.any(String) });
    expect(getVoiceCardState(session).liveCardId).toBeNull();
  });

  it("malformed JSON arguments → { error }, no throw, still replies", async () => {
    const { session, socket } = makeSession();
    const r = await runVoiceTool(session, call("get_family", "{nope", "r1"));
    expect(r).toEqual({ error: expect.any(String) });
    expect(executeToolCall).not.toHaveBeenCalled();
    replyAfterTools(session, "r1");
    expect(socket.sent.map((e) => e.type)).toEqual([
      "conversation.item.create",
      "response.create",
    ]);
    const notObject = await runVoiceTool(
      session,
      call("get_family", "[]", "r1", "c2"),
    );
    expect(notObject).toEqual({ error: expect.any(String) });
  });

  it("add_family_member is not offered: the real registry refuses it, the call stays open", async () => {
    const real =
      await vi.importActual<typeof import("../../coach-tools")>(
        "../../coach-tools",
      );
    vi.mocked(executeToolCall).mockImplementation(real.executeToolCall);
    const { session } = makeSession();
    const r = await runVoiceTool(
      session,
      call("add_family_member", '{"name":"Sam"}', "r1"),
    );
    expect(r).toEqual({ error: expect.any(String) });
    expect(JSON.stringify(r)).not.toContain("Unknown tool");
    expect(session.isEnded).toBe(false);
  });

  it("a failing tool is logged by kind only and never quotes the error", async () => {
    vi.mocked(executeToolCall).mockRejectedValueOnce(
      new TypeError("db password=hunter2"),
    );
    const { session } = makeSession();
    const r = await runVoiceTool(session, call("get_family", "{}", "r1"));
    expect(JSON.stringify(r)).not.toContain("hunter2");
    expect(JSON.stringify(mockLog.warn.mock.calls)).not.toContain("hunter2");
    expect(mockLog.warn).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "TypeError" }),
      expect.any(String),
    );
  });
});

// Controller ruling: one reply per response that called tools, sent at its
// response.done (or when its last tool output goes, if one is still running).
describe("replyAfterTools", () => {
  const types = (socket: FakeSocket) => socket.sent.map((e) => e.type);

  it("two tool calls in one response → exactly one reply, after response.done", async () => {
    const { session, socket } = makeSession();
    await runVoiceTool(session, call("get_family", "{}", "r1", "a"));
    await runVoiceTool(session, call("get_family", "{}", "r1", "b"));
    expect(types(socket)).toEqual([
      "conversation.item.create",
      "conversation.item.create",
    ]);
    replyAfterTools(session, "r1");
    expect(types(socket)).toEqual([
      "conversation.item.create",
      "conversation.item.create",
      "response.create",
    ]);
    // A repeated response.done asks for nothing more.
    replyAfterTools(session, "r1");
    expect(socket.ofType("response.create")).toHaveLength(1);
  });

  it("a tool still running at response.done → the reply waits for its output", async () => {
    let finish: (v: object) => void = () => undefined;
    const { session, socket } = makeSession();
    await runVoiceTool(session, call("get_family", "{}", "r1", "fast"));
    vi.mocked(executeToolCall).mockImplementationOnce(
      () => new Promise<object>((resolve) => (finish = resolve)),
    );
    const slow = runVoiceTool(session, call("get_family", "{}", "r1", "slow"));
    replyAfterTools(session, "r1");
    expect(socket.ofType("response.create")).toHaveLength(0);
    finish({ members: [] });
    await slow;
    expect(types(socket)).toEqual([
      "conversation.item.create",
      "conversation.item.create",
      "response.create",
    ]);
  });

  it("a response with no tool calls asks for no reply", () => {
    const { session, socket } = makeSession();
    replyAfterTools(session, "r9");
    expect(socket.sent).toEqual([]);
  });
});

describe("dropToolReply (the backstop cancelled the response)", () => {
  it("a tool still running at the cancel still sends its output, but no reply", async () => {
    let finish: (v: object) => void = () => undefined;
    const { session, socket } = makeSession();
    vi.mocked(executeToolCall).mockImplementationOnce(
      () => new Promise<object>((resolve) => (finish = resolve)),
    );
    const slow = runVoiceTool(session, call("get_family", "{}", "r1", "slow"));
    dropToolReply(session, "r1");
    replyAfterTools(session, "r1");
    finish({ members: [] });
    await slow;
    expect(socket.ofType("conversation.item.create")).toHaveLength(1);
    expect(socket.ofType("response.create")).toHaveLength(0);
  });

  it("a tool call that lands after the cancel gets its output, but no reply", async () => {
    const { session, socket } = makeSession();
    dropToolReply(session, "r1");
    await runVoiceTool(session, call("get_family", "{}", "r1", "late"));
    replyAfterTools(session, "r1");
    expect(socket.ofType("conversation.item.create")).toHaveLength(1);
    expect(socket.ofType("response.create")).toHaveLength(0);
  });

  it("leaves another response's reply alone", async () => {
    const { session, socket } = makeSession();
    await runVoiceTool(session, call("get_family", "{}", "r2", "other"));
    dropToolReply(session, "r1");
    replyAfterTools(session, "r1");
    replyAfterTools(session, "r2");
    expect(socket.ofType("response.create")).toHaveLength(1);
  });
});
