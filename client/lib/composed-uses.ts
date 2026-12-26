/**
 * What this phone did with the buttons on cards the Coach put together. Kept
 * outside the card: the chat's list unmounts a row it scrolls past, and the
 * save, its Undo and its error would go with it.
 *
 * In memory only. The key holds the message id, which is one person's.
 */
import { useSyncExternalStore } from "react";
import type {
  ComposedButton,
  ComposedCardBlock,
  ComposedUsed,
} from "@shared/schemas/composed-card";

/** Where a card is stored. */
export interface ComposedPlace {
  messageId: number;
  /** Its place in the stored message, not on screen. */
  blockIndex: number;
}

export interface ButtonUse {
  busy: "save" | "undo" | null;
  /** What the last tap saved; null before, and after its Undo. */
  used: ComposedUsed | null;
  /** The save undone here: a chat read before that still shows it. */
  undoneId: string | null;
  /** Undone, and not tapped since. */
  undone: boolean;
  error: string | null;
  undoError: string | null;
  /** The server refused: Undo can't work any more. */
  undoOver: boolean;
  /** How many messages had been sent at its last tap: the next ends Undo. */
  tappedAt: number;
}

const UNUSED: ButtonUse = {
  busy: null,
  used: null,
  undoneId: null,
  undone: false,
  error: null,
  undoError: null,
  undoOver: false,
  tappedAt: 0,
};

interface ButtonUses {
  uses: ReadonlyMap<string, ButtonUse>;
  /** Messages sent since the app opened. */
  sends: number;
}
const NOTHING: ButtonUses = { uses: new Map(), sends: 0 };
let state = NOTHING;
const listeners = new Set<() => void>();

export const buttonKey = (
  { messageId, blockIndex }: ComposedPlace,
  buttonId: ComposedButton["id"],
  choice: number,
) => `${messageId}:${blockIndex}:${buttonId}:${choice}`;

export const readUse = (key: string): ButtonUse =>
  state.uses.get(key) ?? UNUSED;

function setState(next: ButtonUses): void {
  state = next;
  listeners.forEach((tell) => tell());
}

export function updateUse(key: string, patch: Partial<ButtonUse>): void {
  setState({
    ...state,
    uses: new Map(state.uses).set(key, { ...readUse(key), ...patch }),
  });
}

/** A button is tapped: what it saves can be undone until the next message. */
export const tapped = (key: string, patch: Partial<ButtonUse>): void =>
  updateUse(key, { ...patch, tappedAt: state.sends });

/**
 * The next message went out from the chat, which ends every Undo, sent or
 * failed. What a voice call answers by itself doesn't come through here.
 */
export const messageSent = (): void =>
  setState({ ...state, sends: state.sends + 1 });

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
const current = () => state;

export const useButtonUses = (): ButtonUses =>
  useSyncExternalStore(subscribe, current);

/**
 * The places of a reply's cards that were tapped since the last message, as
 * text so a row is redrawn only when they change.
 */
const tappedPlaces = (messageId: number): string =>
  [...state.uses]
    .filter(([, use]) => use.tappedAt === state.sends)
    .map(([key]) => key.split(":"))
    .filter(([id]) => id === String(messageId))
    .map(([, blockIndex]) => blockIndex)
    .join();

export function useTappedPlaces(messageId: number): ReadonlySet<number> {
  const places = useSyncExternalStore(subscribe, () => tappedPlaces(messageId));
  return new Set(places ? places.split(",").map(Number) : []);
}

/** A card of this reply saved something on this phone, or is saving it. */
export const useComposedKept = (messageId: number): boolean =>
  useSyncExternalStore(subscribe, () =>
    [...state.uses].some(
      ([key, use]) =>
        key.startsWith(`${messageId}:`) &&
        (use.used !== null || use.busy !== null),
    ),
  );

/** The save a button still stands for, of the server's word and this phone's. */
export function usedNow(
  block: ComposedCardBlock,
  buttonId: ComposedButton["id"],
  choice: number,
  use: ButtonUse = UNUSED,
): ComposedUsed | null {
  const read = block.used?.find(
    (u) => u.buttonId === buttonId && u.choice === choice,
  );
  return read && read.cardId !== use.undoneId ? read : use.used;
}

/** Tests only: the store lives as long as the app. */
export function resetButtonUses(): void {
  state = NOTHING;
}
