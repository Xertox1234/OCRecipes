import { useSyncExternalStore } from "react";
import type { CoachBlock } from "@shared/schemas/coach-blocks";
import type { WriteCardStatus } from "@shared/schemas/coach-write-cards";

/**
 * What this device did to one write card, kept outside the card component.
 * A finished reply's card first renders in the streaming footer, then the
 * saved message row takes over and the card remounts (coach chat audit
 * 2026-11-24, L34). Without this, a save in flight, its Undo and its error
 * were lost on that swap. Keyed by the server's cardId, which is unique.
 */
export interface WriteCardSession {
  /** Save or Undo is running: the guard against a second tap. */
  busy: boolean;
  saving: boolean;
  /** This device's result, and the block status it acted on. */
  status: WriteCardStatus | null;
  actedOn: WriteCardStatus | null;
  receipt: string | undefined;
  error: string | null;
  undoError: string | null;
  undoVisible: boolean;
  /** Undo on a log applied at once (T2) was used, refused or closed. */
  atOnceClosed: boolean;
  /** Coach v2 meal estimate: "Just curious" folded it without logging. */
  curious: boolean;
  /** Coach v2 home: undone here, and not opened again with "Add again". */
  undone: boolean;
  /**
   * Coach v2 home: the last save was refused or had no answer. What the card
   * said then (`blockState`); null once the chat was read again.
   */
  unsure: string | null;
  /** Coach v2 home: the failed save may work if tried again. */
  retry: boolean;
}

const EMPTY: WriteCardSession = {
  busy: false,
  saving: false,
  status: null,
  actedOn: null,
  receipt: undefined,
  error: null,
  undoError: null,
  undoVisible: false,
  atOnceClosed: false,
  curious: false,
  undone: false,
  unsure: null,
  retry: false,
};

const sessions = new Map<string, WriteCardSession>();
const listeners = new Map<string, Set<() => void>>();

export function getWriteCardSession(cardId: string): WriteCardSession {
  return sessions.get(cardId) ?? EMPTY;
}

export function updateWriteCardSession(
  cardId: string,
  patch: Partial<WriteCardSession>,
): void {
  sessions.set(cardId, { ...getWriteCardSession(cardId), ...patch });
  listeners.get(cardId)?.forEach((notify) => notify());
}

function subscribe(cardId: string, notify: () => void): () => void {
  let set = listeners.get(cardId);
  if (!set) {
    set = new Set();
    listeners.set(cardId, set);
  }
  set.add(notify);
  return () => {
    set.delete(notify);
    if (set.size === 0) listeners.delete(cardId);
  };
}

/** The card's session; re-renders when any copy of the card changes it. */
export function useWriteCardSession(cardId: string): WriteCardSession {
  return useSyncExternalStore(
    (notify) => subscribe(cardId, notify),
    () => getWriteCardSession(cardId),
  );
}

/**
 * The status the card shows. A newer card locking this one (replaced or
 * expired) always wins. Otherwise this device's result wins while the
 * server still reports the status it acted on; once a refetch says
 * something else, the server wins.
 */
export function effectiveCardStatus(
  blockStatus: WriteCardStatus,
  session: WriteCardSession,
): WriteCardStatus {
  if (blockStatus === "replaced" || blockStatus === "expired") {
    return blockStatus;
  }
  if (session.status === null) return blockStatus;
  // A refetch that caught up with this device's own action agrees with it.
  if (blockStatus === session.actedOn || blockStatus === session.status) {
    return session.status;
  }
  return blockStatus;
}

/** Saved, being saved or undone, or nobody knows how the save ended. */
function isKept(block: CoachBlock): boolean {
  if (block.type !== "write_card") return false;
  const session = getWriteCardSession(block.cardId);
  return (
    session.busy ||
    session.saving ||
    session.unsure !== null ||
    effectiveCardStatus(block.status, session) === "saved"
  );
}

/** Whether one of these cards is so, kept up to date. */
function useAnyCard(
  blocks: readonly CoachBlock[],
  is: (block: CoachBlock) => boolean,
): boolean {
  return useSyncExternalStore(
    (notify) => {
      const stops = blocks.flatMap((b) =>
        b.type === "write_card" ? [subscribe(b.cardId, notify)] : [],
      );
      return () => stops.forEach((stop) => stop());
    },
    () => blocks.some(is),
  );
}

/** Whether something was saved from one of these cards. */
export function useSaveCardKept(blocks: readonly CoachBlock[]): boolean {
  return useAnyCard(blocks, isKept);
}

/** The Coach logged it by itself, and it is not in the log now. */
function isTakenBack(block: CoachBlock): boolean {
  if (block.type !== "write_card") return false;
  if (!block.loggedAtOnce && block.takenBack === undefined) return false;
  return (
    effectiveCardStatus(block.status, getWriteCardSession(block.cardId)) !==
    "saved"
  );
}

/** Whether a reply's "it's logged" is no longer true, kept up to date. */
export function useLogTakenBack(blocks: readonly CoachBlock[]): boolean {
  return useAnyCard(blocks, isTakenBack);
}

/**
 * A Coach form's answers in progress, for the same footer-to-saved-row
 * remount (L34). A form has no id, so the key is the form itself; the entry
 * goes when the form is sent, so a later identical form starts fresh.
 */
const formAnswers = new Map<string, unknown[]>();

export function formAnswersKey(block: unknown): string {
  return JSON.stringify(block);
}

export function getFormAnswers<T>(key: string): T[] | undefined {
  return formAnswers.get(key) as T[] | undefined;
}

export function setFormAnswers(key: string, answers: unknown[]): void {
  formAnswers.set(key, answers);
}

export function clearFormAnswers(key: string): void {
  formAnswers.delete(key);
}

/**
 * Sign-out sweep (clearDurableLocalState): the key is the form itself, so
 * the next account getting an identical form in this app run would be
 * pre-filled with the previous user's answers. Synchronous; cannot throw.
 * The `sessions` map stays: it is keyed by a unique server cardId.
 */
export function clearAllFormAnswers(): void {
  formAnswers.clear();
}

/** Tests only: these stores live for the whole app run, so tests reset them. */
export function resetWriteCardSessions(): void {
  sessions.clear();
  formAnswers.clear();
}
