import { useSyncExternalStore } from "react";

/**
 * Whether the app is reading something aloud, whichever component asked for
 * it: a microphone kept open must not hear it.
 */
let readings = 0;
const listeners = new Set<() => void>();
const isSpeaking = () => readings > 0;

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** For useTTS only. Call what it returns once, when the reading ends. */
export function beginReading(): () => void {
  readings += 1;
  listeners.forEach((listener) => listener());
  return () => {
    readings -= 1;
    listeners.forEach((listener) => listener());
  };
}

export function useSpeaking(): boolean {
  return useSyncExternalStore(subscribe, isSpeaking);
}
