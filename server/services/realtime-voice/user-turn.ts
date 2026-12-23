/**
 * Coach realtime voice (roadmap V3): the user's side of a turn. The words are
 * checked before the model may answer (plan Ruling 4: only the safety
 * classifier applies in voice). A safety topic is handed to the written Coach
 * by the phone (Ruling 5); an empty or failed transcript never reaches the
 * model (Review Focus 1). A turn with no transcript in time is not caught,
 * and its late words are still checked (owner ruling, 2026-12-22). A turn
 * handed off or not caught is deleted from the model's conversation, so a
 * later reply cannot answer its audio (owner ruling, 2026-12-23).
 */
import { logger } from "../../lib/logger";
import { classifyIntent } from "../coach-intent-classifier";
import { VOICE_LINES } from "./config";
import {
  noteTranscriptArrived,
  noteTurnChecked,
  noteTurnTimedOut,
  takeTimedOut,
} from "./user-turn-state";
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

function speakHandoff(session: VoiceSession, text: string): void {
  session.speakLine(VOICE_LINES.handoff, {
    ocr_kind: "handoff",
    ocr_text: text,
  });
}

export async function handleUserTranscript(
  session: VoiceSession,
  text: string,
  itemId?: string,
): Promise<void> {
  const decision = decideUserTurn(text);
  // Already counted as not caught (and deleted from the model's
  // conversation): still checked, never answered. A safety topic is still
  // handed to the written Coach; anything else is dropped, as the user was
  // asked to say it again.
  if (takeTimedOut(session, itemId)) {
    if (decision.kind === "handoff") speakHandoff(session, decision.text);
    return;
  }
  noteTranscriptArrived(session, itemId);
  if (decision.kind !== "reply") {
    noteTurnChecked(session, itemId, "withheld");
    session.forgetUserTurn(itemId);
  }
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
      // hears it already, and it may be unchecked or handed off. An older
      // turn still to be checked holds this reply back (user-turn-state.ts),
      // and its own check asks for it.
      if (noteTurnChecked(session, itemId, "answered")) session.requestReply();
      return;
    case "handoff":
      speakHandoff(session, decision.text);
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
  // Already counted as not caught, and said so.
  if (takeTimedOut(session, itemId)) return;
  noteTurnChecked(session, itemId, "withheld");
  session.forgetUserTurn(itemId);
  speakNotCaught(session);
}

/**
 * No transcript and no failure in TRANSCRIPT_WAIT_MS: the turn is not caught,
 * so the call is never left silent and a held reply is never stuck behind
 * it. Nothing happens if its transcript has come meanwhile.
 */
export function handleTranscriptTimeout(
  session: VoiceSession,
  itemId: string,
): void {
  if (!noteTurnTimedOut(session, itemId)) return;
  session.forgetUserTurn(itemId);
  speakNotCaught(session);
}
