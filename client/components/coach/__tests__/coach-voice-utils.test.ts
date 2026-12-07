import { describe, it, expect, vi } from "vitest";
import { ErrorCode } from "@shared/constants/error-codes";
import { buildCoachStreamBody } from "@/lib/coach-stream-body";
import {
  INITIAL_VOICE_CALL_STATE,
  VOICE_MESSAGES_POLL_MS,
  buildVoiceSessionBody,
  callConnecting,
  callLive,
  clearVoiceNoticeSeen,
  endCall,
  endLineFor,
  endLineNeedsStatus,
  handoffErrorPlan,
  handoffFallback,
  handoffSend,
  isAudioFocusLoss,
  messagesRefetchInterval,
  parseVoiceStatus,
  parseVoiceSessionAnswer,
  reduceVoiceEvent,
  tickMinute,
  voiceButtonVisible,
  voiceEndPath,
  VOICE_NOTICE,
  VOICE_NOTICE_SEEN_KEY,
  type VoiceCallState,
  type VoiceEndReason,
} from "../coach-voice-utils";

const asyncStorage = vi.hoisted(() => ({ removeItem: vi.fn() }));
vi.mock("@react-native-async-storage/async-storage", () => ({
  default: asyncStorage,
}));

const live: VoiceCallState = { status: "live", minutesLeft: 5 };

function created(metadata?: Record<string, string> | null) {
  return {
    type: "response.created",
    response: { id: "resp_1", ...(metadata !== undefined && { metadata }) },
  };
}

describe("reduceVoiceEvent", () => {
  it("clears the phone's audio and refreshes on a cancelled response.done", () => {
    const { state, effects } = reduceVoiceEvent(live, {
      type: "response.done",
      response: { id: "resp_1", status: "cancelled" },
    });
    expect(effects).toEqual([{ kind: "clear_audio" }, { kind: "refresh" }]);
    expect(state).toEqual(live);
  });

  it("only refreshes on a completed response.done", () => {
    const { effects } = reduceVoiceEvent(live, {
      type: "response.done",
      response: { id: "resp_1", status: "completed" },
    });
    expect(effects).toEqual([{ kind: "refresh" }]);
  });

  it("hands off the text and the stored line's id", () => {
    const { effects } = reduceVoiceEvent(
      live,
      created({
        ocr_kind: "handoff",
        ocr_text: "How much protein for my kidneys?",
        ocr_message_id: "42",
        ocr_nonce: "n",
      }),
    );
    expect(effects).toEqual([
      {
        kind: "handoff",
        text: "How much protein for my kidneys?",
        messageId: 42,
      },
    ]);
  });

  it("hands off the text alone when no line was stored", () => {
    const { effects } = reduceVoiceEvent(
      live,
      created({ ocr_kind: "handoff", ocr_text: "a long question" }),
    );
    expect(effects).toEqual([{ kind: "handoff", text: "a long question" }]);
  });

  it.each(["abc", "0", "-3", "1.5", ""])(
    "drops a message id that is not a positive integer (%s)",
    (id) => {
      const { effects } = reduceVoiceEvent(
        live,
        created({ ocr_kind: "handoff", ocr_text: "q", ocr_message_id: id }),
      );
      expect(effects).toEqual([{ kind: "handoff", text: "q" }]);
    },
  );

  it("has nothing to hand off without text", () => {
    const { effects } = reduceVoiceEvent(
      live,
      created({ ocr_kind: "handoff", ocr_message_id: "42" }),
    );
    expect(effects).toEqual([]);
  });

  it.each([undefined, null])(
    "does nothing for a response.created with metadata %s",
    (metadata) => {
      const result = reduceVoiceEvent(live, created(metadata));
      expect(result).toEqual({ state: live, effects: [] });
    },
  );

  it("shows one minute left on a warning", () => {
    const { state, effects } = reduceVoiceEvent(
      live,
      created({ ocr_kind: "warning" }),
    );
    expect(state.minutesLeft).toBe(1);
    expect(effects).toEqual([]);
  });

  it("remembers a cap line so the end reads as the cap", () => {
    const { state } = reduceVoiceEvent(live, created({ ocr_kind: "cap_end" }));
    expect(state.capEnding).toBe(true);
    expect(endCall(state, "channel_closed").endReason).toBe("cap");
  });

  it.each([null, "text", 3, {}, { type: 7 }, { type: "response.done" }])(
    "ignores a malformed frame (%j) without throwing",
    (frame) => {
      const result = reduceVoiceEvent(live, frame);
      expect(result.state).toEqual(live);
    },
  );

  it("ignores frames once the call has ended", () => {
    const ended = endCall(live, "user");
    expect(
      reduceVoiceEvent(ended, {
        type: "response.done",
        response: { status: "cancelled" },
      }),
    ).toEqual({ state: ended, effects: [] });
  });
});

describe("call lifecycle", () => {
  it("starts idle", () => {
    expect(INITIAL_VOICE_CALL_STATE).toEqual({
      status: "idle",
      minutesLeft: 0,
    });
  });

  it("connects, then goes live with the smaller of today's and the call's minutes", () => {
    const connecting = callConnecting(INITIAL_VOICE_CALL_STATE);
    expect(connecting.status).toBe("connecting");
    expect(callLive(connecting, 20).minutesLeft).toBe(10);
    expect(callLive(connecting, 3).minutesLeft).toBe(3);
  });

  it("a fresh call forgets the last call's end", () => {
    const ended = endCall({ ...live, capEnding: true }, "channel_closed");
    expect(callConnecting(ended)).toEqual({
      status: "connecting",
      minutesLeft: 0,
    });
  });

  it("ends when the channel closes", () => {
    const state = endCall(live, "channel_closed");
    expect(state.status).toBe("ended");
    expect(state.endReason).toBe("channel_closed");
  });

  it("keeps the first end reason", () => {
    const first = endCall(live, "background");
    expect(endCall(first, "channel_closed")).toBe(first);
  });

  it("the user's own stop is never read as the cap", () => {
    expect(endCall({ ...live, capEnding: true }, "user").endReason).toBe(
      "user",
    );
  });

  it("counts a live minute down, not below zero", () => {
    expect(tickMinute(live).minutesLeft).toBe(4);
    expect(tickMinute({ ...live, minutesLeft: 0 }).minutesLeft).toBe(0);
    const idle = INITIAL_VOICE_CALL_STATE;
    expect(tickMinute(idle)).toBe(idle);
  });
});

describe("handoffSend", () => {
  it("regenerates the spoken line when its id came", () => {
    expect(handoffSend({ kind: "handoff", text: "q", messageId: 42 })).toEqual({
      content: "q",
      regenerateOf: 42,
    });
  });

  it("is a plain send without an id", () => {
    expect(handoffSend({ kind: "handoff", text: "q" })).toEqual({
      content: "q",
    });
  });
});

describe("handoffFallback", () => {
  it("resends as a plain message when the regenerate is refused (409)", () => {
    expect(
      handoffFallback({ content: "q", regenerateOf: 42 }, ErrorCode.CONFLICT),
    ).toEqual({ content: "q" });
  });

  it("does not resend a plain send, or after another error", () => {
    expect(handoffFallback({ content: "q" }, ErrorCode.CONFLICT)).toBeNull();
    expect(
      handoffFallback(
        { content: "q", regenerateOf: 42 },
        ErrorCode.DAILY_LIMIT_REACHED,
      ),
    ).toBeNull();
    expect(handoffFallback({ content: "q", regenerateOf: 42 })).toBeNull();
  });
});

describe("isAudioFocusLoss", () => {
  it.each(["AUDIOFOCUS_LOSS", "AUDIOFOCUS_LOSS_TRANSIENT"])(
    "ends on %s",
    (eventText) => {
      expect(isAudioFocusLoss({ eventText, eventCode: -1 })).toBe(true);
    },
  );

  it.each([
    { eventText: "AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK" },
    { eventText: "AUDIOFOCUS_GAIN" },
    null,
    "AUDIOFOCUS_LOSS",
    {},
  ])("keeps the call on %j", (data) => {
    expect(isAudioFocusLoss(data)).toBe(false);
  });
});

describe("messagesRefetchInterval", () => {
  it("polls every 2 s while live only", () => {
    expect(VOICE_MESSAGES_POLL_MS).toBe(2000);
    expect(messagesRefetchInterval("live")).toBe(2000);
    for (const status of ["idle", "connecting", "ending", "ended"] as const) {
      expect(messagesRefetchInterval(status)).toBe(false);
    }
  });
});

describe("parseVoiceStatus", () => {
  it("reads an available status", () => {
    expect(parseVoiceStatus({ available: true, minutesLeftToday: 12 })).toEqual(
      { available: true, minutesLeftToday: 12 },
    );
  });

  it.each([
    null,
    "x",
    { available: "yes", minutesLeftToday: 3 },
    { available: true },
    { available: true, minutesLeftToday: -1 },
  ])("treats %j as unavailable", (body) => {
    expect(parseVoiceStatus(body)).toEqual({
      available: false,
      minutesLeftToday: 0,
    });
  });
});

describe("parseVoiceSessionAnswer", () => {
  it("reads the answer SDP and the session id", () => {
    expect(parseVoiceSessionAnswer({ sdp: "v=0", sessionId: "s1" })).toEqual({
      sdp: "v=0",
      sessionId: "s1",
    });
  });

  it.each([null, {}, { sdp: "v=0" }, { sdp: "", sessionId: "s1" }])(
    "refuses %j",
    (body) => {
      expect(parseVoiceSessionAnswer(body)).toBeNull();
    },
  );
});

describe("buildVoiceSessionBody", () => {
  it("sends the offer with the card kinds the chat lists", () => {
    const body = buildVoiceSessionBody(7, "v=0", { writeCards: true });
    const chat = buildCoachStreamBody("", "", { writeCards: true });
    expect(body).toEqual({
      conversationId: 7,
      sdp: "v=0",
      writeCards: true,
      cardKinds: chat.cardKinds,
    });
  });

  it("lists no cards when the build cannot draw them", () => {
    expect(buildVoiceSessionBody(7, "v=0", { writeCards: false })).toEqual({
      conversationId: 7,
      sdp: "v=0",
    });
  });
});

describe("voiceEndPath", () => {
  it("encodes the session id", () => {
    expect(voiceEndPath("abc")).toBe("/api/coach/voice/session/abc/end");
    expect(voiceEndPath("a/b")).toBe("/api/coach/voice/session/a%2Fb/end");
  });
});

describe("voiceButtonVisible", () => {
  const on = {
    status: { available: true, minutesLeftToday: 20 },
    screenReaderEnabled: false,
    nativeReady: true,
    conversationId: 7 as number | null,
  };

  it("shows when available, no screen reader, native modules and a chat", () => {
    expect(voiceButtonVisible(on)).toBe(true);
  });

  it("hides while the status is unknown or says unavailable", () => {
    expect(voiceButtonVisible({ ...on, status: undefined })).toBe(false);
    expect(
      voiceButtonVisible({
        ...on,
        status: { available: false, minutesLeftToday: 0 },
      }),
    ).toBe(false);
  });

  it("hides with a screen reader on (the V2 rule)", () => {
    expect(voiceButtonVisible({ ...on, screenReaderEnabled: true })).toBe(
      false,
    );
  });

  it("hides when this build has no WebRTC module", () => {
    expect(voiceButtonVisible({ ...on, nativeReady: false })).toBe(false);
  });

  it("hides before the chat has a conversation", () => {
    expect(voiceButtonVisible({ ...on, conversationId: null })).toBe(false);
  });
});

describe("endLineFor", () => {
  const ENDED = "Voice call ended.";
  const USED_UP = "Voice call ended: today's voice time is used up.";
  const DROPPED = "Voice call ended: the connection dropped.";

  it("says the call ended for a Stop, leaving the app or losing audio", () => {
    for (const reason of ["user", "background", "audio_focus"] as const) {
      expect(endLineFor(reason, {})).toBe(ENDED);
    }
  });

  const left = (minutesLeftToday: number) => ({
    status: { available: true, minutesLeftToday },
  });

  it("says today's time is used up only when the status says 0 left", () => {
    expect(endLineFor("cap", left(0))).toBe(USED_UP);
    expect(endLineFor("unavailable", left(0))).toBe(USED_UP);
  });

  it("says only that the call ended for the per-call cap", () => {
    expect(endLineFor("cap", left(10))).toBe(ENDED);
    expect(endLineFor("unavailable", left(3))).toBe(ENDED);
  });

  it("says only that the call ended when the status could not be read", () => {
    expect(endLineFor("cap", {})).toBe(ENDED);
    expect(endLineFor("unavailable", {})).toBe(ENDED);
  });

  it("never says used up when voice is off (switch, consent, or a bad read)", () => {
    // The server's refusal and parseVoiceStatus's fallback both read 0 left.
    const off = { status: { available: false, minutesLeftToday: 0 } };
    expect(endLineFor("cap", off)).toBe(ENDED);
    expect(endLineFor("unavailable", off)).toBe(ENDED);
  });

  it("says the connection dropped for a drop", () => {
    expect(endLineFor("channel_closed", {})).toBe(DROPPED);
    expect(endLineFor("connection_failed", {})).toBe(DROPPED);
  });

  it("says the call ended when it could not start", () => {
    expect(endLineFor("start_failed", {})).toBe(ENDED);
  });

  it("shows nothing when the chat was left", () => {
    expect(endLineFor("unmount", {})).toBeNull();
  });

  it("asks for the status only where the line depends on it", () => {
    const all: VoiceEndReason[] = [
      "user",
      "cap",
      "channel_closed",
      "connection_failed",
      "background",
      "audio_focus",
      "unavailable",
      "start_failed",
      "unmount",
    ];
    expect(all.filter(endLineNeedsStatus)).toEqual(["cap", "unavailable"]);
  });
});

describe("handoffErrorPlan", () => {
  const regen = { content: "What about lunch?", regenerateOf: 41 };

  it("leaves a typed turn's error handling alone", () => {
    expect(handoffErrorPlan(null, ErrorCode.CONFLICT)).toEqual({
      resend: null,
      showError: true,
      restoreDraft: true,
    });
  });

  it("resends a refused Regenerate plain, quietly", () => {
    expect(handoffErrorPlan(regen, ErrorCode.CONFLICT)).toEqual({
      resend: { content: "What about lunch?" },
      showError: false,
      restoreDraft: false,
    });
  });

  it("shows any other failure but never puts the question in the box", () => {
    expect(handoffErrorPlan(regen, ErrorCode.DAILY_LIMIT_REACHED)).toEqual({
      resend: null,
      showError: true,
      restoreDraft: false,
    });
    expect(handoffErrorPlan({ content: "Plain" }, ErrorCode.CONFLICT)).toEqual({
      resend: null,
      showError: true,
      restoreDraft: false,
    });
  });
});

describe("clearVoiceNoticeSeen", () => {
  it("removes the flag", async () => {
    asyncStorage.removeItem.mockResolvedValueOnce(undefined);
    await expect(clearVoiceNoticeSeen()).resolves.toBe(true);
    expect(asyncStorage.removeItem).toHaveBeenCalledWith(
      "coachVoiceNoticeSeen",
    );
  });

  it("never throws; a failed removal reads false", async () => {
    asyncStorage.removeItem.mockRejectedValueOnce(new Error("disk"));
    await expect(clearVoiceNoticeSeen()).resolves.toBe(false);
  });
});

describe("the first-call notice", () => {
  it("uses the agreed key and copy", () => {
    expect(VOICE_NOTICE_SEEN_KEY).toBe("coachVoiceNoticeSeen");
    expect(VOICE_NOTICE).toEqual({
      title: "Voice calls use OpenAI",
      message:
        "Your voice goes to OpenAI as audio so Coach can hear and answer you, with what Coach knows about you. We keep the words in this chat, never the audio.",
      confirmLabel: "Start call",
      cancelLabel: "Not now",
    });
  });
});
