/**
 * Coach realtime voice (roadmap V3): which user turns are still to be
 * checked, kept beside the session (a WeakMap, so it goes with it). The model
 * hears the audio itself, so a committed turn is in front of it before its
 * transcript has been through the safety classifier: any reply sent then
 * could answer words nobody checked. So only the newest committed turn is
 * answered (owner ruling, 2026-12-22): its reply covers the older turns and
 * has a tool's output too, so an older turn's reply, or a follow-up held
 * back, is dropped, not queued. The newest turn's check ends in a reply, the
 * hand-off line or the not-caught line, so the call is not left silent.
 *
 * KNOWN LIMITS (both in
 * todos/P2-2026-12-22-coach-voice-turn-order-and-heard-read-back.md):
 * - This assumes OpenAI sends every turn a transcript or a failure. If the
 *   newest turn gets neither, nothing is said until the user speaks again.
 * - Checks can finish out of order: the newest turn's reply is asked for even
 *   while an OLDER turn is unchecked, and could answer it.
 */

interface UserTurnState {
  /** The user is speaking: no turn is committed yet. */
  speaking: boolean;
  /**
   * Committed turns without an outcome: item id to commit order. One whose
   * outcome never came stays here (fails closed): follow-ups stop, the user's
   * next turn is still answered.
   */
  unchecked: Map<string, number>;
  /** Turns committed so far. */
  commits: number;
  /** Commit order of the newest checked turn: checks can finish out of order. */
  newestChecked: number;
  /** That turn is not the model's to answer (hand-off, not caught). */
  lastWithheld: boolean;
}

const states = new WeakMap<object, UserTurnState>();

function stateOf(session: object): UserTurnState {
  let state = states.get(session);
  if (!state) {
    state = {
      speaking: false,
      unchecked: new Map(),
      commits: 0,
      newestChecked: 0,
      lastWithheld: false,
    };
    states.set(session, state);
  }
  return state;
}

/** Speech was heard: it cuts off the Coach before its turn is committed. */
export function noteSpeechStarted(session: object): void {
  stateOf(session).speaking = true;
}

/** The heard audio was thrown away: no turn follows. */
export function noteSpeechCleared(session: object): void {
  stateOf(session).speaking = false;
}

/** The audio became a user turn, which the model can now hear. */
export function noteTurnCommitted(session: object, itemId: unknown): void {
  const state = stateOf(session);
  state.speaking = false;
  state.commits += 1;
  if (typeof itemId === "string") state.unchecked.set(itemId, state.commits);
}

/**
 * The turn was checked: `answered` when the model may answer it. Returns
 * whether it is the newest committed turn, the only one that may ask for a
 * reply: the model hears a newer one too, whatever its check says. A turn we
 * cannot place is the newest only when no other waits for its check.
 */
export function noteTurnChecked(
  session: object,
  itemId: string | undefined,
  outcome: "answered" | "withheld",
): boolean {
  const state = stateOf(session);
  const placed = itemId === undefined ? undefined : state.unchecked.get(itemId);
  // For the follow-ups, a turn we cannot place counts as the newest.
  const order = placed ?? state.commits;
  if (itemId !== undefined) state.unchecked.delete(itemId);
  if (order >= state.newestChecked) {
    state.newestChecked = order;
    state.lastWithheld = outcome === "withheld";
  }
  return placed === undefined
    ? state.unchecked.size === 0
    : placed === state.commits;
}

/** The commit order of a turn still to be checked; undefined if unknown. */
export function turnOrder(
  session: object,
  itemId: string | undefined,
): number | undefined {
  return itemId === undefined
    ? undefined
    : stateOf(session).unchecked.get(itemId);
}

/** Turns begun so far: the committed ones, and the one being spoken. */
export function turnsBegun(session: object): number {
  const state = stateOf(session);
  return state.commits + (state.speaking ? 1 : 0);
}

/** Whether a tool's follow-up reply may be asked for now. */
export function mayFollowUp(session: object): boolean {
  const state = stateOf(session);
  return !state.speaking && state.unchecked.size === 0 && !state.lastWithheld;
}
