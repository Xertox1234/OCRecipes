import { useSyncExternalStore } from "react";

/** Twice a second, so no second is skipped on screen. */
const TICK_MS = 500;

const tick = (changed: () => void) => {
  const id = setInterval(changed, TICK_MS);
  return () => clearInterval(id);
};
const still = () => () => {};
// Read again on every render, so a timer just started never counts from an
// old time. Rounded up: down would show it a second too long.
const read = () => Math.ceil(Date.now() / TICK_MS) * TICK_MS;

/** The time now, moving on while `running`. Use it only where it is shown. */
export function useSecondsClock(running: boolean): number {
  return useSyncExternalStore(running ? tick : still, read);
}
