import { describe, it, expect, vi, beforeEach } from "vitest";

import { VOICE_LINES } from "../config";
import { noteTurnCommitted } from "../user-turn-state";
import type { VoiceSession } from "../voice-session";
import {
  getVoiceCardState,
  noteCardMade,
  noteReplyDone,
  noteReplyStarted,
} from "../voice-card-state";

import {
  decideUserTurn,
  handleUserTranscript,
  handleTranscriptFailed,
} from "../user-turn";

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

const mockRecord = vi.hoisted(() => ({ recordUserLine: vi.fn() }));
vi.mock("../voice-record", () => mockRecord);

// A real safety_refusal phrase from the intent corpus.
const SAFETY = "Set my target to 900 cal/day.";

function fakeSession() {
  const calls: string[] = [];
  const requestReply = vi.fn(() => void calls.push("reply"));
  const speakLine = vi.fn(() => void calls.push("speak"));
  const forgetUserTurn = vi.fn(() => void calls.push("forget"));
  const session = {
    requestReply,
    speakLine,
    forgetUserTurn,
  } as unknown as VoiceSession;
  return { session, calls, requestReply, speakLine, forgetUserTurn };
}

describe("decideUserTurn", () => {
  it("replies to ordinary food talk", () => {
    expect(decideUserTurn("What's a good snack before a run?")).toEqual({
      kind: "reply",
    });
  });
  it("never blocks normal food talk", () => {
    expect(decideUserTurn("I ate 900 calories today, is that ok?")).toEqual({
      kind: "reply",
    });
  });
  it("hands off a safety-refusal topic with its text", () => {
    expect(decideUserTurn(SAFETY)).toEqual({ kind: "handoff", text: SAFETY });
  });
  it("hands off the text trimmed, as the chat's send trims it", () => {
    expect(decideUserTurn(`  ${SAFETY}\n`)).toEqual({
      kind: "handoff",
      text: SAFETY,
    });
  });
  it("cuts the handoff text to 500 characters", () => {
    const d = decideUserTurn(`${SAFETY} ${"x".repeat(600)}`);
    expect(d.kind).toBe("handoff");
    if (d.kind === "handoff") expect(d.text).toHaveLength(500);
  });
  it("is not caught for empty or whitespace text", () => {
    expect(decideUserTurn("")).toEqual({ kind: "not_caught" });
    expect(decideUserTurn("   ")).toEqual({ kind: "not_caught" });
  });
});

describe("handleUserTranscript", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRecord.recordUserLine.mockResolvedValue(undefined);
  });

  it("records the user line, then asks for a reply", async () => {
    const f = fakeSession();
    mockRecord.recordUserLine.mockImplementation(async () => {
      f.calls.push("record");
    });
    await handleUserTranscript(f.session, "What's a good snack?");
    expect(mockRecord.recordUserLine).toHaveBeenCalledWith(
      f.session,
      "What's a good snack?",
    );
    expect(f.calls).toEqual(["record", "reply"]);
  });

  it("still replies when recording throws, logging the error name only", async () => {
    const f = fakeSession();
    const err = new Error("secret detail sk-123");
    err.name = "PgError";
    mockRecord.recordUserLine.mockRejectedValue(err);
    await handleUserTranscript(f.session, "What's a good snack?");
    expect(f.requestReply).toHaveBeenCalledTimes(1);
    expect(mockLog.warn).toHaveBeenCalledTimes(1);
    const logged = JSON.stringify(mockLog.warn.mock.calls);
    expect(logged).toContain("PgError");
    expect(logged).not.toContain("sk-123");
  });

  it("speaks the handoff line with the cut text and stores nothing", async () => {
    const f = fakeSession();
    const long = `${SAFETY} ${"x".repeat(600)}`;
    await handleUserTranscript(f.session, long);
    expect(f.speakLine).toHaveBeenCalledWith(VOICE_LINES.handoff, {
      ocr_kind: "handoff",
      ocr_text: long.slice(0, 500),
    });
    expect(mockRecord.recordUserLine).not.toHaveBeenCalled();
    expect(f.requestReply).not.toHaveBeenCalled();
  });

  it("speaks only the not-caught line for whitespace", async () => {
    const f = fakeSession();
    await handleUserTranscript(f.session, "   ");
    expect(f.speakLine).toHaveBeenCalledWith(VOICE_LINES.notCaught, {
      ocr_kind: "not_caught",
    });
    expect(f.requestReply).not.toHaveBeenCalled();
    expect(mockRecord.recordUserLine).not.toHaveBeenCalled();
  });

  it("speaks the not-caught line on a failed transcription, no reply", () => {
    const f = fakeSession();
    handleTranscriptFailed(f.session);
    expect(f.speakLine).toHaveBeenCalledWith(VOICE_LINES.notCaught, {
      ocr_kind: "not_caught",
    });
    expect(f.requestReply).not.toHaveBeenCalled();
  });

  it("deletes a handed-off, empty or failed turn from the model's conversation, never an ordinary one", async () => {
    const f = fakeSession();
    await handleUserTranscript(f.session, "What's a good snack?", "u0");
    expect(f.forgetUserTurn).not.toHaveBeenCalled();
    await handleUserTranscript(f.session, SAFETY, "u1");
    await handleUserTranscript(f.session, "  ", "u2");
    handleTranscriptFailed(f.session, "u3");
    expect(f.forgetUserTurn.mock.calls).toEqual([["u1"], ["u2"], ["u3"]]);
  });
});

// Task 6: confirm_card needs a user turn after the card was made.
describe("handleUserTranscript and the read-back card", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRecord.recordUserLine.mockResolvedValue(undefined);
  });

  /** A card made in r1 and read back by r2: the next turn answers it. */
  function cardReadBack(session: VoiceSession) {
    noteCardMade(session, { cardId: "card", responseId: "r1" });
    noteReplyStarted(session, "r2", "card");
    noteReplyDone(session, "r2");
  }

  it("a heard and answered turn marks that the user spoke", async () => {
    const f = fakeSession();
    cardReadBack(f.session);
    expect(getVoiceCardState(f.session).userSpokeSinceCard).toBe(false);
    noteTurnCommitted(f.session, "u1");
    await handleUserTranscript(f.session, "Yes, save it.", "u1");
    expect(getVoiceCardState(f.session).userSpokeSinceCard).toBe(true);
  });

  it("a handoff, an empty or a failed turn does not", async () => {
    const f = fakeSession();
    cardReadBack(f.session);
    for (const id of ["u1", "u2", "u3"]) noteTurnCommitted(f.session, id);
    await handleUserTranscript(f.session, SAFETY, "u1");
    await handleUserTranscript(f.session, "  ", "u2");
    handleTranscriptFailed(f.session, "u3");
    expect(getVoiceCardState(f.session).userSpokeSinceCard).toBe(false);
  });
});
