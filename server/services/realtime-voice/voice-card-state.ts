/**
 * Coach realtime voice (roadmap V3): the call's write-card state, kept beside
 * the session (a WeakMap, so it goes with the session) and free of storage or
 * tool imports, so user-turn.ts can mark a user turn without loading them.
 *
 * `confirm_card` may save only the card read back to the user and answered:
 * a card made in an EARLIER response than the one calling `confirm_card`,
 * read back by the first later unscripted response with spoken words that was
 * generated in full, and answered by a user turn completed after that. Its
 * audio may still be playing on the phone then: nothing here sees that. A
 * user turn heard while the tool ran, or while the card was being read back,
 * is not an answer to "Save it?".
 */
import type { CoachBlock } from "@shared/schemas/coach-blocks";

export interface VoiceCardState {
  /** The card on screen, not yet saved or dismissed (as far as we know). */
  liveCardId: string | null;
  /** The response that made `liveCardId`. */
  cardResponseId: string | null;
  /** The read-back (a later unscripted response) has reached response.done. */
  readBackDone: boolean;
  /** A user turn completed after the read-back finished. */
  userSpokeSinceCard: boolean;
  /** A write proposal is in flight: the one card slot is taken. */
  cardPending: boolean;
  /** Card blocks made since the written record last took them, by response. */
  pendingBlocks: { block: CoachBlock; responseId: string }[];
}

const states = new WeakMap<object, VoiceCardState>();

export function getVoiceCardState(session: object): VoiceCardState {
  let state = states.get(session);
  if (!state) {
    state = {
      liveCardId: null,
      cardResponseId: null,
      readBackDone: false,
      userSpokeSinceCard: false,
      cardPending: false,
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
  state.readBackDone = false;
  state.userSpokeSinceCard = false;
  if (a.block) {
    state.pendingBlocks.push({ block: a.block, responseId: a.responseId });
  }
}

/**
 * An unscripted reply with spoken words, let through by the backstop, was
 * generated in full (the caller checks). The first one after the card's own
 * response is its read-back.
 */
export function noteReplyDone(session: object, responseId: string): void {
  const state = getVoiceCardState(session);
  if (state.liveCardId && state.cardResponseId !== responseId) {
    state.readBackDone = true;
  }
}

/** A user turn was heard and answered (the reply branch of user-turn.ts). */
export function noteUserSpoke(session: object): void {
  const state = getVoiceCardState(session);
  // Only an answer to the finished read-back counts.
  if (state.readBackDone) state.userSpokeSinceCard = true;
}

/** The card is saved, dismissed or replaced: nothing is live any more. */
export function clearLiveCard(session: object): void {
  const state = getVoiceCardState(session);
  state.liveCardId = null;
  state.cardResponseId = null;
  state.readBackDone = false;
  state.userSpokeSinceCard = false;
}

/**
 * The card `confirm_card` may save from within `responseId`: the live card,
 * made in an earlier response, read back, and answered by a user turn since.
 * Null otherwise.
 */
export function readBackCardId(
  session: object,
  responseId: string,
): string | null {
  const state = getVoiceCardState(session);
  if (!state.liveCardId || state.cardResponseId === responseId) return null;
  return state.readBackDone && state.userSpokeSinceCard
    ? state.liveCardId
    : null;
}

/** The card blocks made since the last take; the record stores them once. */
export function takeCardBlocks(session: object): CoachBlock[] {
  const state = getVoiceCardState(session);
  return state.pendingBlocks.splice(0).map((p) => p.block);
}

/**
 * Puts card blocks back for the next record: the message that carried them
 * was not stored, so no reply shows them yet.
 */
export function returnCardBlocks(
  session: object,
  blocks: CoachBlock[],
  responseId: string,
): void {
  getVoiceCardState(session).pendingBlocks.unshift(
    ...blocks.map((block) => ({ block, responseId })),
  );
}

/**
 * Takes the blocks `responseId` made out of the record (the backstop stopped
 * it) and clears the live card if it was one of them.
 */
export function takeCardsOf(session: object, responseId: string): CoachBlock[] {
  const state = getVoiceCardState(session);
  const mine = state.pendingBlocks.filter((p) => p.responseId === responseId);
  state.pendingBlocks = state.pendingBlocks.filter(
    (p) => p.responseId !== responseId,
  );
  if (state.cardResponseId === responseId) clearLiveCard(session);
  return mine.map((p) => p.block);
}
