/**
 * Coach v2 thinking states (Phase 3, PR 2): while a photo is on its way,
 * the home names the step the Coach is on instead of a bare spinner. The
 * server sends no progress for a photo, so the steps follow the clock; the
 * last one holds until the answer comes.
 * Spec: docs/superpowers/specs/2026-12-16-coach-v2-phase3-showoff-design.md
 */
import type { CoachSendKind } from "./coach-photo-utils";

/** How long each photo step shows before the next. */
export const PHOTO_STEP_MS = 2500;

const PHOTO_STEPS = [
  "Looking at your photo",
  "Finding the foods",
  "Checking the nutrition",
] as const;

/** The step line for a photo or barcode `elapsedMs` after it was sent. */
export function photoThinkingStep(
  kind: CoachSendKind,
  elapsedMs: number,
): string {
  if (kind === "barcode") return "Looking up that barcode";
  const step = Math.floor(Math.max(0, elapsedMs) / PHOTO_STEP_MS);
  return PHOTO_STEPS[Math.min(step, PHOTO_STEPS.length - 1)];
}
