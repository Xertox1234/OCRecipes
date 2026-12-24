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
 * Checks can finish out of order (owner ruling, 2026-12-22): the newest
 * turn's reply is held until every older turn is checked too. If one of them
 * is handed off or not caught, the held reply is dropped and only that turn's
 * line is spoken; the user asks the newer question again. A turn that gets
 * neither a transcript nor a failure within TRANSCRIPT_WAIT_MS counts as not
 * caught (user-turn.ts), so a lost transcript cannot hold a reply for good.
 * Its words, if they come later, are still checked.
 */

/**
 * How long a committed user turn may wait for its transcript (or a failure)
 * before it counts as not caught (owner ruling, 2026-12-22). An estimate, not
 * a measured figure: the first live test call should check it.
 */
export const TRANSCRIPT_WAIT_MS = 4_000;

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
  /** The newest turn passed its check; its reply waits for older checks. */
  held: boolean;
  /** Turns whose transcript (or failure) has come: never timed out. */
  arrived: Set<string>;
  /** Turns counted as not caught after the wait; their late words are checked. */
  timedOut: Set<string>;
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
      held: false,
      arrived: new Set(),
      timedOut: new Set(),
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
  // The newer turn is the one to answer now; its reply covers this one.
  state.held = false;
  if (typeof itemId === "string") state.unchecked.set(itemId, state.commits);
}

/**
 * The turn was checked: `answered` when the model may answer it. Returns
 * whether a reply may be asked for now. Only the newest committed turn's
 * reply is ever asked for (the model hears a newer one too, whatever its
 * check says), and only once no older turn waits for its check. A turn we
 * cannot place counts as the newest. A turn handed off or not caught drops
 * a held reply: only its own line is spoken.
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
  if (itemId !== undefined) {
    state.unchecked.delete(itemId);
    state.arrived.delete(itemId);
  }
  if (order >= state.newestChecked) {
    state.newestChecked = order;
    state.lastWithheld = outcome === "withheld";
  }
  if (outcome === "withheld") {
    state.held = false;
  } else if (placed === undefined || placed === state.commits) {
    state.held = true;
  }
  if (!state.held || state.unchecked.size > 0) return false;
  state.held = false;
  return true;
}

/**
 * The turn's transcript or failure has come: it is checked now, so the wait
 * for it never counts it as not caught (the check itself may take longer,
 * for a stored line).
 */
export function noteTranscriptArrived(
  session: object,
  itemId: string | undefined,
): void {
  if (itemId === undefined) return;
  const state = stateOf(session);
  if (state.unchecked.has(itemId)) state.arrived.add(itemId);
}

/**
 * The wait for a turn's transcript ran out. True when it still had neither
 * a transcript nor a failure: it is checked now as not caught.
 */
export function noteTurnTimedOut(session: object, itemId: string): boolean {
  const state = stateOf(session);
  if (!state.unchecked.has(itemId) || state.arrived.has(itemId)) return false;
  state.timedOut.add(itemId);
  noteTurnChecked(session, itemId, "withheld");
  return true;
}

/**
 * A transcript or failure for a turn already counted as not caught. True
 * once per such turn: its words are still checked, but never answered.
 */
export function takeTimedOut(
  session: object,
  itemId: string | undefined,
): boolean {
  if (itemId === undefined) return false;
  return stateOf(session).timedOut.delete(itemId);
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
