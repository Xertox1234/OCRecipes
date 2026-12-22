// client/camera/components/ScanReticle-utils.ts
import type { ScanPhase } from "../types/scan-phase";
import {
  BARCODE_RETICLE,
  getHugTarget,
  isPlaced,
} from "../utils/barcode-framing";

export { BARCODE_RETICLE };
export const LABEL_RETICLE = { width: 200, height: 270 } as const;
export type FrameShape = "barcode" | "label" | "front" | "photo";

// Step-shaped reticle frames: each guided step frames what it asks for.
export const FRAME_SIZES: Record<
  FrameShape,
  { width: number; height: number }
> = {
  barcode: BARCODE_RETICLE,
  label: LABEL_RETICLE,
  front: { width: 240, height: 260 },
  photo: { width: 280, height: 300 },
};

// Frames the Coach's scanner holds a code for (coach-barcode-pacing-utils).
export const LOCK_THRESHOLD_FRAMES = 7;
// Confidence colour stops (white → amber → green) — semantic design values,
// cannot use theme in a worklet. Shared by every barcode viewfinder.
export const CONFIDENCE_COLORS = ["#FFFFFF", "#f59e0b", "#22c55e"] as const; // hardcoded — live-camera overlay, not theme-able

export interface ReticleTarget {
  cx: number;
  cy: number;
  width: number;
  height: number;
}

export function getReticleTarget(
  phase: ScanPhase,
  screenWidth: number,
  screenHeight: number,
  shape?: FrameShape,
): ReticleTarget {
  const center = { cx: screenWidth / 2, cy: screenHeight / 2 };
  // The frame closes on the code while it is held and stays on it once it is
  // found, so what was scanned is plain to see. A code with no box (typed in)
  // leaves the frame at rest.
  if (
    (phase.type === "BARCODE_TRACKING" || phase.type === "BARCODE_LOCKED") &&
    isPlaced(phase.bounds)
  ) {
    return getHugTarget(phase.bounds);
  }
  if (shape) return { ...center, ...FRAME_SIZES[shape] };
  switch (phase.type) {
    case "BARCODE_LOCKED":
    case "LABEL_PROMPTED":
    case "STEP2_REVIEWING":
    case "STEP2_CONFIRMED":
    case "STEP3_REVIEWING":
      return { ...center, ...LABEL_RETICLE };
    // Every other phase — including the smart-scan phases, which render their
    // own overlays, not this reticle — keeps the barcode-shaped centered
    // target. Explicit cases, not a fall-through, so a future ScanPhase
    // addition is a tsc error here.
    case "IDLE":
    case "HUNTING":
    case "BARCODE_TRACKING":
    case "SESSION_COMPLETE":
    case "CLASSIFYING":
    case "SMART_CONFIRMED":
    case "SMART_ERROR":
      return { ...center, ...BARCODE_RETICLE };
  }
}

export function getConfidenceFromPhase(phase: ScanPhase): number {
  switch (phase.type) {
    case "IDLE":
    case "HUNTING":
      return 0;
    case "BARCODE_TRACKING":
      return phase.progress;
    // Every phase from BARCODE_LOCKED onward is at or past a confident lock.
    // Explicit cases, not a fall-through, so a future ScanPhase addition is a
    // tsc error here.
    case "BARCODE_LOCKED":
    case "LABEL_PROMPTED":
    case "STEP2_REVIEWING":
    case "STEP2_CONFIRMED":
    case "STEP3_REVIEWING":
    case "SESSION_COMPLETE":
    case "CLASSIFYING":
    case "SMART_CONFIRMED":
    case "SMART_ERROR":
      return 1.0;
  }
}

/**
 * Confidence for a step-shaped (guided) frame: white at rest on the live
 * photo steps, green only once something is caught (a found barcode, a
 * captured photo). `getConfidenceFromPhase` keeps every post-lock phase green,
 * which read as "done" on steps still waiting for a photo.
 */
export function getShapedFrameConfidence(phase: ScanPhase): number {
  switch (phase.type) {
    case "LABEL_PROMPTED":
    case "STEP2_CONFIRMED":
      return 0;
    case "IDLE":
    case "HUNTING":
    case "BARCODE_TRACKING":
    case "BARCODE_LOCKED":
    case "STEP2_REVIEWING":
    case "STEP3_REVIEWING":
    case "SESSION_COMPLETE":
    case "CLASSIFYING":
    case "SMART_CONFIRMED":
    case "SMART_ERROR":
      return getConfidenceFromPhase(phase);
  }
}
