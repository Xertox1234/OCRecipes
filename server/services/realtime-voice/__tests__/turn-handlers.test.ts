import { describe, it, expect, vi, beforeEach } from "vitest";
import type {
  ConversationItemInputAudioTranscriptionCompletedEvent as Completed,
  ConversationItemInputAudioTranscriptionFailedEvent as Failed,
} from "openai/resources/realtime/realtime";

import { buildTurnHandlers } from "../turn-handlers";
import { VoiceSession, type SidebandSocket } from "../voice-session";

const mockRecord = vi.hoisted(() => ({
  recordUserLine: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("../voice-record", () => mockRecord);

const mockTools = vi.hoisted(() => ({
  runVoiceTool: vi.fn().mockResolvedValue({}),
  replyAfterTools: vi.fn(),
}));
vi.mock("../voice-tools", () => mockTools);

type Sent = {
  type: string;
  response?: { conversation?: string; metadata?: Record<string, string> };
};

function realSession() {
  const sent: Sent[] = [];
  const socket: SidebandSocket = {
    send: (d) => void sent.push(JSON.parse(d) as Sent),
    close: () => undefined,
    on: () => undefined,
  };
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
  return { session, sent };
}

describe("buildTurnHandlers", () => {
  beforeEach(() => vi.clearAllMocks());

  it("a spoken turn records the line and asks for one server reply", async () => {
    const { session, sent } = realSession();
    await buildTurnHandlers().onUserTranscript?.(session, {
      transcript: "Any snack ideas?",
    } as Completed);
    const creates = sent.filter((e) => e.type === "response.create");
    expect(creates).toHaveLength(1);
    expect(creates[0].response?.metadata?.ocr_origin).toBe("server");
  });

  it("a tool call runs the voice tool with the call and its response id", async () => {
    const { session } = realSession();
    await buildTurnHandlers().onToolCall?.(session, {
      type: "response.function_call_arguments.done",
      call_id: "call_1",
      name: "get_family",
      arguments: "{}",
      response_id: "resp_1",
      event_id: "e1",
      item_id: "i1",
      output_index: 0,
    });
    expect(mockTools.runVoiceTool).toHaveBeenCalledWith(session, {
      callId: "call_1",
      name: "get_family",
      arguments: "{}",
      responseId: "resp_1",
    });
  });

  it("response.done asks for the one reply to that response's tool calls", async () => {
    const { session } = realSession();
    await buildTurnHandlers().onResponseDone?.(session, {
      type: "response.done",
      event_id: "e2",
      response: { id: "resp_1", status: "completed" },
    });
    expect(mockTools.replyAfterTools).toHaveBeenCalledWith(session, "resp_1");
  });

  it("response.done without a response id does nothing", async () => {
    const { session } = realSession();
    await buildTurnHandlers().onResponseDone?.(session, {
      type: "response.done",
      event_id: "e3",
      response: {},
    });
    expect(mockTools.replyAfterTools).not.toHaveBeenCalled();
  });

  it("a failed transcription sends only the not-caught line (Review Focus 1)", async () => {
    const { session, sent } = realSession();
    await buildTurnHandlers().onTranscriptFailed?.(session, {} as Failed);
    const creates = sent.filter((e) => e.type === "response.create");
    expect(creates).toHaveLength(1);
    expect(creates[0].response?.metadata?.ocr_kind).toBe("not_caught");
    expect(creates[0].response?.conversation).toBe("none");
  });

  it("an empty transcript sends only the not-caught line", async () => {
    const { session, sent } = realSession();
    await buildTurnHandlers().onUserTranscript?.(session, {
      transcript: "  ",
    } as Completed);
    const creates = sent.filter((e) => e.type === "response.create");
    expect(creates).toHaveLength(1);
    expect(creates[0].response?.metadata?.ocr_kind).toBe("not_caught");
    expect(creates[0].response?.conversation).toBe("none");
    expect(mockRecord.recordUserLine).not.toHaveBeenCalled();
  });
});
