/**
 * Coach realtime voice (roadmap V3): the user's side of a turn. The words are
 * checked before the model may answer (plan Ruling 4: only the safety
 * classifier applies in voice). A safety topic is handed to the written Coach
 * by the phone (Ruling 5); an empty or failed transcript never reaches the
 * model (Review Focus 1).
 */
import { logger } from "../../lib/logger";
import { classifyIntent } from "../coach-intent-classifier";
import { VOICE_LINES } from "./config";
import { noteTurnChecked } from "./user-turn-state";
import { noteUserSpoke } from "./voice-card-state";
import { recordUserLine } from "./voice-record";
import type { VoiceSession } from "./voice-session";

/** Longest transcript handed to the phone, in characters. */
export const HANDOFF_MAX_CHARS = 500;

export type UserTurnDecision =
  | { kind: "reply" }
  | { kind: "handoff"; text: string }
  | { kind: "not_caught" };

export function decideUserTurn(text: string): UserTurnDecision {
  if (text.trim() === "") return { kind: "not_caught" };
  if (classifyIntent(text).intent === "safety_refusal") {
    // Trimmed as the chat's send trims it (the phone posts this text).
    return { kind: "handoff", text: text.trim().slice(0, HANDOFF_MAX_CHARS) };
  }
  return { kind: "reply" };
}

function speakNotCaught(session: VoiceSession): void {
  session.speakLine(VOICE_LINES.notCaught, { ocr_kind: "not_caught" });
}

export async function handleUserTranscript(
  session: VoiceSession,
  text: string,
  itemId?: string,
): Promise<void> {
  const decision = decideUserTurn(text);
  if (decision.kind !== "reply") noteTurnChecked(session, itemId, "withheld");
  switch (decision.kind) {
    case "reply":
      // A heard and answered turn: confirm_card may now save a card read
      // back before it (voice-card-state.ts). Before noteTurnChecked, which
      // forgets the turn's place.
      noteUserSpoke(session, itemId);
      try {
        await recordUserLine(session, text);
      } catch (error) {
        // The call must not stall on a DB hiccup: log the kind, still reply.
        logger.warn(
          {
            sessionId: session.sessionId,
            kind: error instanceof Error ? error.name : "unknown",
          },
          "coach voice user line not stored",
        );
      }
      // Only now: a tool that finishes while the line is stored must not ask
      // for a second reply. A newer turn speaks for this one too: the model
      // hears it already, and it may be unchecked or handed off.
      if (noteTurnChecked(session, itemId, "answered")) session.requestReply();
      return;
    case "handoff":
      session.speakLine(VOICE_LINES.handoff, {
        ocr_kind: "handoff",
        ocr_text: decision.text,
      });
      return;
    case "not_caught":
      speakNotCaught(session);
      return;
  }
}

/** A failed transcription is "didn't catch that", never a reply. */
export function handleTranscriptFailed(
  session: VoiceSession,
  itemId?: string,
): void {
  noteTurnChecked(session, itemId, "withheld");
  speakNotCaught(session);
}
