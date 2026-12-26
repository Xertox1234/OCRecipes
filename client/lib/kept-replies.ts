/**
 * Coach replies that something was logged from on this phone. "Try again"
 * takes a reply's cards out of the chat, and what was logged would stay.
 *
 * In memory only: the list unmounts a card it scrolls past.
 */
import { useSyncExternalStore } from "react";

let kept: ReadonlySet<number> = new Set();
const listeners = new Set<() => void>();

export function keepReply(messageId: number): void {
  kept = new Set(kept).add(messageId);
  listeners.forEach((tell) => tell());
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const useReplyKept = (messageId: number): boolean =>
  useSyncExternalStore(subscribe, () => kept.has(messageId));

/** Tests only: the store lives as long as the app. */
export function resetKeptReplies(): void {
  kept = new Set();
}
