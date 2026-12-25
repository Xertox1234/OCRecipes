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
  /** Saved after the next message was sent, which ends only earlier Undos. */
  late: boolean;
}

const UNUSED: ButtonUse = {
  busy: null,
  used: null,
  undoneId: null,
  undone: false,
  error: null,
  undoError: null,
  undoOver: false,
  late: false,
};

export type ButtonUses = ReadonlyMap<string, ButtonUse>;
let uses: ButtonUses = new Map();
const listeners = new Set<() => void>();

export const buttonKey = (
  { messageId, blockIndex }: ComposedPlace,
  buttonId: ComposedButton["id"],
  choice: number,
) => `${messageId}:${blockIndex}:${buttonId}:${choice}`;

export const readUse = (key: string): ButtonUse => uses.get(key) ?? UNUSED;

export function updateUse(key: string, patch: Partial<ButtonUse>): void {
  uses = new Map(uses).set(key, { ...readUse(key), ...patch });
  listeners.forEach((tell) => tell());
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
const current = () => uses;

export const useButtonUses = (): ButtonUses =>
  useSyncExternalStore(subscribe, current);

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
  uses = new Map();
}
