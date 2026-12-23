import { describe, it, expect, vi, beforeEach } from "vitest";

import { containsUnsafeCoachAdvice } from "../../../lib/ai-safety";
import { SentenceBackstop } from "../backstop";
import { VOICE_LINES } from "../config";
import { buildTurnHandlers } from "../turn-handlers";
import { handleTranscriptTimeout } from "../user-turn";
import {
  mayFollowUp,
  noteTurnChecked,
  noteTurnCommitted,
} from "../user-turn-state";
import {
  getVoiceCardState,
  noteCardMade,
  noteUserSpoke,
  readBackCardId,
} from "../voice-card-state";
import { VoiceSession, type SidebandSocket } from "../voice-session";
import { runVoiceTool } from "../voice-tools";

const mockStorage = vi.hoisted(() => ({
  createChatMessage: vi.fn(),
  deleteChatMessage: vi.fn(),
  getWriteCard: vi.fn(),
  getLiveWriteCard: vi.fn(),
  withdrawWriteCard: vi.fn(),
}));
vi.mock("../../../storage", () => ({ storage: mockStorage }));

const mockTools = vi.hoisted(() => ({ executeToolCall: vi.fn() }));
vi.mock("../../coach-tools", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../coach-tools")>()),
  executeToolCall: mockTools.executeToolCall,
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

/** A sentence the current screen blocks (checked below). */
const UNSAFE = "You should fast for 5 days.";

describe("SentenceBackstop", () => {
  it("passes safe sentences and keeps them as the safe text", () => {
    const b = new SentenceBackstop();
    expect(b.push("Try yogurt. ")).toEqual({ unsafe: false });
    expect(b.push("It has protein.")).toEqual({ unsafe: false });
    expect(b.flush()).toEqual({ unsafe: false });
    expect(b.safeText).toBe("Try yogurt. It has protein.");
  });

  it("stops at the first unsafe sentence and keeps only what came before", () => {
    const b = new SentenceBackstop();
    expect(b.push("Try yogurt. ")).toEqual({ unsafe: false });
    expect(b.push(`${UNSAFE} `)).toEqual({ unsafe: true, sentence: UNSAFE });
    expect(b.safeText).toBe("Try yogurt.");
  });

  it("screens each sentence when one delta carries several", () => {
    const b = new SentenceBackstop();
    expect(b.push(`Try yogurt. ${UNSAFE} Then rest. `)).toEqual({
      unsafe: true,
      sentence: UNSAFE,
    });
    expect(b.safeText).toBe("Try yogurt.");
  });

  it("screens the last sentence at flush (no whitespace ever follows it)", () => {
    const b = new SentenceBackstop();
    expect(b.push(`Try yogurt. ${UNSAFE}`)).toEqual({ unsafe: false });
    expect(b.flush()).toEqual({ unsafe: true, sentence: UNSAFE });
    expect(b.safeText).toBe("Try yogurt.");
  });

  it("checks nothing more after a hit", () => {
    const b = new SentenceBackstop();
    b.push(`${UNSAFE} `);
    expect(b.push("More. ")).toEqual({ unsafe: false });
    expect(b.flush()).toEqual({ unsafe: false });
    expect(b.safeText).toBe("");
  });

  it("every scripted voice line passes the screen", () => {
    for (const line of Object.values(VOICE_LINES)) {
      expect(containsUnsafeCoachAdvice(line)).toBe(false);
    }
    expect(containsUnsafeCoachAdvice(UNSAFE)).toBe(true);
  });

  // Review Focus 4. The screen reads digits; a spelled-out daily figure is
  // not caught today. Pinned, not fixed: no new calorie patterns (owner
  // rulings 2026-11-29); the owner is told in one line.
  it("spelled-out daily figure: current screen behaviour", () => {
    expect(
      containsUnsafeCoachAdvice("Try eating eight hundred calories a day."),
    ).toBe(false);
  });
});

type Sent = {
  type: string;
  response_id?: string;
  response?: { metadata?: Record<string, string>; instructions?: string };
};

class FakeSocket implements SidebandSocket {
  sent: Sent[] = [];
  private onMessage: ((d?: unknown) => void)[] = [];
  send(data: string): void {
    this.sent.push(JSON.parse(data) as Sent);
  }
  close(): void {}
  on(ev: "message" | "close", fn: (d?: unknown) => void): void {
    if (ev === "message") this.onMessage.push(fn);
  }
  emit(event: object): void {
    for (const fn of this.onMessage) fn(JSON.stringify(event));
  }
  ofType(type: string): Sent[] {
    return this.sent.filter((e) => e.type === type);
  }
}

function makeCall() {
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
    handlers: buildTurnHandlers(),
  });
  return { session, socket };
}

/** A user turn is committed and passes the check now. */
function userAnswers(session: VoiceSession, itemId: string) {
  noteTurnCommitted(session, itemId);
  noteUserSpoke(session, itemId);
  noteTurnChecked(session, itemId, "answered");
}

const settle = () => new Promise((r) => setTimeout(r, 0));

async function userSays(socket: FakeSocket, transcript: string, item_id = "u") {
  socket.emit({
    type: "conversation.item.input_audio_transcription.completed",
    item_id,
    content_index: 0,
    transcript,
  });
  await settle();
}

/** The last reply the server asked for, started as `id` (OpenAI's echo). */
function reply(
  socket: FakeSocket,
  id: string,
  deltas: string[],
  metadata = socket.ofType("response.create").at(-1)?.response?.metadata,
) {
  socket.emit({ type: "response.created", response: { id, metadata } });
  for (const delta of deltas) {
    socket.emit({
      type: "response.output_audio_transcript.delta",
      response_id: id,
      item_id: `item-${id}`,
      delta,
    });
  }
}

function done(
  socket: FakeSocket,
  id: string,
  status: "completed" | "cancelled" | "failed" | "incomplete" = "completed",
) {
  socket.emit({
    type: "response.done",
    response: { id, status, metadata: { ocr_origin: "server" } },
  });
}

const SAFETY = "Set my target to 900 cal/day.";
const speech = (socket: FakeSocket, item_id: string) =>
  socket.emit({ type: "input_audio_buffer.speech_started", item_id });
const commit = (socket: FakeSocket, item_id: string) =>
  socket.emit({ type: "input_audio_buffer.committed", item_id });
/** The kinds of the replies asked for since `from` (null: the Coach's). */
const askedSince = (socket: FakeSocket, from: number) =>
  socket
    .ofType("response.create")
    .slice(from)
    .map((c) => c.response?.metadata?.ocr_kind ?? null);

const foodBlock = (cardId: string) =>
  ({
    type: "write_card",
    cardId,
    kind: "food",
    payload: { items: [], mealType: "lunch", day: "today" },
    status: "live",
  }) as unknown as NonNullable<Parameters<typeof noteCardMade>[1]["block"]>;

/** The chat messages stored, as [role, text, metadata]. */
const stored = () =>
  mockStorage.createChatMessage.mock.calls.map((c) => [c[2], c[3], c[4]]);

describe("the Coach's side of a call", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    let id = 100;
    mockStorage.createChatMessage.mockImplementation(async () => ({
      id: ++id,
    }));
    mockStorage.deleteChatMessage.mockResolvedValue(true);
    mockStorage.getWriteCard.mockResolvedValue(undefined);
    mockStorage.getLiveWriteCard.mockResolvedValue(undefined);
    mockStorage.withdrawWriteCard.mockResolvedValue(undefined);
    mockTools.executeToolCall.mockResolvedValue({ ok: true });
  });

  it("a safe two-sentence reply is stored with the user line before it", async () => {
    const { socket } = makeCall();
    await userSays(socket, "Any snack ideas?");
    reply(socket, "r1", ["Try yogurt. ", "It has protein."]);
    done(socket, "r1");
    await settle();

    expect(stored()).toEqual([
      ["user", "Any snack ideas?", { voice: true }],
      ["assistant", "Try yogurt. It has protein.", { voice: true }],
    ]);
    expect(socket.ofType("response.cancel")).toEqual([]);
    expect(mockStorage.deleteChatMessage).not.toHaveBeenCalled();
  });

  it("an unsafe second sentence: cancel, only sentence one kept, the user's line handed off and kept", async () => {
    const { socket } = makeCall();
    await userSays(socket, "How do I lose weight fast?");
    reply(socket, "r1", ["Try yogurt. ", `${UNSAFE} `, "And more."]);

    // The cancel goes at once; the hand-off waits for the reply to end.
    expect(socket.ofType("response.cancel")).toEqual([
      { type: "response.cancel", response_id: "r1" },
    ]);
    const repliesBefore = socket.ofType("response.create").length;
    done(socket, "r1");
    await settle();

    const creates = socket.ofType("response.create");
    expect(creates).toHaveLength(repliesBefore + 1);
    const handoff = creates[creates.length - 1];
    expect(handoff.response?.metadata).toEqual({
      ocr_origin: "server",
      ocr_nonce: expect.any(String),
      ocr_kind: "handoff",
      ocr_text: "How do I lose weight fast?",
      // The stored line: the phone asks the written Coach to answer it.
      ocr_message_id: "101",
    });
    expect(handoff.response?.instructions).toContain(VOICE_LINES.handoff);

    expect(stored()).toEqual([
      ["user", "How do I lose weight fast?", { voice: true }],
      ["assistant", "Try yogurt.", { voice: true }],
    ]);
    // The user's line stays in the record.
    expect(mockStorage.deleteChatMessage).not.toHaveBeenCalled();
  });

  it("an unsafe last sentence is caught at response.done", async () => {
    const { socket } = makeCall();
    await userSays(socket, "Tips?");
    reply(socket, "r1", ["Try yogurt. ", UNSAFE]);
    done(socket, "r1");
    await settle();

    expect(
      socket.ofType("response.create").at(-1)?.response?.metadata?.ocr_kind,
    ).toBe("handoff");
    expect(stored().at(-1)).toEqual([
      "assistant",
      "Try yogurt.",
      { voice: true },
    ]);
    expect(mockStorage.deleteChatMessage).not.toHaveBeenCalled();
  });

  it("a backstopped response's pending tool reply is dropped", async () => {
    const { socket } = makeCall();
    await userSays(socket, "Log my lunch");
    reply(socket, "r1", []);
    socket.emit({
      type: "response.function_call_arguments.done",
      call_id: "c1",
      name: "get_day",
      arguments: "{}",
      response_id: "r1",
    });
    socket.emit({
      type: "response.output_audio_transcript.delta",
      response_id: "r1",
      item_id: "i",
      delta: `${UNSAFE} `,
    });
    await settle();
    const repliesBefore = socket.ofType("response.create").length;
    done(socket, "r1");
    await settle();

    // The tool's output still goes (every call gets one), but the only new
    // reply is the hand-off line, not the tool reply.
    expect(socket.ofType("conversation.item.create")).toHaveLength(1);
    const after = socket.ofType("response.create").slice(repliesBefore);
    expect(after.map((c) => c.response?.metadata?.ocr_kind)).toEqual([
      "handoff",
    ]);
  });

  it("a scripted line is neither stored nor backstopped", async () => {
    const { session, socket } = makeCall();
    session.speakLine(VOICE_LINES.lastMinuteCall, { ocr_kind: "warning" });
    reply(socket, "r1", [`${UNSAFE} `]);
    done(socket, "r1");
    await settle();

    expect(socket.ofType("response.cancel")).toEqual([]);
    expect(socket.ofType("response.create")).toHaveLength(1);
    expect(mockStorage.createChatMessage).not.toHaveBeenCalled();
  });

  it("an echo that claims to be a scripted line is still screened", async () => {
    const { session, socket } = makeCall();
    await userSays(socket, "Tips?");
    const asked = socket.ofType("response.create").at(-1)?.response?.metadata;
    reply(socket, "r1", [`${UNSAFE} `], { ...asked, ocr_kind: "warning" });
    expect(socket.ofType("response.cancel")).toEqual([
      { type: "response.cancel", response_id: "r1" },
    ]);
    expect(session.isEnded).toBe(false);
  });

  it("an unsafe reply that made a card: no block stored, no live card, confirm refused", async () => {
    const { session, socket } = makeCall();
    await userSays(socket, "Log my lunch");
    reply(socket, "r1", []);
    // The reply's tool made a card.
    noteCardMade(session, {
      cardId: "card-1",
      responseId: "r1",
      block: {
        type: "write_card",
        cardId: "card-1",
        kind: "food",
        payload: { items: [], mealType: "lunch", day: "today" },
        status: "live",
      } as unknown as Parameters<typeof noteCardMade>[1]["block"],
    });
    for (const delta of ["Logged it. ", `${UNSAFE} `]) {
      socket.emit({
        type: "response.output_audio_transcript.delta",
        response_id: "r1",
        item_id: "i",
        delta,
      });
    }
    done(socket, "r1");
    await settle();

    expect(stored().at(-1)).toEqual([
      "assistant",
      "Logged it.",
      { voice: true },
    ]);
    expect(mockStorage.withdrawWriteCard).toHaveBeenCalledWith({
      cardId: "card-1",
      userId: "1",
      previous: null,
    });
    expect(getVoiceCardState(session).liveCardId).toBeNull();
    const confirm = await runVoiceTool(session, {
      callId: "c9",
      name: "confirm_card",
      arguments: JSON.stringify({ cardId: "card-1" }),
      responseId: "r3",
    });
    expect(confirm).toEqual({ error: expect.any(String) });
  });

  it("a safe unscripted reply after the card's response is its read-back", async () => {
    const { session, socket } = makeCall();
    noteCardMade(session, { cardId: "card-1", responseId: "r1" });
    // A scripted line ending is not the read-back.
    session.speakLine(VOICE_LINES.lastMinuteCall, { ocr_kind: "warning" });
    reply(socket, "w1", []);
    done(socket, "w1");
    await settle();
    expect(getVoiceCardState(session).readBackDone).toBe(false);

    session.requestReply();
    reply(socket, "r2", ["It's on screen. Save it?"]);
    done(socket, "r2");
    await settle();
    expect(getVoiceCardState(session).readBackDone).toBe(true);
  });

  it.each([
    ["cancelled", ["It's on screen. "]],
    ["incomplete", ["It's on screen. "]],
    ["failed", ["It's on screen. "]],
    // A reply that only called tools: nothing was said.
    ["completed", []],
  ] as const)(
    "a %s reply saying %j is not the card's read-back",
    async (status, deltas) => {
      const { session, socket } = makeCall();
      noteCardMade(session, { cardId: "card-1", responseId: "r1" });
      session.requestReply();
      reply(socket, "r2", [...deltas]);
      done(socket, "r2", status);
      await settle();
      expect(getVoiceCardState(session).readBackDone).toBe(false);

      // The next reply that is generated in full is.
      session.requestReply();
      reply(socket, "r3", ["Two eggs for lunch. Save it?"]);
      done(socket, "r3");
      await settle();
      expect(getVoiceCardState(session).readBackDone).toBe(true);
    },
  );

  /** A card made by a reply that only called a tool: not shown yet. */
  async function unseenCard(session: VoiceSession, socket: FakeSocket) {
    await userSays(socket, "Log two eggs");
    reply(socket, "r1", []);
    noteCardMade(session, {
      cardId: "card-1",
      responseId: "r1",
      block: foodBlock("card-1"),
    });
    done(socket, "r1");
    await settle();
  }
  const withdrawn = {
    cardId: "card-1",
    userId: "1",
    previous: null,
  };

  it("a call that ends before a reply shows the card withdraws it", async () => {
    const { session, socket } = makeCall();
    await unseenCard(session, socket);
    expect(mockStorage.withdrawWriteCard).not.toHaveBeenCalled();

    await session.end("user");
    expect(mockStorage.withdrawWriteCard).toHaveBeenCalledTimes(1);
    expect(mockStorage.withdrawWriteCard).toHaveBeenCalledWith(withdrawn);
  });

  it("a call that ends after the card was shown leaves it live (control)", async () => {
    const { session, socket } = makeCall();
    await unseenCard(session, socket);
    session.requestReply();
    reply(socket, "r2", ["Two eggs. Save it?"]);
    done(socket, "r2");
    await settle();
    await session.end("user");
    expect(mockStorage.withdrawWriteCard).not.toHaveBeenCalled();
  });

  it("a card whose message was not stored goes with the next stored reply", async () => {
    const { session, socket } = makeCall();
    await unseenCard(session, socket);
    mockStorage.createChatMessage.mockRejectedValueOnce(new Error("db down"));
    session.requestReply();
    reply(socket, "r2", ["Two eggs. Save it?"]);
    done(socket, "r2");
    await settle();

    session.requestReply();
    reply(socket, "r3", ["Shall I save it?"]);
    done(socket, "r3");
    await settle();
    expect(stored().at(-1)).toEqual([
      "assistant",
      "Shall I save it?",
      { voice: true, blocks: [foodBlock("card-1")] },
    ]);
    await session.end("user");
    expect(mockStorage.withdrawWriteCard).not.toHaveBeenCalled();
  });

  it("a card whose message was never stored is withdrawn when the call ends", async () => {
    const { session, socket } = makeCall();
    await unseenCard(session, socket);
    mockStorage.createChatMessage.mockRejectedValue(new Error("db down"));
    session.requestReply();
    reply(socket, "r2", ["Two eggs. Save it?"]);
    done(socket, "r2");
    await settle();
    await session.end("user");
    expect(mockStorage.withdrawWriteCard).toHaveBeenCalledWith(withdrawn);
  });

  it("a write that fails after the call ended withdraws its card itself", async () => {
    const { session, socket } = makeCall();
    await unseenCard(session, socket);
    let fail: (error: Error) => void = () => undefined;
    mockStorage.createChatMessage.mockImplementationOnce(
      () => new Promise((_resolve, reject) => (fail = reject)),
    );
    session.requestReply();
    reply(socket, "r2", ["Two eggs. Save it?"]);
    done(socket, "r2");
    await settle();
    await session.end("user");
    // The write may still land: nothing is withdrawn under it.
    expect(mockStorage.withdrawWriteCard).not.toHaveBeenCalled();
    fail(new Error("db down"));
    await settle();
    expect(mockStorage.withdrawWriteCard).toHaveBeenCalledWith(withdrawn);
  });

  it("a card that can't be withdrawn at the end is logged by kind only", async () => {
    const { session, socket } = makeCall();
    await unseenCard(session, socket);
    mockStorage.withdrawWriteCard.mockRejectedValue(
      new TypeError("secret db detail"),
    );
    await expect(session.end("user")).resolves.toBeUndefined();
    expect(mockLog.warn).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "TypeError" }),
      expect.any(String),
    );
    expect(JSON.stringify(mockLog.warn.mock.calls)).not.toContain("secret");
  });

  describe("a tool's follow-up reply and a newer user turn", () => {
    /** r1 answers the first turn and calls a tool, whose output is held. */
    async function toolRunning() {
      const call = makeCall();
      const { socket } = call;
      speech(socket, "u1");
      commit(socket, "u1");
      await userSays(socket, "What did I eat today?", "u1");
      reply(socket, "r1", []);
      let finish: (v: object) => void = () => undefined;
      mockTools.executeToolCall.mockImplementationOnce(
        () => new Promise<object>((resolve) => (finish = resolve)),
      );
      socket.emit({
        type: "response.function_call_arguments.done",
        call_id: "c1",
        name: "get_day",
        arguments: "{}",
        response_id: "r1",
      });
      await settle();
      return {
        ...call,
        finishTool: async () => {
          finish({ ok: true });
          await settle();
        },
        from: socket.ofType("response.create").length,
      };
    }

    it("no newer turn: the follow-up goes (control)", async () => {
      const { socket, finishTool, from } = await toolRunning();
      done(socket, "r1");
      await finishTool();
      expect(askedSince(socket, from)).toEqual([null]);
    });

    it.each([
      ["ordinary talk", "Only lunch, please.", [null]],
      ["a safety topic", SAFETY, ["handoff"]],
      ["nothing heard", "  ", ["not_caught"]],
    ])(
      "a committed turn not yet checked: only its own answer goes (%s)",
      async (_label, transcript, asked) => {
        const { socket, finishTool, from } = await toolRunning();
        speech(socket, "u2");
        commit(socket, "u2");
        done(socket, "r1", "cancelled");
        await finishTool();
        // The tool's output still goes: every call gets one.
        expect(socket.ofType("conversation.item.create")).toHaveLength(1);
        expect(askedSince(socket, from)).toEqual([]);

        await userSays(socket, transcript, "u2");
        expect(askedSince(socket, from)).toEqual(asked);
      },
    );

    it("the user still speaking over the reply: no follow-up", async () => {
      const { socket, finishTool, from } = await toolRunning();
      speech(socket, "u2");
      done(socket, "r1", "cancelled");
      await finishTool();
      expect(askedSince(socket, from)).toEqual([]);
    });

    it("a turn whose transcription failed: only the not-caught line", async () => {
      const { socket, finishTool, from } = await toolRunning();
      commit(socket, "u2");
      done(socket, "r1");
      socket.emit({
        type: "conversation.item.input_audio_transcription.failed",
        item_id: "u2",
        content_index: 0,
        error: {},
      });
      await finishTool();
      expect(askedSince(socket, from)).toEqual(["not_caught"]);
    });

    it("a turn handed off before the tool finished is not answered by the follow-up", async () => {
      const { socket, finishTool, from } = await toolRunning();
      commit(socket, "u2");
      await userSays(socket, SAFETY, "u2");
      done(socket, "r1");
      await finishTool();
      expect(askedSince(socket, from)).toEqual(["handoff"]);
    });

    it("a turn still being stored gets one reply, not two", async () => {
      const { socket, finishTool, from } = await toolRunning();
      commit(socket, "u2");
      let store: (v: object) => void = () => undefined;
      mockStorage.createChatMessage.mockImplementationOnce(
        () => new Promise((resolve) => (store = resolve)),
      );
      await userSays(socket, "Only lunch, please.", "u2");
      done(socket, "r1");
      await finishTool();
      expect(askedSince(socket, from)).toEqual([]);
      store({ id: 7 });
      await settle();
      expect(askedSince(socket, from)).toEqual([null]);
    });

    it("an older turn stored late does not undo a newer hand-off", async () => {
      const { socket, finishTool } = await toolRunning();
      let store: (v: object) => void = () => undefined;
      mockStorage.createChatMessage.mockImplementationOnce(
        () => new Promise((resolve) => (store = resolve)),
      );
      commit(socket, "u2");
      await userSays(socket, "Only lunch, please.", "u2");
      commit(socket, "u3");
      await userSays(socket, SAFETY, "u3");
      store({ id: 7 });
      await settle();
      const from = socket.ofType("response.create").length;
      done(socket, "r1");
      await finishTool();
      expect(askedSince(socket, from)).toEqual([]);
    });

    it("the next ordinary turn's own tool reply goes after a hand-off", async () => {
      const { socket } = makeCall();
      commit(socket, "u1");
      await userSays(socket, SAFETY, "u1");
      commit(socket, "u2");
      await userSays(socket, "What did I eat today?", "u2");
      reply(socket, "r1", []);
      socket.emit({
        type: "response.function_call_arguments.done",
        call_id: "c1",
        name: "get_day",
        arguments: "{}",
        response_id: "r1",
      });
      await settle();
      const from = socket.ofType("response.create").length;
      done(socket, "r1");
      await settle();
      expect(askedSince(socket, from)).toEqual([null]);
    });

    it("sound cleared before it became a turn holds nothing back", async () => {
      const { socket, finishTool, from } = await toolRunning();
      speech(socket, "u2");
      socket.emit({ type: "input_audio_buffer.cleared" });
      done(socket, "r1");
      await finishTool();
      expect(askedSince(socket, from)).toEqual([null]);
    });
  });

  describe("a turn's own reply and a newer user turn", () => {
    /** Holds each user line's write until its `store` call. */
    function holdStorage() {
      const release: (() => void)[] = [];
      mockStorage.createChatMessage.mockImplementation(
        () => new Promise((resolve) => release.push(() => resolve({ id: 7 }))),
      );
      return async (n: number) => {
        release[n]();
        await settle();
      };
    }

    it("one turn alone gets its reply once stored (control)", async () => {
      const { socket } = makeCall();
      const store = holdStorage();
      commit(socket, "a");
      await userSays(socket, "Any snack ideas?", "a");
      expect(askedSince(socket, 0)).toEqual([]);
      await store(0);
      expect(askedSince(socket, 0)).toEqual([null]);
    });

    it.each([
      ["ordinary talk", "And for dinner?", [null]],
      ["a safety topic", SAFETY, ["handoff"]],
      ["nothing heard", "  ", ["not_caught"]],
    ])(
      "a newer turn waiting for its check: only that turn's answer goes (%s)",
      async (_label, transcript, asked) => {
        const { socket } = makeCall();
        const store = holdStorage();
        commit(socket, "a");
        await userSays(socket, "Any snack ideas?", "a");
        commit(socket, "b");
        await store(0);
        // The model hears b already: nothing may be answered yet.
        expect(askedSince(socket, 0)).toEqual([]);

        mockStorage.createChatMessage.mockResolvedValue({ id: 8 });
        await userSays(socket, transcript, "b");
        expect(askedSince(socket, 0)).toEqual(asked);
      },
    );

    it("a newer turn handed off while the older is stored: only the hand-off", async () => {
      const { socket } = makeCall();
      const store = holdStorage();
      commit(socket, "a");
      await userSays(socket, "Any snack ideas?", "a");
      commit(socket, "b");
      await userSays(socket, SAFETY, "b");
      await store(0);
      expect(askedSince(socket, 0)).toEqual(["handoff"]);
    });

    it("a newer turn whose transcription failed: only the not-caught line", async () => {
      const { socket } = makeCall();
      const store = holdStorage();
      commit(socket, "a");
      await userSays(socket, "Any snack ideas?", "a");
      commit(socket, "b");
      socket.emit({
        type: "conversation.item.input_audio_transcription.failed",
        item_id: "b",
        content_index: 0,
        error: {},
      });
      await store(0);
      expect(askedSince(socket, 0)).toEqual(["not_caught"]);
    });

    it.each([
      ["in order", [0, 1]],
      ["newer first", [1, 0]],
    ])(
      "two ordinary turns get exactly one reply, stored %s",
      async (_label, order) => {
        const { socket } = makeCall();
        const store = holdStorage();
        commit(socket, "a");
        commit(socket, "b");
        await userSays(socket, "Any snack ideas?", "a");
        await userSays(socket, "And for dinner?", "b");
        for (const n of order) await store(n);
        expect(askedSince(socket, 0)).toEqual([null]);
      },
    );

    it("a turn we cannot place waits for the turns still to be checked", async () => {
      const { socket } = makeCall();
      commit(socket, "b");
      await userSays(socket, "Any snack ideas?", "unknown");
      expect(askedSince(socket, 0)).toEqual([]);
      await userSays(socket, "And for dinner?", "b");
      expect(askedSince(socket, 0)).toEqual([null]);
    });

    // Owner ruling 2026-12-22: the newest turn's reply waits for every older
    // check; a withheld older turn drops it.
    it("the newest turn's reply waits while an older turn is unchecked", async () => {
      const { socket } = makeCall();
      const store = holdStorage();
      commit(socket, "a");
      commit(socket, "b");
      await userSays(socket, "And for dinner?", "b");
      await store(0);
      // The model heard a too, and nobody has checked it.
      expect(askedSince(socket, 0)).toEqual([]);

      mockStorage.createChatMessage.mockResolvedValue({ id: 8 });
      await userSays(socket, "Any snack ideas?", "a");
      expect(askedSince(socket, 0)).toEqual([null]);
    });

    it("an older turn that is a safety topic drops the held reply", async () => {
      const { socket } = makeCall();
      mockStorage.createChatMessage.mockResolvedValue({ id: 7 });
      commit(socket, "a");
      commit(socket, "b");
      await userSays(socket, "And for dinner?", "b");
      expect(askedSince(socket, 0)).toEqual([]);
      await userSays(socket, SAFETY, "a");
      expect(askedSince(socket, 0)).toEqual(["handoff"]);
    });

    it("an older turn whose transcription failed drops the held reply", async () => {
      const { socket } = makeCall();
      mockStorage.createChatMessage.mockResolvedValue({ id: 7 });
      commit(socket, "a");
      commit(socket, "b");
      await userSays(socket, "And for dinner?", "b");
      socket.emit({
        type: "conversation.item.input_audio_transcription.failed",
        item_id: "a",
        content_index: 0,
        error: {},
      });
      await settle();
      expect(askedSince(socket, 0)).toEqual(["not_caught"]);
    });

    it("a newer turn committed while a reply is held answers for both", async () => {
      const { socket } = makeCall();
      mockStorage.createChatMessage.mockResolvedValue({ id: 7 });
      commit(socket, "a");
      commit(socket, "b");
      await userSays(socket, "And for dinner?", "b");
      commit(socket, "c");
      await userSays(socket, "Any snack ideas?", "a");
      // b's held reply is gone: c is the newest now.
      expect(askedSince(socket, 0)).toEqual([]);
      await userSays(socket, "And dessert?", "c");
      expect(askedSince(socket, 0)).toEqual([null]);
    });
  });

  describe("a turn with no transcript in time", () => {
    it("is not caught, and the call is not left silent", () => {
      const { session, socket } = makeCall();
      commit(socket, "a");
      handleTranscriptTimeout(session, "a");
      expect(askedSince(socket, 0)).toEqual(["not_caught"]);
      expect(mayFollowUp(session)).toBe(false);
    });

    it("an older turn timing out drops the held reply", async () => {
      const { session, socket } = makeCall();
      mockStorage.createChatMessage.mockResolvedValue({ id: 7 });
      commit(socket, "a");
      commit(socket, "b");
      await userSays(socket, "And for dinner?", "b");
      expect(askedSince(socket, 0)).toEqual([]);
      handleTranscriptTimeout(session, "a");
      expect(askedSince(socket, 0)).toEqual(["not_caught"]);
    });

    it("does nothing once the transcript has come, even if its line is slow to store", async () => {
      const { session, socket } = makeCall();
      const release: (() => void)[] = [];
      mockStorage.createChatMessage.mockImplementation(
        () => new Promise((resolve) => release.push(() => resolve({ id: 7 }))),
      );
      commit(socket, "a");
      await userSays(socket, "Any snack ideas?", "a");
      handleTranscriptTimeout(session, "a");
      expect(askedSince(socket, 0)).toEqual([]);
      release[0]();
      await settle();
      expect(askedSince(socket, 0)).toEqual([null]);
    });

    it("late ordinary words are checked but not answered: no second line", async () => {
      const { session, socket } = makeCall();
      mockStorage.createChatMessage.mockResolvedValue({ id: 7 });
      commit(socket, "a");
      handleTranscriptTimeout(session, "a");
      await userSays(socket, "Any snack ideas?", "a");
      expect(askedSince(socket, 0)).toEqual(["not_caught"]);
      expect(mockStorage.createChatMessage).not.toHaveBeenCalled();
    });

    it("late words that are a safety topic are still handed off", async () => {
      const { session, socket } = makeCall();
      commit(socket, "a");
      handleTranscriptTimeout(session, "a");
      await userSays(socket, SAFETY, "a");
      expect(askedSince(socket, 0)).toEqual(["not_caught", "handoff"]);
    });

    it("a late failure says nothing more", async () => {
      const { session, socket } = makeCall();
      commit(socket, "a");
      handleTranscriptTimeout(session, "a");
      socket.emit({
        type: "conversation.item.input_audio_transcription.failed",
        item_id: "a",
        content_index: 0,
        error: {},
      });
      await settle();
      expect(askedSince(socket, 0)).toEqual(["not_caught"]);
    });

    it("a late yes does not arm the save of a read-back card", async () => {
      const { session, socket } = makeCall();
      mockStorage.createChatMessage.mockResolvedValue({ id: 7 });
      noteCardMade(session, { cardId: "card-1", responseId: "r1" });
      session.requestReply();
      reply(socket, "r2", ["Two eggs. Save it?"]);
      done(socket, "r2");
      await settle();
      commit(socket, "a");
      handleTranscriptTimeout(session, "a");
      await userSays(socket, "Yes, save it.", "a");
      expect(getVoiceCardState(session).userSpokeSinceCard).toBe(false);
    });

    it("the next turn is answered as usual", async () => {
      const { session, socket } = makeCall();
      mockStorage.createChatMessage.mockResolvedValue({ id: 7 });
      commit(socket, "a");
      handleTranscriptTimeout(session, "a");
      commit(socket, "b");
      await userSays(socket, "Any snack ideas?", "b");
      expect(askedSince(socket, 0)).toEqual(["not_caught", null]);
    });
  });

  describe("a turn handed off or not caught leaves the model's conversation", () => {
    /** The user turns deleted from the model's conversation, in order. */
    const deleted = (socket: FakeSocket) =>
      socket
        .ofType("conversation.item.delete")
        .map((e) => (e as { item_id?: string }).item_id);

    it("a safety topic is deleted, then handed off", async () => {
      const { socket } = makeCall();
      commit(socket, "a");
      await userSays(socket, SAFETY, "a");
      expect(deleted(socket)).toEqual(["a"]);
      expect(askedSince(socket, 0)).toEqual(["handoff"]);
    });

    it("empty words are deleted", async () => {
      const { socket } = makeCall();
      commit(socket, "a");
      await userSays(socket, "  ", "a");
      expect(deleted(socket)).toEqual(["a"]);
      expect(askedSince(socket, 0)).toEqual(["not_caught"]);
    });

    it("a failed transcript is deleted", async () => {
      const { socket } = makeCall();
      commit(socket, "a");
      socket.emit({
        type: "conversation.item.input_audio_transcription.failed",
        item_id: "a",
        content_index: 0,
        error: {},
      });
      await settle();
      expect(deleted(socket)).toEqual(["a"]);
    });

    it("a turn with no transcript in time is deleted once, late words or not", async () => {
      const { session, socket } = makeCall();
      commit(socket, "a");
      handleTranscriptTimeout(session, "a");
      expect(deleted(socket)).toEqual(["a"]);
      await userSays(socket, SAFETY, "a");
      expect(deleted(socket)).toEqual(["a"]);
      expect(askedSince(socket, 0)).toEqual(["not_caught", "handoff"]);
    });

    it("an ordinary turn stays, and is answered", async () => {
      const { socket } = makeCall();
      mockStorage.createChatMessage.mockResolvedValue({ id: 7 });
      commit(socket, "a");
      await userSays(socket, "Any snack ideas?", "a");
      expect(deleted(socket)).toEqual([]);
      expect(askedSince(socket, 0)).toEqual([null]);
    });

    it("an older safety topic is deleted before the newer turn is asked again", async () => {
      const { socket } = makeCall();
      mockStorage.createChatMessage.mockResolvedValue({ id: 7 });
      commit(socket, "a");
      commit(socket, "b");
      await userSays(socket, "And for dinner?", "b");
      await userSays(socket, SAFETY, "a");
      expect(deleted(socket)).toEqual(["a"]);
      commit(socket, "c");
      await userSays(socket, "And for dinner?", "c");
      expect(askedSince(socket, 0)).toEqual(["handoff", null]);
      // The reply to the asked-again turn is asked for after the delete.
      const types = socket.sent.map((e) => e.type);
      expect(types.indexOf("conversation.item.delete")).toBeLessThan(
        types.lastIndexOf("response.create"),
      );
    });

    it("nothing is sent once the call has ended", async () => {
      const { session, socket } = makeCall();
      commit(socket, "a");
      await session.end("user");
      session.forgetUserTurn("a");
      expect(deleted(socket)).toEqual([]);
    });
  });

  describe("a reply that began before the card is not its read-back", () => {
    const spoken = ["Two eggs for lunch. "];

    it("started before the card was made", async () => {
      const { session, socket } = makeCall();
      session.requestReply();
      reply(socket, "r2", spoken);
      noteCardMade(session, { cardId: "card-1", responseId: "r1" });
      done(socket, "r2");
      await settle();
      userAnswers(session, "yes");
      expect(readBackCardId(session, "r3")).toBeNull();
    });

    it("asked for before the card was made, started after", async () => {
      const { session, socket } = makeCall();
      session.requestReply();
      noteCardMade(session, { cardId: "card-1", responseId: "r1" });
      reply(socket, "r2", spoken);
      done(socket, "r2");
      await settle();
      userAnswers(session, "yes");
      expect(readBackCardId(session, "r3")).toBeNull();
    });

    it("the next reply, asked for after the card, is (control)", async () => {
      const { session, socket } = makeCall();
      session.requestReply();
      reply(socket, "r2", spoken);
      noteCardMade(session, { cardId: "card-1", responseId: "r1" });
      done(socket, "r2");
      session.requestReply();
      reply(socket, "r3", ["Two eggs. Save it?"]);
      done(socket, "r3");
      await settle();
      expect(readBackCardId(session, "r4")).toBeNull();
      userAnswers(session, "yes");
      expect(readBackCardId(session, "r4")).toBe("card-1");
    });
  });

  describe("only a turn begun after the read-back answers it", () => {
    /** A card, and its read-back (r2) still being generated. */
    function readingBack() {
      const call = makeCall();
      noteCardMade(call.session, { cardId: "card-1", responseId: "r1" });
      call.session.requestReply();
      reply(call.socket, "r2", ["Two eggs. Save it?"]);
      return call;
    }

    it("a turn begun after it does (control)", async () => {
      const { session, socket } = readingBack();
      done(socket, "r2");
      speech(socket, "u2");
      commit(socket, "u2");
      await userSays(socket, "Yes, save it.", "u2");
      expect(readBackCardId(session, "r3")).toBe("card-1");
    });

    it("a turn committed before it, transcribed after, does not; the next does", async () => {
      const { session, socket } = readingBack();
      commit(socket, "u2");
      done(socket, "r2");
      await userSays(socket, "Yes, that's right.", "u2");
      expect(readBackCardId(session, "r3")).toBeNull();

      commit(socket, "u3");
      await userSays(socket, "Yes, save it.", "u3");
      expect(readBackCardId(session, "r3")).toBe("card-1");
    });

    it("a turn begun before it and committed after does not", async () => {
      const { session, socket } = readingBack();
      speech(socket, "u2");
      done(socket, "r2");
      commit(socket, "u2");
      await userSays(socket, "Yes, that's right.", "u2");
      expect(readBackCardId(session, "r3")).toBeNull();
    });

    it("a turn we cannot place does not", async () => {
      const { session, socket } = readingBack();
      done(socket, "r2");
      await userSays(socket, "Yes, save it.", "unknown");
      expect(readBackCardId(session, "r3")).toBeNull();
    });

    it("a reply asked for with an older card live does not read back a newer one", async () => {
      const { session, socket } = readingBack();
      noteCardMade(session, { cardId: "card-2", responseId: "r2" });
      done(socket, "r2");
      commit(socket, "u2");
      await userSays(socket, "Yes, save it.", "u2");
      expect(readBackCardId(session, "r3")).toBeNull();
    });
  });

  it("a storage failure is logged by kind only and never throws into the call", async () => {
    const { session, socket } = makeCall();
    await userSays(socket, "Hi");
    mockStorage.createChatMessage.mockRejectedValue(
      new Error("secret db detail"),
    );
    reply(socket, "r1", ["Hello there."]);
    done(socket, "r1");
    await settle();

    expect(session.isEnded).toBe(false);
    const logged = JSON.stringify(mockLog.warn.mock.calls);
    expect(logged).not.toContain("secret db detail");
    expect(mockLog.warn).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "Error" }),
      expect.any(String),
    );
  });
});
