// client/screens/coach-barcode-pacing-utils.ts
/**
 * Pacing for the Coach's live barcode scanner, so a scan reads as a scan and
 * not as a surprise: the viewfinder settles before it listens, the frame
 * closes on a barcode held inside it and stays there, and the digits show.
 *
 * Then the label step: the user photographs the nutrition label (or skips
 * it), the phone reads it, and the numbers show before
 * the screen closes and hands the code and the label to the chat.
 */
import type { BarcodeAim } from "@/camera/components/CoachHint-utils";
import {
  HINT_BARCODE,
  HINT_FRONT,
  HINT_LABEL,
  type FlowView,
  type StepTabState,
} from "@/camera/shell/barcode-flow";
import { MANUAL_ENTRY_BOUNDS, type ScanPhase } from "@/camera/types/scan-phase";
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
/** "Reading…" shows at least this long: at the lock, and as the label is read. */
export const READ_MS = 1100;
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
  /** Locked. `typed`: entered by hand, so it never had a place on screen. */
  | { phase: "scanning"; code: string; bounds?: ViewRect; typed?: true }
  | { phase: "found"; code: string; bounds?: ViewRect; typed?: true }
  /** Waiting for the label photo. */
  | { phase: "label"; code: string }
  /** The label photo is being read; `read` is set once the reader answers. */
  | {
      phase: "reading";
      code: string;
      shown: boolean;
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
  /** A product code typed in by hand. */
  | { type: "typed"; code: string }
  | { type: "lost" }
  /** "Reading…" has shown for long enough. */
  | { type: "shown" }
  /** A reveal's pause is over; `front` asks for the front-of-pack step next. */
  | { type: "revealed"; front?: boolean }
  /** The label photo was taken. */
  | { type: "shutter" }
  /** The phone's reader answered: the label's numbers, or null. */
  | { type: "labelRead"; label: PhoneLabelRead | null }
  /** The front photo was taken (its file), or could not be (null). */
  | { type: "frontTaken"; uri: string | null }
  /** Skip the current optional step: the label, or the front. */
  | { type: "skip" }
  /** Go back to a finished step, dropping what it and later steps read. */
  | { type: "redo"; step: "barcode" | "nutrition" };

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
    case "typed":
      return state.phase === "arming" ||
        state.phase === "hunting" ||
        state.phase === "tracking"
        ? { phase: "scanning", code: event.code, typed: true }
        : state;
    case "lost":
      return state.phase === "hunting" || state.phase === "tracking"
        ? { phase: "hunting" }
        : state;
    case "shown":
      if (state.phase === "scanning") return { ...state, phase: "found" };
      return state.phase === "reading"
        ? settleRead({ ...state, shown: true })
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
        ? { phase: "reading", code: state.code, shown: false }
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
    case "redo":
      if (event.step === "nutrition") {
        return state.phase === "front"
          ? { phase: "label", code: state.code }
          : state;
      }
      return state.phase === "label" ||
        state.phase === "unreadable" ||
        state.phase === "front"
        ? { phase: "hunting" }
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

/** A read shows its outcome once both the pause and the reader are done. */
function settleRead(
  state: Extract<PacingState, { phase: "reading" }>,
): PacingState {
  if (!state.shown || !("read" in state) || state.read === undefined) {
    return state;
  }
  return state.read
    ? { phase: "labelFound", code: state.code, label: state.read }
    : { phase: "unreadable", code: state.code };
}

/** The main scanner's phases that the Coach's steps look like. */
export type ReticleStep = Exclude<
  ScanPhase["type"],
  "SESSION_COMPLETE" | "CLASSIFYING" | "SMART_CONFIRMED" | "SMART_ERROR"
>;

/** The main scanner's phase whose frame this step shows. */
export function getReticleStep(state: PacingState): ReticleStep {
  switch (state.phase) {
    case "arming":
      return "IDLE";
    case "hunting":
      return "HUNTING";
    case "tracking":
      return "BARCODE_TRACKING";
    case "scanning":
    case "found":
      return "BARCODE_LOCKED";
    case "label":
    case "reading":
    case "unreadable":
      return "LABEL_PROMPTED";
    case "labelFound":
      return "STEP2_REVIEWING";
    case "front":
    case "frontShot":
      return "STEP2_CONFIRMED";
    case "done":
      if (state.frontUri) return "STEP3_REVIEWING";
      return state.label ? "STEP2_REVIEWING" : "LABEL_PROMPTED";
  }
}

/**
 * That step as a phase for `ScanReticle`, which reads only the type, the
 * bounds and the progress: the rest is filled in blank.
 */
export function toReticlePhase(
  step: ReticleStep,
  bounds: ViewRect = MANUAL_ENTRY_BOUNDS,
  progress = 0,
): ScanPhase {
  const barcode = "";
  switch (step) {
    case "IDLE":
    case "HUNTING":
      return { type: step };
    case "BARCODE_TRACKING":
      return { type: step, barcode, bounds, startedAt: 0, progress };
    case "BARCODE_LOCKED":
      return { type: step, barcode, bounds };
    case "LABEL_PROMPTED":
    case "STEP2_CONFIRMED":
      return { type: step, barcode };
    case "STEP2_REVIEWING":
      return { type: step, barcode, ocrText: null, imageUri: "" };
    case "STEP3_REVIEWING":
      return { type: step, barcode, frontImageUri: "" };
  }
}

export interface CoachFlowView extends FlowView {
  /** What was read, or what the photo is for: shown under the top bar. */
  note: string | null;
}

/** The three steps' tabs. The front is asked for only when it is needed. */
function coachTabs(
  barcode: StepTabState,
  nutrition: StepTabState,
  front: StepTabState,
  canRedo = false,
): FlowView["tabs"] {
  return [
    {
      id: "barcode",
      label: "Barcode",
      state: barcode,
      tappable: canRedo && barcode === "done",
    },
    {
      id: "nutrition",
      label: "Nutrition",
      state: nutrition,
      tappable: canRedo && nutrition === "done",
    },
    {
      id: "front",
      label: "Front",
      sublabel: "if needed",
      state: front,
      tappable: false,
    },
  ];
}

const LABEL_PRIVACY = "Read on your phone. The photo isn't sent.";

/** What the camera shell shows for each step. */
export function getCoachFlowView(state: PacingState): CoachFlowView {
  const resting = { showShutter: false, showSkip: false, exampleKey: null };
  const shooting = { showShutter: true, showSkip: true, exampleKey: null };
  const barcodeStep = {
    ...resting,
    tabs: coachTabs("active", "upcoming", "upcoming"),
    frame: "barcode" as const,
  };
  const labelStep = (canRedo: boolean) => ({
    ...shooting,
    tabs: coachTabs("done", "active", "upcoming", canRedo),
    frame: "label" as const,
  });
  const frontStep = (canRedo: boolean) => ({
    ...shooting,
    tabs: coachTabs("done", "done", "active", canRedo),
    frame: "front" as const,
  });
  switch (state.phase) {
    case "arming":
    case "hunting":
    case "tracking":
      return {
        ...barcodeStep,
        hint: HINT_BARCODE,
        note: null,
        exampleKey: "barcode",
      };
    case "scanning":
      return { ...barcodeStep, hint: "Reading the barcode…", note: null };
    case "found":
      return { ...barcodeStep, hint: "Got it", note: state.code };
    case "label":
      return {
        ...labelStep(true),
        hint: HINT_LABEL,
        note: LABEL_PRIVACY,
        exampleKey: "barcode-nutrition",
      };
    case "reading":
      return {
        ...labelStep(false),
        hint: "Reading the label…",
        note: LABEL_PRIVACY,
      };
    case "unreadable":
      return {
        ...labelStep(true),
        hint: "I couldn't read that label",
        note: "Try it flat and in good light, or skip it.",
        exampleKey: "barcode-nutrition",
      };
    case "labelFound":
      return {
        ...labelStep(false),
        ...resting,
        hint: "Got the label",
        note: labelSummary(state.label),
      };
    case "front":
      return {
        ...frontStep(true),
        hint: state.retry ? "I couldn't take that photo" : HINT_FRONT,
        note: state.retry
          ? "Try again, or skip it and I'll log it from the label."
          : "A photo of the front lets me name this product and check its allergy statement.",
        exampleKey: "barcode-front",
      };
    case "frontShot":
      return { ...frontStep(false), hint: "Taking the photo…", note: null };
    case "done":
      return {
        ...resting,
        tabs: coachTabs(
          "done",
          // A skipped step is not a check mark.
          state.label ? "done" : "upcoming",
          state.frontUri ? "done" : "upcoming",
        ),
        frame: state.frontUri ? "front" : "label",
        hint: state.label ? "Got the label" : "Got it",
        note: state.label ? labelSummary(state.label) : state.code,
      };
  }
}

/** What a screen reader hears on a step that waits for a photo. */
export function getStepPrompt(state: PacingState): string | null {
  switch (state.phase) {
    case "label":
      return "Now take a photo of the nutrition label, or skip it.";
    case "unreadable":
      return "I couldn't read that label. Retake the photo, or skip it.";
    case "front":
      return state.retry
        ? "I couldn't take that photo. Try again, or skip it."
        : "Optional: take a photo of the front of the pack so I can name it and check its allergy statement, or skip it.";
    case "arming":
    case "hunting":
    case "tracking":
    case "scanning":
    case "found":
    case "reading":
    case "labelFound":
    case "frontShot":
    case "done":
      return null;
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
