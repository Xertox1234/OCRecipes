import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from "react";
import {
  AccessibilityInfo,
  View,
  Text,
  StyleSheet,
  useWindowDimensions,
} from "react-native";
import * as Haptics from "expo-haptics";
import { useNavigation, useIsFocused } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";

import { CameraView, useCameraPermissions } from "@/camera";
import type { BarcodeResult, CameraRef, ExpoBarcodeType } from "@/camera";
import { recognizeTextFromPhoto } from "@/camera/utils/recognizeTextFromPhoto";
import { deleteAsync } from "expo-file-system/legacy";
import { preReadLabel, type PhoneLabelRead } from "@/lib/coach-label-pre-read";
import { useHaptics } from "@/hooks/useHaptics";
import { useAccessibility } from "@/hooks/useAccessibility";
import { CoachHint } from "@/camera/components/CoachHint";
import { getFlowCoachMessage } from "@/camera/components/CoachHint-utils";
import { ScanFlashOverlay } from "@/camera/components/ScanFlashOverlay";
import { ScanReticle } from "@/camera/components/ScanReticle";
import { getReticleTarget } from "@/camera/components/ScanReticle-utils";
import { ScanSonarRing } from "@/camera/components/ScanSonarRing";
import {
  getStepExampleKey,
  HINT_BARCODE,
  HINT_FRONT,
  HINT_LABEL,
} from "@/camera/shell/barcode-flow";
import { CameraShell } from "@/camera/shell/CameraShell";
import { ExampleCard, EXAMPLE_CONTENT } from "@/camera/shell/ExampleCard";
import { HelpSheet } from "@/camera/shell/HelpSheet";
import { ManualBarcodeSheet } from "@/camera/shell/ManualBarcodeSheet";
import {
  ShutterButton,
  SkipButton,
  TorchButton,
  TypeNumberButton,
} from "@/camera/shell/ScanControls";
import { StepTabs } from "@/camera/shell/StepTabs";
import { TipsCarousel } from "@/camera/shell/TipsCarousel";
import { useScanOnboarding } from "@/camera/shell/useScanOnboarding";
import { CameraPermissionGate } from "@/components/scan/CameraPermissionGate";
import { announceTogether } from "@/lib/announce-together";
import type { ScanExampleKey } from "@/lib/feature-tips-storage";
import {
  getRestFrameRect,
  pickBarcodeSighting,
} from "@/camera/utils/barcode-framing";
import { logger } from "@/lib/logger";
import {
  lookupCoachBarcode,
  needsFrontOfPack,
  scannedProductCode,
  settleCoachBarcode,
  type CoachBarcodeLookup,
} from "@/lib/coach-barcode-scan";
import { useAiSharing } from "@/hooks/useAiSharing";
import {
  AbsoluteFill,
  CameraColors,
  FontFamily,
  MAX_FONT_SCALE_CONSTRAINED,
} from "@/constants/theme";
import type { RootStackParamList } from "@/navigation/RootStackNavigator";
import {
  ARM_MS,
  getCoachFlowView,
  getReticleStep,
  getStepPrompt,
  INITIAL_PACING,
  labelSpoken,
  LOST_MS,
  pacingReducer,
  READ_MS,
  REVEAL_MS,
  toReticlePhase,
} from "./coach-barcode-pacing-utils";
import { TOO_BIG_LOST_MS } from "./scan-screen-utils";

type NavProp = NativeStackNavigationProp<
  RootStackParamList,
  "CoachBarcodeScan"
>;

// Product barcodes only: a QR code or a shipping label is not a food.
const PRODUCT_BARCODE_TYPES: ExpoBarcodeType[] = [
  "ean13",
  "ean8",
  "upc_a",
  "upc_e",
];

// What the help sheet says to do on each step.
const STEP_HINT: Record<ScanExampleKey, string> = {
  barcode: HINT_BARCODE,
  "barcode-nutrition": HINT_LABEL,
  "barcode-front": HINT_FRONT,
};

/**
 * Take the label photo, read it on the phone and delete it. Null when there
 * is no photo or it can't be read. Outside the component: React Compiler
 * does not lower a `finally`.
 */
async function readLabelPhoto(
  camera: CameraRef | null,
): Promise<PhoneLabelRead | null> {
  let uri: string | undefined;
  try {
    uri = (await camera?.takePicture())?.uri;
    return uri ? await preReadLabel(uri, recognizeTextFromPhoto) : null;
  } catch {
    return null;
  } finally {
    if (uri) deleteAsync(uri, { idempotent: true }).catch(() => {});
  }
}

/** Take the front-of-pack photo; null when it can't be taken. */
async function takeFrontPhoto(
  camera: CameraRef | null,
): Promise<string | null> {
  try {
    return (await camera?.takePicture())?.uri ?? null;
  } catch {
    return null;
  }
}

/**
 * Announce once the controls that appear with this step have mounted: iOS
 * does not queue announcements, so one made as focus moves can be dropped.
 */
function announceLater(message: string): () => void {
  const timer = setTimeout(
    () => AccessibilityInfo.announceForAccessibility(message),
    500,
  );
  return () => clearTimeout(timer);
}

/**
 * The live barcode scanner opened from the Coach chat. It reads one product
 * barcode, then asks for its nutrition label, and hands both back to the
 * chat (`settleCoachBarcode`); the chat sends them as one Coach turn.
 * Nothing is logged here.
 *
 * It looks and works like the main scanner (ScanScreen): the same camera
 * shell, frame, step tabs, controls, help and first-time teaching. Only the
 * flow is its own (coach-barcode-pacing-utils): each step moves on by itself,
 * with no product card to confirm, paced so the scan is seen. The label photo
 * is read on the phone and never leaves it; the user can skip it, and the
 * card then carries the product's own numbers.
 */
export default function CoachBarcodeScanScreen() {
  const navigation = useNavigation<NavProp>();
  const isFocused = useIsFocused();
  const haptics = useHaptics();
  const { reducedMotion, screenReaderEnabled } = useAccessibility();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const { permission, requestPermission } = useCameraPermissions();
  const [pacing, dispatch] = useReducer(pacingReducer, INITIAL_PACING);
  const cameraRef = useRef<CameraRef>(null);
  const granted = permission?.status === "granted";
  const [torchEnabled, setTorchEnabled] = useState(false);
  const [helpVisible, setHelpVisible] = useState(false);
  const [manualVisible, setManualVisible] = useState(false);

  const view = getCoachFlowView(pacing);
  const onboarding = useScanOnboarding({
    exampleKey: granted ? view.exampleKey : null,
    examplesEnabled: true,
  });
  const { exampleCardKey, showExample } = onboarding;
  // A teaching surface (carousel / example card) covers the camera.
  const teachingUp = onboarding.carouselVisible || exampleCardKey !== null;
  // Anything covering the camera: no barcode may lock unseen behind it.
  const scanPaused = teachingUp || helpVisible || manualVisible;

  // The viewfinder listens only once it has settled on screen.
  useEffect(() => {
    if (!granted || !isFocused) return;
    const timer = setTimeout(() => dispatch({ type: "armed" }), ARM_MS);
    return () => clearTimeout(timer);
  }, [granted, isFocused]);

  // The decoder reports a code on every frame it sees one; a gap means the
  // barcode is gone: the hold starts over, and an aim hint goes.
  const lostTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (lostTimer.current) clearTimeout(lostTimer.current);
    },
    [],
  );

  // Read at frame time: past the lock, frames are dropped before any timer.
  const phaseRef = useRef(pacing.phase);
  const pacingRef = useRef(pacing);
  // What the lookup started at the lock found; null while it is out.
  const lookupRef = useRef<CoachBarcodeLookup | null>(null);
  const { status: aiSharing } = useAiSharing();
  const aiAllowedRef = useRef(false);
  // One-shot side effects read these through refs, so a new haptics object
  // (Reduce Motion toggled mid-scan) cannot replay a haptic or a timer.
  const hapticsRef = useRef(haptics);
  const navigationRef = useRef(navigation);
  // The camera fills this full-screen modal, so the window is the preview.
  const viewSizeRef = useRef({ width: windowWidth, height: windowHeight });
  const screenReaderRef = useRef(screenReaderEnabled);
  const scanPausedRef = useRef(scanPaused);
  useLayoutEffect(() => {
    viewSizeRef.current = { width: windowWidth, height: windowHeight };
    screenReaderRef.current = screenReaderEnabled;
    scanPausedRef.current = scanPaused;
    phaseRef.current = pacing.phase;
    pacingRef.current = pacing;
    aiAllowedRef.current = aiSharing?.allowed === true;
    hapticsRef.current = haptics;
    navigationRef.current = navigation;
  });

  const onBarcodesScanned = useCallback((results: BarcodeResult[]) => {
    if (scanPausedRef.current) return;
    const p = phaseRef.current;
    if (p !== "arming" && p !== "hunting" && p !== "tracking") return;
    const held = pacingRef.current;
    const heldCode = held.phase === "tracking" ? held.code : null;
    // Product codes only, so a centred code that is not one cannot hide the
    // one beside it.
    const sighting = pickBarcodeSighting(
      results.flatMap((r) => {
        const data = scannedProductCode(r.data);
        return data === null ? [] : [{ ...r, data }];
      }),
      getRestFrameRect(viewSizeRef.current),
      heldCode,
    );
    if (!sighting) return;
    const { read, framing } = sighting;
    let lostMs = LOST_MS;
    // The user lines the barcode up in the frame first: a code seen anywhere
    // else only changes the hint. A screen reader user cannot see the frame,
    // so for them any code in view counts.
    if (
      (framing === "outside" || framing === "too-big") &&
      !screenReaderRef.current
    ) {
      // The held code may just be missing from this frame (its own timer
      // runs); only the held code itself moving out ends the hold.
      if (heldCode !== null && read.data !== heldCode) return;
      dispatch({ type: "aim", aim: framing });
      if (framing === "too-big") lostMs = TOO_BIG_LOST_MS;
    } else {
      const at = read.viewBounds;
      dispatch({
        type: "read",
        code: read.data,
        at: Date.now(),
        ...(at && { bounds: at }),
      });
    }
    if (lostTimer.current) clearTimeout(lostTimer.current);
    lostTimer.current = setTimeout(() => dispatch({ type: "lost" }), lostMs);
  }, []);

  const phase = pacing.phase;
  const code = "code" in pacing ? pacing.code : null;
  useEffect(() => {
    const haptic = hapticsRef.current;
    switch (phase) {
      case "scanning": {
        if (lostTimer.current) clearTimeout(lostTimer.current);
        haptic.impact(Haptics.ImpactFeedbackStyle.Medium);
        AccessibilityInfo.announceForAccessibility("Barcode found");
        const scanned = pacingRef.current;
        // An error, not a warning: only errors leave a release build, and a
        // phone that cannot place codes scans slowly with no other sign.
        if (scanned.phase === "scanning" && !scanned.bounds && !scanned.typed) {
          logger.error(
            "[CoachBarcodeScan] locked a barcode with no place on screen",
          );
        }
        // Looked up now, while the digits show: by the end of the label step
        // the scanner knows whether the front of the pack is needed.
        // Not looked up when the front step can't be offered (AI sharing
        // off or not yet known): its answer would steer nothing.
        lookupRef.current = null;
        if (scanned.phase === "scanning" && aiAllowedRef.current) {
          void lookupCoachBarcode(scanned.code).then((found) => {
            const now = pacingRef.current;
            if ("code" in now && now.code === scanned.code) {
              lookupRef.current = found;
            }
          });
        }
        const timer = setTimeout(() => dispatch({ type: "shown" }), READ_MS);
        return () => clearTimeout(timer);
      }
      case "found": {
        haptic.notification(Haptics.NotificationFeedbackType.Success);
        const timer = setTimeout(
          () => dispatch({ type: "revealed" }),
          REVEAL_MS,
        );
        return () => clearTimeout(timer);
      }
      case "reading": {
        AccessibilityInfo.announceForAccessibility("Reading the label");
        const timer = setTimeout(() => dispatch({ type: "shown" }), READ_MS);
        return () => clearTimeout(timer);
      }
      case "unreadable":
        haptic.notification(Haptics.NotificationFeedbackType.Warning);
        return;
      case "labelFound": {
        haptic.notification(Haptics.NotificationFeedbackType.Success);
        const found = pacingRef.current;
        AccessibilityInfo.announceForAccessibility(
          found.phase === "labelFound"
            ? `Label read. ${labelSpoken(found.label)}`
            : "Label read",
        );
        const timer = setTimeout(() => {
          // An AI model reads the front: offered only with AI sharing on,
          // and only when the barcode gives no usable name for the label.
          const shown = pacingRef.current;
          const front =
            aiAllowedRef.current &&
            shown.phase === "labelFound" &&
            needsFrontOfPack(lookupRef.current, shown.label);
          dispatch({ type: "revealed", front });
        }, REVEAL_MS);
        return () => clearTimeout(timer);
      }
      case "front": {
        const front = pacingRef.current;
        if (front.phase === "front" && front.retry) {
          haptic.notification(Haptics.NotificationFeedbackType.Warning);
        }
        return;
      }
      case "frontShot":
        AccessibilityInfo.announceForAccessibility("Taking the photo");
        return;
      case "done": {
        const done = pacingRef.current;
        if (done.phase !== "done") return;
        settleCoachBarcode({
          code: done.code,
          ...(done.label && { label: done.label }),
          ...(done.frontUri && { frontUri: done.frontUri }),
        });
        navigationRef.current.goBack();
        return;
      }
    }
  }, [phase]);

  // Asked once nothing covers the camera: a card's own words come first.
  const stepPrompt = scanPaused ? null : getStepPrompt(pacing);
  useEffect(
    () => (stepPrompt ? announceLater(stepPrompt) : undefined),
    [stepPrompt],
  );
  // The example card is silent on appear; name it for a screen reader.
  useEffect(() => {
    if (exampleCardKey) {
      announceTogether(EXAMPLE_CONTENT[exampleCardKey].title, { first: true });
    }
  }, [exampleCardKey]);

  // Seconds with nothing scanned, for the hint's next suggestion.
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const waiting = granted && phase === "hunting" && !scanPaused;
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => setElapsedSeconds((s) => s + 1), 1000);
    return () => {
      clearInterval(timer);
      setElapsedSeconds(0);
    };
  }, [waiting]);

  // The label photo is read here, on the phone, and deleted once read.
  const shooting = useRef(false);
  const onShutter = useCallback(async () => {
    const p = phaseRef.current;
    if (shooting.current || (p !== "label" && p !== "unreadable")) return;
    shooting.current = true;
    dispatch({ type: "shutter" });
    hapticsRef.current.impact(Haptics.ImpactFeedbackStyle.Light);
    const label = await readLabelPhoto(cameraRef.current);
    shooting.current = false;
    dispatch({ type: "labelRead", label });
  }, []);

  // False once the screen is gone: a photo taken after that is deleted.
  const mountedRef = useRef(true);

  // The front photo is handed to the chat, which uploads and deletes it.
  const onFrontShutter = useCallback(async () => {
    if (shooting.current || phaseRef.current !== "front") return;
    shooting.current = true;
    dispatch({ type: "shutter" });
    hapticsRef.current.impact(Haptics.ImpactFeedbackStyle.Light);
    const uri = await takeFrontPhoto(cameraRef.current);
    shooting.current = false;
    if (!mountedRef.current) {
      // Closed while the photo was taken: nothing will send it.
      if (uri) deleteAsync(uri, { idempotent: true }).catch(() => {});
      return;
    }
    dispatch({ type: "frontTaken", uri });
  }, []);

  const onSkip = useCallback(() => {
    const p = phaseRef.current;
    if (
      shooting.current ||
      (p !== "label" && p !== "unreadable" && p !== "front")
    )
      return;
    // Closed at once: a shutter tap in the same frame cannot start a photo.
    phaseRef.current = "done";
    dispatch({ type: "skip" });
  }, []);

  // A ticked tab: go back to that step.
  const onRedo = useCallback((step: "barcode" | "nutrition") => {
    const p = phaseRef.current;
    if (
      shooting.current ||
      (p !== "label" && p !== "unreadable" && p !== "front")
    )
      return;
    if (step === "nutrition" && p !== "front") return;
    // Moved at once: a shutter tap in the same frame cannot start a photo.
    phaseRef.current = "arming";
    dispatch({ type: "redo", step });
  }, []);

  const onTyped = useCallback((typed: string) => {
    setManualVisible(false);
    const product = scannedProductCode(typed);
    if (product) dispatch({ type: "typed", code: product });
  }, []);

  // However the screen goes away (close button, back gesture), the chat
  // stops waiting. A no-op after a read.
  useEffect(() => {
    // Set again on mount: a remount (Fast Refresh, StrictMode) runs the
    // cleanup first.
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      settleCoachBarcode(null);
    };
  }, []);

  // Auto-request only the re-askable state (see BatchScanScreen).
  const permissionStatus = permission?.status;
  useEffect(() => {
    if (permissionStatus === "undetermined") {
      void requestPermission();
    }
  }, [permissionStatus, requestPermission]);

  // One object per look: the reticle replays its lock pop for a new one, and
  // "found" must not pop again after "scanning".
  const reticleStep = getReticleStep(pacing);
  const bounds = "bounds" in pacing ? pacing.bounds : undefined;
  const progress = pacing.phase === "tracking" ? pacing.progress : 0;
  const reticlePhase = useMemo(
    () => toReticlePhase(reticleStep, bounds, progress),
    [reticleStep, bounds, progress],
  );

  if (!granted) {
    return (
      <CameraPermissionGate
        status={permissionStatus === "denied" ? "denied" : "undetermined"}
        onRequestPermission={() => void requestPermission()}
        onCancel={() => navigation.goBack()}
      />
    );
  }

  const seeking =
    phase === "arming" || phase === "hunting" || phase === "tracking";
  // Quiet under a teaching surface (the hint would draw over its scrim).
  let hint = teachingUp ? "" : view.hint;
  if (seeking && !teachingUp) {
    hint = getFlowCoachMessage(
      reticlePhase,
      view.hint,
      elapsedSeconds,
      "barcode",
      pacing.phase === "hunting" ? (pacing.aim ?? null) : null,
    );
  }
  let spokenNote = view.note ?? "";
  if (phase === "found" && code) spokenNote = code.split("").join(" ");
  if (pacing.phase === "labelFound") spokenNote = labelSpoken(pacing.label);

  const frontStep = phase === "front" || phase === "frontShot";
  // Controls stay mounted, disabled, while a photo is read or taken, so
  // VoiceOver focus stays.
  const busy = phase === "reading" || phase === "frontShot";
  const locking = phase === "scanning" && !reducedMotion;
  const ring = getReticleTarget(
    reticlePhase,
    windowWidth,
    windowHeight,
    view.frame,
  );
  const stepExampleKey = getStepExampleKey(view);

  let rightControl: React.ReactNode = null;
  if (view.showSkip) {
    rightControl = (
      <SkipButton
        onPress={onSkip}
        disabled={busy}
        label={frontStep ? "Skip the front of the pack" : "Skip the label"}
        hint={
          frontStep
            ? "Logs it from the label alone"
            : "Uses the product's own numbers"
        }
      />
    );
  } else if (seeking) {
    rightControl = <TypeNumberButton onPress={() => setManualVisible(true)} />;
  }

  return (
    <CameraShell
      camera={
        // accessible={false} keeps VoiceOver off the camera preview
        <View accessible={false} style={StyleSheet.absoluteFill}>
          <CameraView
            style={StyleSheet.absoluteFill}
            barcodeTypes={PRODUCT_BARCODE_TYPES}
            ref={cameraRef}
            isActive={isFocused && phase !== "done"}
            enableTorch={torchEnabled}
            onBarcodesScanned={onBarcodesScanned}
          />
        </View>
      }
      frame={
        <>
          <ScanReticle
            phase={reticlePhase}
            reducedMotion={reducedMotion}
            shape={view.frame}
          />
          {locking && (
            <ScanSonarRing cx={ring.cx} cy={ring.cy} onComplete={() => {}} />
          )}
          <ScanFlashOverlay
            triggerCount={locking || (busy && !reducedMotion) ? 1 : 0}
          />
        </>
      }
      overlay={
        exampleCardKey ? (
          <ExampleCard
            exampleKey={exampleCardKey}
            onDismiss={onboarding.onExampleDismiss}
          />
        ) : null
      }
      onClose={() => navigation.goBack()}
      title={null}
      // Not on a step that moves on by itself: the scanner would change, or
      // close, under the open sheet.
      onHelp={view.exampleKey ? () => setHelpVisible(true) : null}
      topAccessory={
        view.note && !teachingUp ? (
          <View style={styles.note} accessible accessibilityLabel={spokenNote}>
            <Text
              style={[styles.noteText, phase === "found" && styles.noteDigits]}
              maxFontSizeMultiplier={MAX_FONT_SCALE_CONSTRAINED}
            >
              {view.note}
            </Text>
          </View>
        ) : null
      }
      // Past the barcode step this screen speaks each step itself.
      hint={<CoachHint message={hint} announce={seeking} />}
      tabs={<StepTabs tabs={view.tabs} onRedo={onRedo} announce={false} />}
      left={
        <TorchButton
          enabled={torchEnabled}
          onToggle={() => setTorchEnabled((on) => !on)}
        />
      }
      shutter={
        view.showShutter ? (
          <ShutterButton
            armed={!busy}
            busy={busy}
            onPress={() => void (frontStep ? onFrontShutter() : onShutter())}
            hint={
              frontStep
                ? "The AI reads the product's name and allergy statement from it."
                : "Reads the label on your phone. The photo isn't sent."
            }
            label={
              frontStep
                ? "Take a photo of the front of the pack"
                : phase === "unreadable"
                  ? "Retake the label photo"
                  : "Take a photo of the nutrition label"
            }
          />
        ) : null
      }
      right={rightControl}
      feedHeld={phase === "scanning" || phase === "found"}
      controlsMuted={exampleCardKey !== null}
      obscured={teachingUp}
    >
      <HelpSheet
        visible={helpVisible}
        stepTitle={EXAMPLE_CONTENT[stepExampleKey].title}
        stepHint={STEP_HINT[stepExampleKey]}
        showTypeNumberTip={stepExampleKey === "barcode"}
        onShowExample={() => {
          setHelpVisible(false);
          showExample(stepExampleKey);
        }}
        onClose={() => setHelpVisible(false)}
      />
      <ManualBarcodeSheet
        visible={manualVisible}
        allowCaseCodes={false}
        onSubmit={onTyped}
        onClose={() => setManualVisible(false)}
      />
      {/* Once ever, before the first scan: over everything. */}
      {onboarding.carouselVisible ? (
        <View style={styles.carousel} accessibilityViewIsModal>
          <TipsCarousel onDone={onboarding.onCarouselDone} />
        </View>
      ) : null}
    </CameraShell>
  );
}

const styles = StyleSheet.create({
  // Above the shell's chrome (zIndex 10), as on the main scanner.
  carousel: { ...AbsoluteFill, zIndex: 20 },
  note: {
    marginHorizontal: 24,
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 16,
    backgroundColor: CameraColors.overlayMedium,
  },
  noteText: {
    color: CameraColors.text,
    fontFamily: FontFamily.medium,
    fontSize: 14,
    textAlign: "center",
  },
  noteDigits: { fontVariant: ["tabular-nums"], letterSpacing: 2 },
});
