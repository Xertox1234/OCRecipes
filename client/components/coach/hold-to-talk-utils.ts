/**
 * Pure rules for the Coach v2 hold-to-talk mic (Phase 3, PR 7): where a
 * finger's drag puts the mic (hold, lock hands-free, cancel), what letting
 * go does, and the waveform's bar heights.
 * Spec: docs/superpowers/specs/2026-12-16-coach-v2-phase3-showoff-design.md
 */
import { volumeToScale } from "@/lib/volume-scale";

/** Slide up this far (pt) to lock the mic on, hands-free. */
export const LOCK_DISTANCE = 64;
/** Slide left this far (pt) to throw the words away. */
export const CANCEL_DISTANCE = 96;

export type HoldPhase = "hold" | "lock" | "cancel";

/** Where the drag is (gesture translation, pt; up and left are negative). */
export function dragPhase(
  translationY: number,
  translationX: number,
): HoldPhase {
  "worklet";
  if (translationX <= -CANCEL_DISTANCE) return "cancel";
  if (translationY <= -LOCK_DISTANCE) return "lock";
  return "hold";
}

export type ReleaseOutcome = "send" | "nothing" | "keep" | "cancel";

/** What letting go does. */
export function releaseOutcome(
  phase: HoldPhase,
  transcript: string,
): ReleaseOutcome {
  if (phase === "cancel") return "cancel";
  if (phase === "lock") return "keep";
  return transcript.trim() ? "send" : "nothing";
}

/** The recognizer's raw volume as a 0..1 level. */
export function volumeLevel(volume: number): number {
  return volumeToScale(volume, 1) - 1;
}

/**
 * Bar heights (0..1] for a 0..1 level: a low flat line in silence, a hump
 * that peaks in the middle as the voice gets louder.
 */
export function waveformBars(level: number, count: number): number[] {
  const l = Math.max(0, Math.min(1, level));
  const mid = (count - 1) / 2;
  return Array.from({ length: count }, (_, i) => {
    const shape = mid === 0 ? 1 : 1 - Math.abs(i - mid) / (mid + 1);
    return 0.15 + 0.85 * l * shape;
  });
}
