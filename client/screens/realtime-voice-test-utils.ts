/**
 * Pure logic for the dev-only realtime voice test screen (Coach roadmap V3,
 * step 1): turns OpenAI Realtime data-channel events into a short log and an
 * interruption count, so a phone test can tell whether barge-in works and
 * whether the model heard itself (an echo shows up as a "You" line nobody
 * spoke).
 */

export const MAX_LOG_LINES = 50;

export interface RealtimeTestLogLine {
  id: number;
  who: "you" | "voice" | "note";
  text: string;
}

export interface RealtimeTestState {
  voiceSpeaking: boolean;
  interruptions: number;
  log: RealtimeTestLogLine[];
  nextId: number;
}

export const INITIAL_REALTIME_TEST_STATE: RealtimeTestState = {
  voiceSpeaking: false,
  interruptions: 0,
  log: [],
  nextId: 1,
};

function addLine(
  state: RealtimeTestState,
  who: RealtimeTestLogLine["who"],
  text: string,
): RealtimeTestState {
  const log = [...state.log, { id: state.nextId, who, text }];
  return {
    ...state,
    log: log.length > MAX_LOG_LINES ? log.slice(-MAX_LOG_LINES) : log,
    nextId: state.nextId + 1,
  };
}

function transcriptOf(event: Record<string, unknown>): string | null {
  const transcript = event.transcript;
  if (typeof transcript !== "string") return null;
  const trimmed = transcript.trim();
  return trimmed ? trimmed : null;
}

export function reduceRealtimeEvent(
  state: RealtimeTestState,
  raw: unknown,
): RealtimeTestState {
  if (typeof raw !== "object" || raw === null) return state;
  const event = raw as Record<string, unknown>;

  switch (event.type) {
    case "output_audio_buffer.started":
      return { ...state, voiceSpeaking: true };
    case "output_audio_buffer.stopped":
      return { ...state, voiceSpeaking: false };
    case "output_audio_buffer.cleared":
      return addLine(
        { ...state, voiceSpeaking: false },
        "note",
        "Voice stopped",
      );
    case "input_audio_buffer.speech_started":
      if (!state.voiceSpeaking) return state;
      return addLine(
        { ...state, interruptions: state.interruptions + 1 },
        "note",
        "You interrupted",
      );
    case "conversation.item.input_audio_transcription.completed": {
      const text = transcriptOf(event);
      return text ? addLine(state, "you", text) : state;
    }
    case "response.output_audio_transcript.done": {
      const text = transcriptOf(event);
      return text ? addLine(state, "voice", text) : state;
    }
    case "error": {
      const error = event.error as Record<string, unknown> | undefined;
      const message =
        typeof error?.message === "string" ? error.message : "unknown";
      return addLine(state, "note", `Error: ${message}`);
    }
    default:
      return state;
  }
}

/** A long reply on demand, so the tester has something to talk over. */
export function buildStoryRequestEvents(): Record<string, unknown>[] {
  return [
    {
      type: "conversation.item.create",
      item: {
        type: "message",
        role: "user",
        content: [
          {
            type: "input_text",
            text: "Please tell me a long, gentle story about a vegetable garden.",
          },
        ],
      },
    },
    { type: "response.create" },
  ];
}

export type RealtimeTestStatus = "idle" | "connecting" | "live" | "error";

/** The status line the test screen shows (and speaks) for each status. */
export function getConnectionStatusLine(status: RealtimeTestStatus): string {
  switch (status) {
    case "idle":
      return "Not started.";
    case "connecting":
      return "Connecting…";
    case "live":
      return "Live.";
    case "error":
      return "Not connected.";
  }
}

/**
 * What a screen reader hears when the connection changes: the status, then
 * the problem if there is one, as one announcement (a second one made at the
 * same moment would cut the first off on VoiceOver).
 */
export function getConnectionAnnouncement(
  status: RealtimeTestStatus,
  problem: string | null,
): string {
  const line = getConnectionStatusLine(status);
  return problem ? `${line} ${problem}` : line;
}
