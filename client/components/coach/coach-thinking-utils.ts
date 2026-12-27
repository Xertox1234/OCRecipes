/**
 * Coach v2: a photo or barcode on its way, and what the home does when it
 * settles. The server sends no progress for one, so the waiting line says
 * only what was sent.
 * Spec: docs/superpowers/specs/2026-12-16-coach-v2-phase3-showoff-design.md
 */
import type { CoachPhotoFailure, CoachSendKind } from "./coach-photo-utils";

/** What the Coach is doing with it. */
export function photoThinkingStep(kind: CoachSendKind): string {
  return kind === "barcode"
    ? "Looking up that barcode"
    : "Looking at your photo";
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
