/**
 * The timers of a recipe being cooked in the chat: the pure parts. Unlike the
 * full-screen cook mode's (useCookTimers), they can be paused and are saved
 * with the recipe.
 */
import { remainingSeconds, type StepTimer } from "@/lib/cook-mode-utils";

interface TimerName {
  id: string;
  label: string;
  /** The step it belongs to, for "timer done, step 3". */
  stepNumber: number;
}

/** Running until a moment on the clock, or paused with some time left. */
export type CookTimer = TimerName & ({ endsAt: number } | { leftMs: number });

export function startCookTimer(
  id: string,
  timer: StepTimer,
  stepNumber: number,
  now: number,
): CookTimer {
  return {
    id,
    label: timer.label,
    stepNumber,
    endsAt: now + timer.seconds * 1000,
  };
}

/** Pause or carry on. One that has ended is left to be reported. */
export function toggleCookTimer(timer: CookTimer, now: number): CookTimer {
  const { id, label, stepNumber } = timer;
  if ("leftMs" in timer) {
    return { id, label, stepNumber, endsAt: now + timer.leftMs };
  }
  if (timer.endsAt <= now) return timer;
  return { id, label, stepNumber, leftMs: timer.endsAt - now };
}

/** Whole seconds left. */
export function timerSecondsLeft(timer: CookTimer, now: number): number {
  return "leftMs" in timer
    ? remainingSeconds(timer.leftMs, 0)
    : remainingSeconds(timer.endsAt, now);
}

export function splitFinished(
  timers: readonly CookTimer[],
  now: number,
): { finished: CookTimer[]; left: CookTimer[] } {
  const ended = (t: CookTimer) => "endsAt" in t && t.endsAt <= now;
  return {
    finished: timers.filter(ended),
    left: timers.filter((t) => !ended(t)),
  };
}
