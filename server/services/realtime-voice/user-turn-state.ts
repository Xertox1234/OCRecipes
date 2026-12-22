/**
 * Coach realtime voice (roadmap V3): which user turns are still to be
 * checked, kept beside the session (a WeakMap, so it goes with it). The model
 * hears the audio itself, so a committed turn is in front of it before its
 * transcript has been through the safety classifier: a tool's follow-up
 * reply sent then would answer words nobody checked. A turn that passes asks
 * for its own reply, which has the tool's output too, so a follow-up held
 * back is dropped, not queued.
 */

interface UserTurnState {
  /** The user is speaking: no turn is committed yet. */
  speaking: boolean;
  /**
   * Committed turns without an outcome: item id to commit order. One whose
   * outcome never came stays here (fails closed): follow-ups stop, the user's
   * own turns are still answered.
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

/** The turn was checked: `answered` when the model may answer it. */
export function noteTurnChecked(
  session: object,
  itemId: string | undefined,
  outcome: "answered" | "withheld",
): void {
  const state = stateOf(session);
  // A turn we cannot place counts as the newest.
  const order =
    (itemId !== undefined && state.unchecked.get(itemId)) || state.commits;
  if (itemId !== undefined) state.unchecked.delete(itemId);
  if (order < state.newestChecked) return;
  state.newestChecked = order;
  state.lastWithheld = outcome === "withheld";
}

/** Whether a tool's follow-up reply may be asked for now. */
export function mayFollowUp(session: object): boolean {
  const state = stateOf(session);
  return !state.speaking && state.unchecked.size === 0 && !state.lastWithheld;
}
