/**
 * Coach realtime voice (roadmap V3): the default TurnHandlers for a call.
 */
import type { ResponseDoneEvent } from "openai/resources/realtime/realtime";
import {
  backstopAtDone,
  noteReplyStarted,
  recordAtDone,
  screenDelta,
} from "./backstop";
import {
  handleTranscriptFailed,
  handleTranscriptTimeout,
  handleUserTranscript,
} from "./user-turn";
import {
  replyAfterTools,
  runVoiceTool,
  withdrawUnshownCards,
} from "./voice-tools";
import type { TurnHandlers, VoiceSession } from "./voice-session";

type ResponseDoneStep = (
  session: VoiceSession,
  event: ResponseDoneEvent,
) => void | Promise<void>;

/** The work done at each response.done, in order. */
const RESPONSE_DONE_STEPS: ResponseDoneStep[] = [
  // The backstop first: a stopped reply drops its tool reply before the next
  // step would send it, and speaks the hand-off instead.
  backstopAtDone,
  // One reply per response that called tools, once its outputs are sent.
  (session, event) => {
    const id = event.response?.id;
    if (id) replyAfterTools(session, id);
  },
  // The written record last: storage is slow and logs its own errors.
  recordAtDone,
];

export function buildTurnHandlers(): TurnHandlers {
  return {
    onUserTranscript: (session, event) =>
      handleUserTranscript(session, event.transcript ?? "", event.item_id),
    onTranscriptFailed: (session, event) =>
      handleTranscriptFailed(session, event.item_id),
    onTranscriptTimeout: (session, event) =>
      handleTranscriptTimeout(session, event.item_id),
    onToolCall: async (session, event) => {
      await runVoiceTool(session, {
        callId: event.call_id,
        name: event.name,
        arguments: event.arguments,
        responseId: event.response_id,
      });
    },
    onResponseCreated: noteReplyStarted,
    onAssistantTranscriptDelta: screenDelta,
    onResponseDone: async (session, event) => {
      for (const step of RESPONSE_DONE_STEPS) await step(session, event);
    },
    onEnd: (session) => withdrawUnshownCards(session),
  };
}
