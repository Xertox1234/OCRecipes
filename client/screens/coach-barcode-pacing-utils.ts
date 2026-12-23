// client/screens/coach-barcode-pacing-utils.ts
/**
 * Pacing for the Coach's live barcode scanner, so a scan reads as a scan and
 * not as a surprise: the viewfinder settles before it listens, the frame
 * closes on a barcode held inside it, a sweep plays, and the digits show.
 *
 * Then the label step: the user photographs the nutrition label (or skips
 * it), the phone reads it while a sweep plays, and the numbers show before
 * the screen closes and hands the code and the label to the chat.
 */
import { AIM_HINT, type BarcodeAim } from "@/camera/components/CoachHint-utils";
import type { ViewRect } from "@/camera/utils/barcode-framing";
import type { PhoneLabelRead } from "@/lib/coach-label-pre-read";
import {
  BARCODE_HOLD_MS,
  BARCODE_LOST_MS,
  UNPLACED_BARCODE_HOLD_MS,
  evaluateBarcodeDetection,
} from "./scan-screen-utils";

/** The viewfinder settles before it reads: nothing fires as the camera opens. */
export const ARM_MS = 700;
/** No read for this long while holding: the barcode left the frame. */
export const LOST_MS = BARCODE_LOST_MS;
/** The scanning sweep: over the barcode at the lock, over the label as it is read. */
export const SWEEP_MS = 1100;
/** The digits stay up this long before the screen closes. */
export const REVEAL_MS = 800;

export type PacingState =
  | { phase: "arming" }
  /** `aim`: a code is in view but not in the frame. */
  | { phase: "hunting"; aim?: BarcodeAim }
  /** The code is held; `bounds` is where it is, when the phone can tell. */
  | {
      phase: "tracking";
      code: string;
      startedAt: number;
      progress: number;
      bounds?: ViewRect;
    }
  | { phase: "scanning"; code: string; bounds?: ViewRect }
  | { phase: "found"; code: string; bounds?: ViewRect }
  /** Waiting for the label photo. */
  | { phase: "label"; code: string }
  /** The label photo is being read; `read` is set once the reader answers. */
  | {
      phase: "reading";
      code: string;
      swept: boolean;
      read?: PhoneLabelRead | null;
    }
  | { phase: "unreadable"; code: string }
  | { phase: "labelFound"; code: string; label: PhoneLabelRead }
  /**
   * The optional front-of-pack photo, offered when the barcode gives no
   * usable name for the label's numbers.
   */
  | {
      phase: "front";
      code: string;
      label: PhoneLabelRead;
      /** Back after a photo that couldn't be taken. */
      retry?: true;
    }
  /** The front photo is being taken. */
  | { phase: "frontShot"; code: string; label: PhoneLabelRead }
  /** Hand `code` (and `label`, and `frontUri`, unless skipped) to the chat and close. */
  | {
      phase: "done";
      code: string;
      label?: PhoneLabelRead;
      frontUri?: string;
    };

export type PacingEvent =
  | { type: "armed" }
  /** A valid product code in the frame, at `at` ms; `bounds` if known. */
  | { type: "read"; code: string; at: number; bounds?: ViewRect }
  /** A product code in view that is not in the frame. */
  | { type: "aim"; aim: BarcodeAim }
  | { type: "lost" }
  | { type: "swept" }
  /** A reveal's pause is over; `front` asks for the front-of-pack step next. */
  | { type: "revealed"; front?: boolean }
  /** The label photo was taken. */
  | { type: "shutter" }
  /** The phone's reader answered: the label's numbers, or null. */
  | { type: "labelRead"; label: PhoneLabelRead | null }
  /** The front photo was taken (its file), or could not be (null). */
  | { type: "frontTaken"; uri: string | null }
  /** Skip the current optional step: the label, or the front. */
  | { type: "skip" };

export const INITIAL_PACING: PacingState = { phase: "arming" };

export function pacingReducer(
  state: PacingState,
  event: PacingEvent,
): PacingState {
  switch (event.type) {
    case "armed":
      return state.phase === "arming" ? { phase: "hunting" } : state;
    case "read":
      return state.phase === "hunting" || state.phase === "tracking"
        ? holdCode(state, event)
        : state;
    case "aim":
      if (state.phase === "hunting" && state.aim === event.aim) return state;
      return state.phase === "hunting" || state.phase === "tracking"
        ? { phase: "hunting", aim: event.aim }
        : state;
    case "lost":
      return state.phase === "hunting" || state.phase === "tracking"
        ? { phase: "hunting" }
        : state;
    case "swept":
      if (state.phase === "scanning") return { ...state, phase: "found" };
      return state.phase === "reading"
        ? settleRead({ ...state, swept: true })
        : state;
    case "revealed":
      if (state.phase === "found") return { phase: "label", code: state.code };
      if (state.phase !== "labelFound") return state;
      return event.front
        ? { phase: "front", code: state.code, label: state.label }
        : { phase: "done", code: state.code, label: state.label };
    case "shutter":
      if (state.phase === "front") {
        return { phase: "frontShot", code: state.code, label: state.label };
      }
      return state.phase === "label" || state.phase === "unreadable"
        ? { phase: "reading", code: state.code, swept: false }
        : state;
    case "frontTaken":
      if (state.phase !== "frontShot") return state;
      return event.uri
        ? {
            phase: "done",
            code: state.code,
            label: state.label,
            frontUri: event.uri,
          }
        : { phase: "front", code: state.code, label: state.label, retry: true };
    case "labelRead":
      return state.phase === "reading" && !("read" in state)
        ? settleRead({ ...state, read: event.label })
        : state;
    case "skip":
      if (state.phase === "front") {
        return { phase: "done", code: state.code, label: state.label };
      }
      return state.phase === "label" || state.phase === "unreadable"
        ? { phase: "done", code: state.code }
        : state;
  }
}

/** One read of a framed code: start its hold, carry it on, or lock it. */
function holdCode(
  state: Extract<PacingState, { phase: "hunting" | "tracking" }>,
  read: Extract<PacingEvent, { type: "read" }>,
): PacingState {
  const held =
    state.phase === "tracking" && state.code === read.code ? state : null;
  // A read with no place leaves the held code where it was last seen.
  const bounds = read.bounds ?? held?.bounds;
  // Time held before the code had a place was not time in the frame: the hold
  // starts again, so the frame is seen closing before the lock.
  const firstPlaced = bounds !== undefined && held?.bounds === undefined;
  const decision = evaluateBarcodeDetection(
    held && !firstPlaced
      ? { status: "tracking", barcode: held.code, startedAt: held.startedAt }
      : { status: "idle" },
    read.code,
    read.at,
    read.bounds ? BARCODE_HOLD_MS : UNPLACED_BARCODE_HOLD_MS,
  );
  const code = { code: read.code, ...(bounds && { bounds }) };
  if (decision.action === "lock") return { phase: "scanning", ...code };
  return {
    phase: "tracking",
    ...code,
    startedAt: decision.action === "update" && held ? held.startedAt : read.at,
    progress: decision.action === "update" ? decision.progress : 0,
  };
}

/** A read shows its outcome once both the sweep and the reader are done. */
function settleRead(
  state: Extract<PacingState, { phase: "reading" }>,
): PacingState {
  if (!state.swept || !("read" in state) || state.read === undefined) {
    return state;
  }
  return state.read
    ? { phase: "labelFound", code: state.code, label: state.read }
    : { phase: "unreadable", code: state.code };
}

/** How full the viewfinder's lock is, 0 to 1 (drives the corner colour). */
export function pacingConfidence(state: PacingState): number {
  switch (state.phase) {
    case "arming":
    case "hunting":
      return 0;
    case "tracking":
      return state.progress;
    case "scanning":
    case "found":
    case "label":
    case "reading":
    case "unreadable":
    case "labelFound":
    case "front":
    case "frontShot":
    case "done":
      return 1;
  }
}

export interface PacingHint {
  title: string;
  body: string;
}

/** The words under the viewfinder for each step. */
export function pacingHint(state: PacingState): PacingHint {
  switch (state.phase) {
    case "arming":
    case "hunting":
      if (state.phase === "hunting" && state.aim) {
        return {
          title: AIM_HINT[state.aim],
          body: "It scans once the whole barcode is inside.",
        };
      }
      return {
        title: "Point the camera at a barcode",
        body: "The Coach will find the product and offer to log it.",
      };
    case "tracking":
      return { title: "Hold steady…", body: "Keep the barcode in the frame." };
    case "scanning":
      return {
        title: "Reading the barcode…",
        body: "Checking the code.",
      };
    case "found":
      return { title: "Got it", body: state.code };
    case "label":
      return {
        title: "Now the nutrition label",
        body: "Fit the Nutrition Facts panel in the frame and take the photo.",
      };
    case "reading":
      return {
        title: "Reading the label…",
        body: "On your phone: the photo isn't sent.",
      };
    case "unreadable":
      return {
        title: "I couldn't read that label",
        body: "Try it flat and in good light, or skip it.",
      };
    case "front":
      return state.retry
        ? {
            title: "I couldn't take that photo",
            body: "Try again, or skip it and I'll log it from the label.",
          }
        : {
            title: "Add the front of the pack?",
            body: "A photo of the front lets me name this product and check its allergy statement.",
          };
    case "frontShot":
      return { title: "Taking the photo…", body: "Hold still." };
    case "labelFound":
    case "done":
      return state.label
        ? { title: "Got the label", body: labelSummary(state.label) }
        : { title: "Got it", body: state.code };
  }
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/** The label's numbers, short: "Per serving: 120 cal · 3 g protein · …". */
export function labelSummary(label: PhoneLabelRead): string {
  return (
    "Per serving: " +
    [
      `${round1(label.calories)} cal`,
      `${round1(label.protein)} g protein`,
      `${round1(label.carbs)} g carbs`,
      `${round1(label.fat)} g fat`,
    ].join(" · ")
  );
}

/** The same numbers in words, for VoiceOver. */
export function labelSpoken(label: PhoneLabelRead): string {
  return (
    `Per serving: ${round1(label.calories)} calories, ` +
    `${round1(label.protein)} grams protein, ` +
    `${round1(label.carbs)} grams carbs, ` +
    `${round1(label.fat)} grams fat.`
  );
}
