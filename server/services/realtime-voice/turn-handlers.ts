/**
 * Coach realtime voice (roadmap V3): the default TurnHandlers for a call.
 * Tasks 6 (tools) and 7 (assistant transcript, response.done) add their
 * handlers to the object returned here.
 */
import { handleTranscriptFailed, handleUserTranscript } from "./user-turn";
import type { TurnHandlers } from "./voice-session";

export function buildTurnHandlers(): TurnHandlers {
  return {
    onUserTranscript: (session, event) =>
      handleUserTranscript(session, event.transcript ?? ""),
    onTranscriptFailed: (session) => handleTranscriptFailed(session),
  };
}
