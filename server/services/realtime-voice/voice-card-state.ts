/**
 * Coach realtime voice (roadmap V3): the call's write-card state, kept beside
 * the session (a WeakMap, so it goes with the session) and free of storage or
 * tool imports, so user-turn.ts can mark a user turn without loading them.
 *
 * `confirm_card` may save only the card read back to the user and answered:
 * a card made in an EARLIER response than the one calling `confirm_card`, with
 * a user turn completed after it was made. The reply that reads the card back
 * is its own response, so the user-turn flag is what proves a "yes" came.
 */
import type { CoachBlock } from "@shared/schemas/coach-blocks";

export interface VoiceCardState {
  /** The card on screen, not yet saved or dismissed (as far as we know). */
  liveCardId: string | null;
  /** The response that made `liveCardId`. */
  cardResponseId: string | null;
  /** A user turn completed after the card was made. */
  userSpokeSinceCard: boolean;
  /** Card blocks made since the written record last took them (Task 7). */
  pendingBlocks: CoachBlock[];
}

const states = new WeakMap<object, VoiceCardState>();

export function getVoiceCardState(session: object): VoiceCardState {
  let state = states.get(session);
  if (!state) {
    state = {
      liveCardId: null,
      cardResponseId: null,
      userSpokeSinceCard: false,
      pendingBlocks: [],
    };
    states.set(session, state);
  }
  return state;
}

/** A card went on screen during `responseId`. */
export function noteCardMade(
  session: object,
  a: { cardId: string; responseId: string; block?: CoachBlock },
): void {
  const state = getVoiceCardState(session);
  state.liveCardId = a.cardId;
  state.cardResponseId = a.responseId;
  state.userSpokeSinceCard = false;
  if (a.block) state.pendingBlocks.push(a.block);
}

/** A user turn was heard and answered (the reply branch of user-turn.ts). */
export function noteUserSpoke(session: object): void {
  getVoiceCardState(session).userSpokeSinceCard = true;
}

/** The card is saved, dismissed or replaced: nothing is live any more. */
export function clearLiveCard(session: object): void {
  const state = getVoiceCardState(session);
  state.liveCardId = null;
  state.cardResponseId = null;
  state.userSpokeSinceCard = false;
}

/**
 * The card `confirm_card` may save from within `responseId`: the live card,
 * made in an earlier response, answered by a user turn since. Null otherwise.
 */
export function readBackCardId(
  session: object,
  responseId: string,
): string | null {
  const state = getVoiceCardState(session);
  if (!state.liveCardId || state.cardResponseId === responseId) return null;
  return state.userSpokeSinceCard ? state.liveCardId : null;
}

/** The card blocks made since the last take; the record stores them once. */
export function takeCardBlocks(session: object): CoachBlock[] {
  const state = getVoiceCardState(session);
  return state.pendingBlocks.splice(0);
}
