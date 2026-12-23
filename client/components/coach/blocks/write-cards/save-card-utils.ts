/**
 * Coach v2 Phase 4: what a save card says in the new home, before and after
 * Save. Pure, so Vitest covers it. Spec:
 * docs/superpowers/specs/2026-12-22-coach-v2-phase4-mini-apps-design.md, 4.
 */
import { ErrorCode } from "@shared/constants/error-codes";
import type {
  WriteCardKind,
  WriteCardStatus,
} from "@shared/schemas/coach-write-cards";
import { ApiError, OfflineError } from "@/lib/api-error";
import { saveErrorMessage } from "./write-card-utils";
import type { WriteCardSession } from "./write-card-session";

/** The card's look: its controls, or one of three lines. */
export type SaveCardView = "open" | "saved" | "undone" | "closed";

export function saveCardView(
  status: WriteCardStatus,
  session: Pick<WriteCardSession, "status" | "undone">,
): SaveCardView {
  if (status === "saved") return "saved";
  if (session.undone) return "undone";
  if (status === "live") return "open";
  // A newer card closes this one here at once, before the read that knows it
  // was saved: it must not say nothing was.
  return session.status === "saved" ? "saved" : "closed";
}

/** The word on the green flash, and the line after Undo. */
export const SAVE_CARD_WORDS: Record<
  WriteCardKind,
  { saved: string; undone: string }
> = {
  food: { saved: "Logged", undone: "Taken out of your food log" },
  grocery: { saved: "Added to your list", undone: "Taken off your list" },
  plan: { saved: "Saved to your plan", undone: "Taken back out of your plan" },
  pantry: { saved: "Pantry updated", undone: "Pantry changes undone" },
  goals: { saved: "Goals updated", undone: "Goal changes undone" },
  allergy: { saved: "Allergy saved", undone: "Allergy change undone" },
  reminders: { saved: "Reminders set", undone: "Reminder changes undone" },
  family: { saved: "Family updated", undone: "Family changes undone" },
};

export interface SaveCardFailure {
  message: string;
  /** The same tap may work: Save reads "Try again", Undo stays. */
  retry: boolean;
  /** The card on screen may not be how the server has it: read it again. */
  stale: boolean;
}

const failure = (message: string): SaveCardFailure => ({
  message,
  retry: true,
  stale: false,
});

/** Nobody told us how it ended: it may have gone through. */
const unknown = (message: string): SaveCardFailure => ({
  message,
  retry: true,
  stale: true,
});

/**
 * An answer from our own server. A gateway in front of it can answer 502, 503
 * or 504 for a request the server did carry out.
 */
function answered(err: unknown): err is ApiError {
  return (
    err instanceof ApiError &&
    (err.status === undefined || ![502, 503, 504].includes(err.status))
  );
}

/** The first Undo worked and its answer was lost: there is nothing left to undo. */
export function alreadyUndone(err: unknown): boolean {
  return err instanceof ApiError && err.code === ErrorCode.CARD_NOT_SAVED;
}

/** The server's own refusal, in words; null when it failed or never spoke. */
function refusal(err: unknown): SaveCardFailure | null {
  return err instanceof ApiError &&
    err.status !== undefined &&
    err.status >= 400 &&
    err.status < 500 &&
    err.status !== 429
    ? { message: saveErrorMessage(err), retry: false, stale: true }
    : null;
}

/**
 * A failed Save. "Nothing changed" only where that is known: a save is one
 * transaction, so an error from our own server means it was not kept. With no
 * such answer it may have been; the server gives a second Save the first's
 * receipt.
 */
export function saveFailure(err: unknown): SaveCardFailure {
  if (err instanceof OfflineError) {
    return failure("You're offline. Nothing changed.");
  }
  if (answered(err)) {
    if (err.status === 429) {
      return failure(
        "Too many saves at once. Nothing changed. Wait a moment and try again.",
      );
    }
    return refusal(err) ?? failure("That didn't save. Nothing changed.");
  }
  return unknown(
    "Can't tell if that saved. Check your connection and try again: it won't be added twice.",
  );
}

export function undoFailure(err: unknown): SaveCardFailure {
  if (err instanceof OfflineError) {
    return failure("You're offline. That wasn't undone.");
  }
  if (answered(err)) {
    const refused = refusal(err);
    if (!refused) return failure("That wasn't undone. Try again.");
    // The other reasons are worded for a save.
    return err.code === ErrorCode.UNDO_EXPIRED
      ? refused
      : { ...refused, message: "That can't be undone." };
  }
  return unknown("Can't tell if that was undone. Check your connection.");
}
