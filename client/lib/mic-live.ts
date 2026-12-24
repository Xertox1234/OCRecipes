import { useSyncExternalStore } from "react";

/**
 * Whether any speech-to-text session is listening. Each screen hears only the
 * words of the session it started (useSpeechToText); this tells the others
 * that the microphone is taken.
 */
let live = false;
const listeners = new Set<() => void>();

const getMicLive = () => live;

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** For the hooks that listen, and speech-session.ts, which hands it over. */
export function setMicLive(next: boolean): void {
  if (next === live) return;
  live = next;
  listeners.forEach((listener) => listener());
}

export function useMicLive(): boolean {
  return useSyncExternalStore(subscribe, getMicLive);
}
