import type { ContentType } from "@shared/constants/classification";
import type { PhotoIntent } from "@shared/constants/preparation";
import type { PremiumFeatureKey, PremiumFeatures } from "@shared/types/premium";
import type { RootStackParamList } from "@/navigation/RootStackNavigator";
import type { PhotoAnalysisResponse } from "@/lib/photo-upload";
import { CONTENT_TYPE_LABELS } from "@/camera/utils/content-type-label";
import { logger } from "@/lib/logger";
import { resolveImageUrl } from "@/lib/query-client";
import type { ProductSummary, ScanPhase } from "@/camera/types/scan-phase";
import type { FlowView } from "@/camera/shell/barcode-flow";
import { normalizeTypedBarcode } from "@/camera/shell/manual-barcode-utils";
import type { ScanFlag } from "@shared/types/scan-flags";
import {
  pickTopSafetyFlag,
  pickTopDisplayFlag,
} from "@shared/types/scan-flags";
import type { VerificationLevel } from "@shared/types/verification";

/** Screen routing target for auto-classification results */
export type ClassificationRoute =
  | { screen: "PhotoAnalysis"; params: RootStackParamList["PhotoAnalysis"] }
  | { screen: "LabelAnalysis"; params: RootStackParamList["LabelAnalysis"] }
  | { screen: "MenuScanResult"; params: RootStackParamList["MenuScanResult"] }
  | {
      screen: "CookSessionCapture";
      params: RootStackParamList["CookSessionCapture"];
    }
  | { screen: "ReceiptCapture"; params: undefined }
  | {
      screen: "NutritionDetail";
      params: RootStackParamList["NutritionDetail"];
    };

/** Premium feature gates for content types that require subscription */
const PREMIUM_GATES: Partial<
  Record<ContentType, { feature: PremiumFeatureKey; label: string }>
> = {
  restaurant_menu: { feature: "menuScanner", label: "Menu scanning" },
  raw_ingredients: { feature: "cookAndTrack", label: "Cook & Track" },
  grocery_receipt: { feature: "receiptScanner", label: "Receipt scanning" },
  restaurant_receipt: { feature: "receiptScanner", label: "Receipt scanning" },
};

/**
 * Determine the navigation route for a given content type.
 * Returns null for non_food (should show error instead of routing).
 */
export function getRouteForContentType(
  contentType: ContentType,
  imageUri: string,
  resolvedIntent: PhotoIntent | null,
  barcode: string | null,
  localOCRText?: string,
): ClassificationRoute | null {
  switch (contentType) {
    case "prepared_meal":
      return {
        screen: "PhotoAnalysis",
        params: { imageUri, intent: resolvedIntent ?? "log" },
      };
    case "nutrition_label":
      return {
        screen: "LabelAnalysis",
        params: { imageUri },
      };
    case "restaurant_menu":
      return {
        screen: "MenuScanResult",
        params: { imageUri, localOCRText },
      };
    case "raw_ingredients":
      return {
        screen: "CookSessionCapture",
        params: { initialPhotoUri: imageUri },
      };
    case "grocery_receipt":
    case "restaurant_receipt":
      return {
        screen: "ReceiptCapture",
        params: undefined,
      };
    case "has_barcode":
      return barcode
        ? { screen: "NutritionDetail", params: { barcode } }
        : null;
    case "non_food":
      return null;
  }
}

/**
 * Route for a photo whose destination the user already picked on PhotoIntent
 * (carried through Scan as the `intent` param) — no classification needed.
 * Mirrors PhotoIntentScreen's with-photo routing.
 */
export function getRouteForPickedIntent(
  intent: PhotoIntent | "cook",
  imageUri: string,
  localOCRText?: string,
): ClassificationRoute {
  switch (intent) {
    case "cook":
      return {
        screen: "CookSessionCapture",
        params: { initialPhotoUri: imageUri },
      };
    case "label":
      return { screen: "LabelAnalysis", params: { imageUri } };
    case "menu":
      return { screen: "MenuScanResult", params: { imageUri, localOCRText } };
    case "log":
    case "identify":
    case "recipe":
    case "calories":
      return { screen: "PhotoAnalysis", params: { imageUri, intent } };
  }
}

/**
 * Compute on-device OCR text for the smart-scan menu path so MenuScanResult can
 * render an instant local skeleton while the AI analysis loads (the OCR race-swap
 * that MenuScanResultScreen performs from `localOCRText`). OCR is gated to
 * `restaurant_menu` — its only consumer — so non-menu scans never pay the
 * recognition cost. Failure is non-fatal: log and return undefined so the caller
 * navigates without a preview and the server analysis still runs (mirrors the
 * label-mode OCR handling in ScanScreen.onShutterPress).
 */
export async function resolveMenuLocalOCRText(
  contentType: ContentType,
  imageUri: string,
  recognizeText: (uri: string) => Promise<{ text: string }>,
): Promise<string | undefined> {
  if (contentType !== "restaurant_menu") return undefined;
  try {
    const result = await recognizeText(imageUri);
    return result.text || undefined;
  } catch (err) {
    logger.error(
      "[ScanScreen smart menu OCR] recognition failed; navigating without preview",
      err,
    );
    return undefined;
  }
}

/** A side effect the smart-scan confirm handler should perform. */
export type SmartConfirmAction =
  | { kind: "navigate"; route: ClassificationRoute }
  | { kind: "blocked"; gate: { feature: PremiumFeatureKey; label: string } } // premium gate hit
  | { kind: "unrecognized" } // content type has no destination route
  | { kind: "barcodeHandoff"; barcode: string | null } // hand to the live barcode flow; null = number unreadable
  | { kind: "abort" };

/**
 * Resolve what a smart-scan confirm tap should do: premium-gate the content type,
 * compute the menu OCR head-start, re-check liveness across the OCR await, and
 * pick the destination route. Extracted from `ScanScreen.onSmartPhotoConfirm` so
 * the gate / OCR-gating / liveness-abort / routing branches are unit-testable with
 * the OCR fn and liveness signal injected — the component keeps only the
 * synchronous re-entrancy guard and the dispatch/navigate side effects.
 *
 * `isStillLive` is read AFTER the OCR await: on-device OCR can take ~1s, during
 * which the user may leave the scan screen (blur → RESET). Returning `abort`
 * prevents navigating onto a screen they already dismissed. Gate-block and the
 * no-contentType fallback return before the await (no liveness check needed).
 */
export async function resolveSmartConfirmAction({
  classification,
  imageUri,
  features,
  recognizeText,
  isStillLive,
}: {
  classification: Pick<
    PhotoAnalysisResponse,
    "contentType" | "resolvedIntent" | "barcode"
  >;
  imageUri: string;
  features: PremiumFeatures;
  recognizeText: (uri: string) => Promise<{ text: string }>;
  isStillLive: () => boolean;
}): Promise<SmartConfirmAction> {
  const contentType = classification.contentType;
  // Barcode hand-off is never premium-gated and needs no OCR: decide it first.
  if (contentType === "has_barcode") {
    return {
      kind: "barcodeHandoff",
      barcode: normalizeTypedBarcode(classification.barcode ?? ""),
    };
  }
  if (!contentType) {
    return {
      kind: "navigate",
      route: {
        screen: "PhotoAnalysis",
        params: { imageUri, intent: classification.resolvedIntent ?? "log" },
      },
    };
  }
  const gate = getPremiumGate(contentType);
  if (gate && !features[gate.feature]) {
    return { kind: "blocked", gate };
  }
  const localOCRText = await resolveMenuLocalOCRText(
    contentType,
    imageUri,
    recognizeText,
  );
  if (!isStillLive()) return { kind: "abort" };
  const route = getRouteForContentType(
    contentType,
    imageUri,
    classification.resolvedIntent ?? null,
    classification.barcode ?? null,
    localOCRText,
  );
  return route ? { kind: "navigate", route } : { kind: "unrecognized" };
}

/** Get a user-friendly confirmation message for a content type */
export function getConfirmationMessage(contentType: ContentType): string {
  const label = CONTENT_TYPE_LABELS[contentType];
  return `This looks like a ${label.toLowerCase()}. Is that right?`;
}

/** Check if a content type requires a premium subscription */
export function getPremiumGate(
  contentType: ContentType,
): { feature: PremiumFeatureKey; label: string } | null {
  return PREMIUM_GATES[contentType] ?? null;
}

/** Barcode hold state read from `scanPhaseRef`, not the render closure. */
export type BarcodeTrackingState =
  | { status: "idle" }
  | { status: "tracking"; barcode: string; startedAt: number };

export type BarcodeTrackingDecision =
  | { action: "start" }
  | { action: "update"; progress: number }
  | { action: "lock" };

/**
 * How long a barcode stays in the frame before it locks: time for the frame
 * to close on it (about 300 ms) and for that to be seen. Milliseconds, not
 * camera frames, so a fast camera does not lock sooner.
 */
export const BARCODE_HOLD_MS = 800;
/**
 * The hold for a code whose place on screen is not known. Long, since it
 * cannot be shown to be in the frame, but not endless: a phone that never
 * reports a usable box can still scan.
 */
export const UNPLACED_BARCODE_HOLD_MS = 2500;
/** No read of the held code for this long: it left, and the hold is over. */
export const BARCODE_LOST_MS = 500;
/**
 * The same for a code last seen too big for the frame. Longer, since held any
 * closer it blurs or runs off the picture and cannot be read, and that is when
 * "Move back a little" is needed most.
 */
export const TOO_BIG_LOST_MS = 3000;

/**
 * Decide what a read of a framed barcode does to the hold: start it on a new
 * code, carry it on, or lock once the code has been held long enough. Pure so
 * the timing is unit-testable without a camera.
 */
export function evaluateBarcodeDetection(
  tracking: BarcodeTrackingState,
  scannedBarcode: string,
  now: number,
  holdMs: number = BARCODE_HOLD_MS,
): BarcodeTrackingDecision {
  if (tracking.status === "idle" || scannedBarcode !== tracking.barcode) {
    return { action: "start" };
  }
  const held = now - tracking.startedAt;
  if (held >= holdMs) return { action: "lock" };
  return { action: "update", progress: Math.max(0, held / holdMs) };
}

/**
 * Map a `GET /api/nutrition/barcode/:barcode` response into the `ProductSummary`
 * the scan chip renders.
 *
 * Extracted from ScanScreen's `fetchProductInfo` so the mapping is unit-testable
 * — in particular so the `verificationLevel` pass-through has a regression test.
 * That field was silently dropped before, which is why step 1 could not tell a
 * verified product from an unverified one.
 *
 * The flag helpers must stay the SHARED ones (`pickTopSafetyFlag` /
 * `pickTopDisplayFlag`) rather than being re-derived here — a prior refactor
 * updated one call site only and desynced two display surfaces.
 */
export function buildProductSummary(
  data: {
    productName?: string;
    brandName?: string;
    imageUrl?: string;
    verificationLevel?: VerificationLevel;
  },
  flags: ScanFlag[],
): ProductSummary {
  return {
    name: data.productName ?? "Unknown product",
    brand: data.brandName ?? undefined,
    // Our photo proxy path is relative (privacy audit M1).
    imageUri: resolveImageUrl(data.imageUrl) ?? undefined,
    safetyFlag: pickTopSafetyFlag(flags),
    topFlag: pickTopDisplayFlag(flags),
    verificationLevel: data.verificationLevel,
  };
}

/** What a shutter press should do in a given phase. */
export type CapturePlan = {
  /** Take a photo at all. `false` means the shutter press is a deliberate no-op. */
  capture: boolean;
  /**
   * Run on-device OCR and pass the result to `STEP_PHOTO_CAPTURED`.
   *
   * Scoped to the STEP2 nutrition-panel dispatch ONLY — it is not "does this
   * phase ever OCR". `HUNTING` runs its own recognition for the label-mode and
   * smart-menu previews (into `localOCRText`), which is a different payload on
   * a different route.
   */
  runStepOcr: boolean;
  /**
   * Which capture route this phase's press takes (one small capture function
   * per route in `ScanScreen`).
   *
   * `HUNTING` splits by the screen's capture mode (see `CaptureMode`):
   *
   * - `"frontLabel"` — front-label mode with a verify barcode: hand the photo
   *   to `FrontLabelConfirm`.
   * - `"label"` — label mode: hand the photo to `LabelAnalysis`.
   * - `"smart"` — everything else in `HUNTING`: picked-intent routing or
   *   upload for classification; never dispatches `STEP_PHOTO_CAPTURED`.
   *
   * `"step"` — the STEP2/STEP3 branch: haptic + flash, then dispatches
   *   `STEP_PHOTO_CAPTURED` (with OCR text iff `runStepOcr`).
   *
   * Required (not derived from `runStepOcr`) so a future phase that reuses an
   * existing `{ capture, runStepOcr }` pair must still pick a route
   * explicitly — this is what lets `getCapturePlan`'s exhaustive switch own
   * routing instead of hand-written `phase.type === "HUNTING"` / mode checks
   * in `ScanScreen.onShutterPress`. Meaningless when `capture` is `false` —
   * that branch returns before reading it.
   */
  route: "frontLabel" | "label" | "smart" | "step";
};

/**
 * The route-param flags that pick `HUNTING`'s capture route. All optional:
 * omitted means the plain smart-scan screen.
 */
export type CaptureMode = {
  isFrontLabelMode?: boolean;
  isLabelMode?: boolean;
  /** `verifyBarcode` route param is present. */
  hasVerifyBarcode?: boolean;
  /**
   * An `intent` route param is present (the generic photo flow). Raw presence,
   * the same test as `getScanFlow`: an unknown intent still opens the generic
   * flow, so its shutter must still capture.
   */
  hasIntent?: boolean;
  /** `mode: "smart"` — the one-photo snap-anything camera. */
  isSmartMode?: boolean;
};

/**
 * Which camera a `Scan` route opens. A known `mode` ("label" /
 * "front-label" / "smart") or any `intent` is the generic one-photo flow; everything
 * else is the guided barcode flow (Barcode · Nutrition · Front), with or
 * without `returnAfterLog` / `verifyBarcode`. An unknown or null `mode`
 * (CoachChat casts model params) falls back to the barcode flow: as a generic
 * flow it would neither scan barcodes nor capture.
 */
export function getScanFlow(
  params: RootStackParamList["Scan"],
): "barcode" | "generic" {
  const mode: unknown = params?.mode;
  const knownMode =
    mode === "label" || mode === "front-label" || mode === "smart";
  return knownMode || params?.intent !== undefined ? "generic" : "barcode";
}

const GENERIC_INTENT_TITLES = new Map<unknown, string>([
  ["log", "Photo food log"],
  ["menu", "Menu"],
  ["label", "Nutrition label"],
  ["cook", "Cook & Track"],
  ["identify", "Identify food"],
  ["recipe", "Find recipes"],
  ["calories", "Calorie check"],
]);

/**
 * The generic one-photo flow's view: a title pill, one frame and a shutter,
 * with no tabs, Skip or example card (stage 2 adds those per flow). `mode`
 * picks the frame and hint; otherwise the intent names the flow.
 */
export function getGenericFlowView(
  params: RootStackParamList["Scan"],
): FlowView & { title: string } {
  const base = {
    tabs: [],
    showShutter: true,
    showSkip: false,
    exampleKey: null,
  };
  if (params?.mode === "label") {
    return {
      ...base,
      title: "Nutrition label",
      frame: "label",
      hint: "Fit the whole panel in the frame",
    };
  }
  if (params?.mode === "front-label") {
    return {
      ...base,
      title: "Package front",
      frame: "front",
      hint: "Fit the front of the package in the frame",
    };
  }
  if (params?.mode === "smart") {
    return {
      ...base,
      title: "Snap anything",
      frame: "photo",
      hint: "A meal, a label, a menu or a receipt — fit it in the frame",
    };
  }
  // The intent is untrusted at runtime (see ScanScreen's isScanIntent).
  const title = GENERIC_INTENT_TITLES.get(params?.intent) ?? "Photo";
  return { ...base, title, frame: "photo", hint: "" };
}

/** `HUNTING` captures by tap only outside the barcode flow's step 1. */
function huntingCaptures(mode: CaptureMode): boolean {
  return !!(
    mode.isLabelMode ||
    mode.isFrontLabelMode ||
    mode.hasIntent ||
    mode.isSmartMode
  );
}

/**
 * Decide whether a shutter press captures in this phase, and whether that
 * capture carries recognised label text.
 *
 * ONE decision for three call sites that each kept their own phase list:
 * `onShutterPress`'s entry guard, its OCR branch, and `shutterArmed`. Those
 * lists diverged twice on this branch, and the second divergence shipped
 * `LABEL_PROMPTED` as a terminal dead-end — the reducer accepted
 * `STEP_PHOTO_CAPTURED` from it while the guard silently dropped the tap, so
 * the flow's new primary button did nothing and the barcode-only escape hatch
 * had already unmounted with the chip.
 *
 * The switch is deliberately exhaustive with NO `default` clause: that is what
 * makes a newly added `ScanPhase` a compile error here instead of a phase the
 * capture gate silently ignores. Do not add a fall-through — it would recreate
 * the bug class in a new location.
 */
export function getCapturePlan(
  phase: ScanPhase,
  mode: CaptureMode = {},
): CapturePlan {
  switch (phase.type) {
    // Label mode / front-label mode / an intent. Captures, but its
    // recognition goes to `localOCRText` / the next screen, not
    // `STEP_PHOTO_CAPTURED`. Front-label WITHOUT a verify barcode falls through
    // to "smart" (as before — label mode is a different `mode` value). With
    // none of them this is the barcode flow's step 1, which scans by itself:
    // no capture.
    case "HUNTING":
      return {
        capture: huntingCaptures(mode),
        runStepOcr: false,
        route:
          mode.isFrontLabelMode && mode.hasVerifyBarcode
            ? "frontLabel"
            : mode.isLabelMode
              ? "label"
              : "smart",
      };
    // BARCODE_LOCKED is retained alongside LABEL_PROMPTED so a capture taken
    // before the chip's primary button is pressed still completes step 2 rather
    // than being dropped — same rationale as the reducer's branch.
    case "BARCODE_LOCKED":
    case "LABEL_PROMPTED":
      return { capture: true, runStepOcr: true, route: "step" };
    // Step 3 (package front). Captured, but the front carries no nutrition
    // panel and the phase's own `ocrText` (from step 2) is what moves forward.
    case "STEP2_CONFIRMED":
      return { capture: true, runStepOcr: false, route: "step" };
    case "IDLE":
    case "BARCODE_TRACKING":
    case "STEP2_REVIEWING":
    case "STEP3_REVIEWING":
    case "SESSION_COMPLETE":
    case "CLASSIFYING":
    case "SMART_CONFIRMED":
    case "SMART_ERROR":
      return { capture: false, runStepOcr: false, route: "step" };
  }
}

/**
 * Why a shutter press does nothing in this phase, or `null` when it captures.
 *
 * The shutter's armed state was mirrored ONLY visually (a yellow border/glow),
 * so a screen-reader user heard an active-sounding "Take photo" button and got
 * silence on activation — indistinguishable from a broken control, and the
 * literal report that opened
 * `todos/P1-2026-08-07-scan-flow-unreachable-with-voiceover.md` ("does not
 * activate when touched like other elements").
 *
 * Keyed on the SAME `ScanPhase` as `getCapturePlan` and asserted against it in
 * tests, so the spoken explanation cannot drift from what a press actually
 * does. That drift is not hypothetical: it is how `LABEL_PROMPTED` shipped as
 * a terminal dead-end (see `getCapturePlan`'s docstring). Exhaustive with NO
 * `default` clause for the same reason — a new `ScanPhase` must fail `tsc`
 * here rather than silently announcing nothing.
 */
export function getShutterBlockedReason(
  phase: ScanPhase,
  mode: CaptureMode = {},
): string | null {
  switch (phase.type) {
    // The barcode flow's step 1 scans by itself (see getCapturePlan).
    case "HUNTING":
      return huntingCaptures(mode)
        ? null
        : "Scanning the barcode automatically. No photo needed.";
    case "BARCODE_LOCKED":
    case "LABEL_PROMPTED":
    case "STEP2_CONFIRMED":
      return null;
    // The natural posture when testing the barcode flow, and the phase the
    // original report was almost certainly taken in: a barcode is in frame and
    // the scan is running itself, so the shutter is dead BY DESIGN.
    case "BARCODE_TRACKING":
      return "Scanning the barcode automatically. No photo needed.";
    case "IDLE":
      return "Camera is still starting.";
    case "STEP2_REVIEWING":
    case "STEP3_REVIEWING":
      return "Reviewing your photo. Confirm or retake it first.";
    case "CLASSIFYING":
      return "Still working on the photo you just took.";
    case "SMART_CONFIRMED":
      return "Confirm or retake the photo you just took.";
    case "SMART_ERROR":
      // No spatial reference ("the card below"): a linear-navigating
      // screen-reader user may not have reached the error card yet.
      return "That photo could not be read. Find the retake button to try again.";
    case "SESSION_COMPLETE":
      return "Scan complete.";
  }
}

type NutritionDetailParams = RootStackParamList["NutritionDetail"] & {
  barcode: string;
};

/**
 * Build the `NutritionDetail` route params from a completed scan session.
 *
 * Passes the WHOLE payload rather than cherry-picking fields. The previous
 * navigate sent only `{ barcode, ocrText }`, so the nutrition-panel and
 * package-front photos the user deliberately captured were discarded at the
 * navigation boundary — steps 2 and 3 produced artifacts nothing consumed.
 *
 * Keys are omitted rather than set to `undefined` so the three-valued `ocrText`
 * contract survives: absent = no label step ran, `null` = captured but
 * unreadable, string = readable.
 *
 * The shape is DERIVED from the route params, not hand-written. A hand-written
 * subset defeats the point of the helper: because the type is declared rather
 * than inferred from a fresh literal, TypeScript's excess-property check never
 * fires at the `navigation.navigate(...)` call site, so renaming e.g.
 * `frontImageUri` in `RootStackParamList` would leave this compiling while
 * silently dropping the field — the exact failure this helper exists to
 * prevent. Both annotations (return type AND the local accumulator) must stay
 * derived, or the object literal is still checked against a stale hand-written
 * type. `RootStackParamList["NutritionDetail"]` is a discriminated union of
 * the two entry modes, and `barcode` is `?: never` (not merely absent) on the
 * imageUri arm — intersecting with `{ barcode: string }` selects the barcode
 * arm of that union rather than narrowing an independent optional, which is
 * what makes `barcode` required here for a completed barcode session.
 */
export function buildNutritionDetailParams(
  phase: Extract<ScanPhase, { type: "SESSION_COMPLETE" }>,
): NutritionDetailParams {
  const params: NutritionDetailParams = { barcode: phase.barcode };

  if ("ocrText" in phase && phase.ocrText !== undefined) {
    params.ocrText = phase.ocrText;
  }
  if (phase.nutritionImageUri !== undefined) {
    params.nutritionImageUri = phase.nutritionImageUri;
  }
  if (phase.frontImageUri !== undefined) {
    params.frontImageUri = phase.frontImageUri;
  }
  return params;
}
