import { describe, it, expect } from "vitest";

import {
  INITIAL_REALTIME_TEST_STATE,
  MAX_LOG_LINES,
  buildStoryRequestEvents,
  getConnectionAnnouncement,
  getConnectionStatusLine,
  reduceRealtimeEvent,
  type RealtimeTestState,
} from "../realtime-voice-test-utils";

function run(events: unknown[]): RealtimeTestState {
  return events.reduce<RealtimeTestState>(
    (state, event) => reduceRealtimeEvent(state, event),
    INITIAL_REALTIME_TEST_STATE,
  );
}

describe("reduceRealtimeEvent", () => {
  it("tracks when the voice is speaking", () => {
    const speaking = run([{ type: "output_audio_buffer.started" }]);
    expect(speaking.voiceSpeaking).toBe(true);
    const done = reduceRealtimeEvent(speaking, {
      type: "output_audio_buffer.stopped",
    });
    expect(done.voiceSpeaking).toBe(false);
  });

  it("counts an interruption when the user speaks over the voice", () => {
    const state = run([
      { type: "output_audio_buffer.started" },
      { type: "input_audio_buffer.speech_started" },
    ]);
    expect(state.interruptions).toBe(1);
    expect(state.log.at(-1)).toMatchObject({
      who: "note",
      text: "You interrupted",
    });
  });

  it("does not count speech while the voice is quiet", () => {
    const state = run([{ type: "input_audio_buffer.speech_started" }]);
    expect(state.interruptions).toBe(0);
    expect(state.log).toEqual([]);
  });

  it("logs what the user said and what the voice said", () => {
    const state = run([
      {
        type: "conversation.item.input_audio_transcription.completed",
        transcript: " Hello there ",
      },
      {
        type: "response.output_audio_transcript.done",
        transcript: "Hi! How can I help?",
      },
    ]);
    expect(state.log.map(({ who, text }) => ({ who, text }))).toEqual([
      { who: "you", text: "Hello there" },
      { who: "voice", text: "Hi! How can I help?" },
    ]);
  });

  it("skips an empty transcript", () => {
    const state = run([
      {
        type: "conversation.item.input_audio_transcription.completed",
        transcript: "   ",
      },
    ]);
    expect(state.log).toEqual([]);
  });

  it("notes when the voice's audio was cut off", () => {
    const state = run([
      { type: "output_audio_buffer.started" },
      { type: "output_audio_buffer.cleared" },
    ]);
    expect(state.voiceSpeaking).toBe(false);
    expect(state.log.at(-1)).toMatchObject({
      who: "note",
      text: "Voice stopped",
    });
  });

  it("logs a provider error's message", () => {
    const state = run([
      { type: "error", error: { message: "Session expired" } },
    ]);
    expect(state.log.at(-1)).toMatchObject({
      who: "note",
      text: "Error: Session expired",
    });
  });

  it("ignores unknown and malformed events", () => {
    const state = run([
      null,
      "text",
      42,
      { type: "session.created" },
      { type: "response.output_audio_transcript.done", transcript: 5 },
    ]);
    expect(state).toEqual(INITIAL_REALTIME_TEST_STATE);
  });

  it("gives every line its own id and keeps the newest lines", () => {
    const events = Array.from({ length: MAX_LOG_LINES + 5 }, (_, i) => ({
      type: "response.output_audio_transcript.done",
      transcript: `line ${i}`,
    }));
    const state = run(events);
    expect(state.log).toHaveLength(MAX_LOG_LINES);
    expect(state.log.at(-1)?.text).toBe(`line ${MAX_LOG_LINES + 4}`);
    expect(new Set(state.log.map((line) => line.id)).size).toBe(MAX_LOG_LINES);
  });
});

describe("buildStoryRequestEvents", () => {
  it("adds a user message and asks for a reply", () => {
    const [item, response] = buildStoryRequestEvents();
    expect(item).toMatchObject({
      type: "conversation.item.create",
      item: { type: "message", role: "user" },
    });
    expect(response).toEqual({ type: "response.create" });
  });
});

describe("getConnectionStatusLine", () => {
  it("names each connection status", () => {
    expect(getConnectionStatusLine("idle")).toBe("Not started.");
    expect(getConnectionStatusLine("connecting")).toBe("Connecting…");
    expect(getConnectionStatusLine("live")).toBe("Live.");
    expect(getConnectionStatusLine("error")).toBe("Not connected.");
  });
});

describe("getConnectionAnnouncement", () => {
  it("is the status line alone when there is no problem", () => {
    expect(getConnectionAnnouncement("live", null)).toBe("Live.");
  });

  it("follows the status with the problem, so one announcement says both", () => {
    expect(
      getConnectionAnnouncement("error", "Could not open the microphone."),
    ).toBe("Not connected. Could not open the microphone.");
  });
});
