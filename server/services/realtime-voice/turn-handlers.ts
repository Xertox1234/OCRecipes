/**
 * Coach realtime voice (roadmap V3): the default TurnHandlers for a call.
 * Task 7 (assistant transcript, response.done) adds its handlers to the
 * object returned here.
 */
import { handleTranscriptFailed, handleUserTranscript } from "./user-turn";
import { runVoiceTool } from "./voice-tools";
import type { TurnHandlers } from "./voice-session";

export function buildTurnHandlers(): TurnHandlers {
  return {
    onUserTranscript: (session, event) =>
      handleUserTranscript(session, event.transcript ?? ""),
    onTranscriptFailed: (session) => handleTranscriptFailed(session),
    onToolCall: async (session, event) => {
      await runVoiceTool(session, {
        callId: event.call_id,
        name: event.name,
        arguments: event.arguments,
        responseId: event.response_id,
      });
    },
  };
}
