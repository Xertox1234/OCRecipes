/**
 * Coach realtime voice (roadmap V3): the call's write-card state, kept beside
 * the session (a WeakMap, so it goes with the session) and free of storage or
 * tool imports, so user-turn.ts can mark a user turn without loading them.
 *
 * `confirm_card` may save only the card read back to the user and answered:
 * a card made in an EARLIER response than the one calling `confirm_card`,
 * read back by the first unscripted response that was asked for after the
 * card was made, has spoken words and was generated in full, and answered by
 * a user turn that began after that. A response asked for before the card
 * existed never had it to read, even if it ends later. A user turn begun
 * before the read-back was generated is not an answer to "Save it?", however
 * late its transcript comes.
 *
 * KNOWN LIMIT: "read back" means generated, not heard. Audio is generated
 * faster than it plays, so the phone may still be speaking at response.done,
 * and a user who talks over the end of the read-back counts as having
 * answered.
 *
 * `output_audio_buffer.stopped` / `.cleared` would tell when the audio ended,
 * by response id, but OpenAI's docs (read 2026-12-22) call them "WebRTC/SIP
 * only" and do not say whether the server's sideband socket gets them, and no
 * sideband frame of either is recorded in this repo. One live call that plays
 * a reply to its end would settle it:
 * todos/P2-2026-12-22-coach-voice-turn-order-and-heard-read-back.md.
 */
import type { CoachBlock } from "@shared/schemas/coach-blocks";
import { turnOrder, turnsBegun } from "./user-turn-state";

export interface VoiceCardState {
  /** The card on screen, not yet saved or dismissed (as far as we know). */
  liveCardId: string | null;
  /** The response that made `liveCardId`. */
  cardResponseId: string | null;
  /** Unscripted replies started → the card live when each was asked for. */
  replyCards: Map<string, string>;
  /** The read-back (see the header) has reached response.done. */
  readBackDone: boolean;
  /** User turns begun when it did: only a later one answers it. */
  turnsAtReadBack: number;
  /** A user turn begun after the read-back finished was heard. */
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
      replyCards: new Map(),
      readBackDone: false,
      turnsAtReadBack: 0,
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
 * An unscripted reply started. `cardId` is the card that was live when the
 * server asked for it, not now: only that one can be in what it says.
 */
export function noteReplyStarted(
  session: object,
  responseId: string,
  cardId: string | null,
): void {
  if (cardId) getVoiceCardState(session).replyCards.set(responseId, cardId);
}

/**
 * An unscripted reply with spoken words, let through by the backstop, was
 * generated in full (the caller checks). It is the live card's read-back when
 * it was asked for after that card was made; a reply whose start was not
 * noted is not (fails closed).
 */
export function noteReplyDone(session: object, responseId: string): void {
  const state = getVoiceCardState(session);
  if (
    state.liveCardId &&
    !state.readBackDone &&
    state.replyCards.get(responseId) === state.liveCardId
  ) {
    state.readBackDone = true;
    state.turnsAtReadBack = turnsBegun(session);
  }
}

/**
 * A user turn passed the check (the reply branch of user-turn.ts, before
 * noteTurnChecked). Only one begun after the finished read-back answers it; a
 * turn we cannot place does not (fails closed).
 */
export function noteUserSpoke(
  session: object,
  itemId: string | undefined,
): void {
  const state = getVoiceCardState(session);
  const order = turnOrder(session, itemId);
  if (
    state.readBackDone &&
    order !== undefined &&
    order > state.turnsAtReadBack
  ) {
    state.userSpokeSinceCard = true;
  }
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
