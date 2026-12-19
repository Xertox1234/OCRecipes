/**
 * Coach v2 thinking states (Phase 3, PR 2): while a photo is on its way,
 * the home names the step the Coach is on instead of a bare spinner. The
 * server sends no progress for a photo, so the steps follow the clock; the
 * last one holds until the answer comes.
 * Spec: docs/superpowers/specs/2026-12-16-coach-v2-phase3-showoff-design.md
 */
import type { CoachPhotoFailure, CoachSendKind } from "./coach-photo-utils";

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

export interface PhotoSettleOutcome {
  /** Let go of the turn (clear the sent bubble) and show `error`. */
  releaseTurn: boolean;
  /** The answer is not in the timeline yet: look again shortly. */
  refreshSoon: boolean;
  /** The error line to show when the turn is released; null shows none. */
  error: string | null;
  /** Read the reply out to a screen reader. */
  announce: string | null;
}

/**
 * What the home does once a photo or barcode send settles. `arrived` is
 * whether the turn is in the refetched timeline; `failure` is null when the
 * server stored it.
 */
export function photoSettleOutcome({
  arrived,
  failure,
  replyText,
}: {
  arrived: boolean;
  failure: CoachPhotoFailure | null;
  replyText: string | null;
}): PhotoSettleOutcome {
  // The upload got no answer but the turn is in the timeline: it was sent.
  // An error beside the Coach's reply would invite a second paid send.
  if (failure?.maybeSaved && arrived) {
    return {
      releaseTurn: false,
      refreshSoon: false,
      error: null,
      announce: replyText || null,
    };
  }
  if (failure) {
    return {
      releaseTurn: true,
      refreshSoon: !arrived,
      error: failure.atDailyLimit
        ? "You've reached today's Coach limit."
        : failure.message,
      announce: null,
    };
  }
  if (!arrived) {
    return {
      releaseTurn: true,
      refreshSoon: true,
      error: "Your photo went through. The answer will show here shortly.",
      announce: null,
    };
  }
  return {
    releaseTurn: false,
    refreshSoon: false,
    error: null,
    announce: replyText || null,
  };
}
