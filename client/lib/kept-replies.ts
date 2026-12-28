/**
 * Coach replies that something was logged from on this phone. "Try again"
 * takes a reply's cards out of the chat, and what was logged would stay.
 *
 * In memory only: the list unmounts a card it scrolls past.
 */
import { useSyncExternalStore } from "react";

/** One mark for each thing that was logged or saved, with its reply. */
const kept = new Map<object, number>();
const listeners = new Set<() => void>();
const tellAll = () => listeners.forEach((tell) => tell());

/** Hands back what takes this one mark away, for a save that was refused. */
export function keepReply(messageId: number): () => void {
  const mark = {};
  kept.set(mark, messageId);
  tellAll();
  return () => {
    if (kept.delete(mark)) tellAll();
  };
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const useReplyKept = (messageId: number): boolean =>
  useSyncExternalStore(subscribe, () => [...kept.values()].includes(messageId));

/** Tests only: the store lives as long as the app. */
export function resetKeptReplies(): void {
  kept.clear();
}
