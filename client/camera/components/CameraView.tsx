import React, {
  forwardRef,
  useRef,
  useCallback,
  useLayoutEffect,
  useMemo,
} from "react";
import { Dimensions, type LayoutChangeEvent } from "react-native";
import {
  useCameraDevice,
  usePhotoOutput,
  type CameraOutput,
  type CameraRef as VisionCameraRef,
} from "react-native-vision-camera";
import {
  useBarcodeScannerOutput,
  type Barcode,
} from "react-native-vision-camera-barcode-scanner";
import {
  BARCODE_TYPE_MAP,
  BARCODE_TYPE_REVERSE_MAP,
  isVisionCameraBarcodeType,
  type VisionCameraBarcodeType,
} from "@shared/types/camera";
import { logger } from "@/lib/logger";
import { useCameraSessionReporting } from "../hooks/useCameraSessionReporting";
import { useTakePictureHandle } from "../hooks/useTakePictureHandle";
import { CameraUnavailable } from "./CameraUnavailable";
import { CameraShell } from "./CameraShell";
import { reportBarcodes } from "../utils/report-barcodes";
import { frameBoxToViewRect, type ViewSize } from "../utils/barcode-framing";
import type {
  CameraViewProps,
  CameraRef,
  BarcodeResult,
  ExpoBarcodeType,
} from "../types";

/**
 * Maps a 0-1 quality value to V5's qualityPrioritization option.
 */
function mapQualityPrioritization(
  quality: number | undefined,
): "speed" | "balanced" | "quality" {
  if (quality === undefined) return "balanced";
  if (quality > 0.7) return "quality";
  if (quality > 0.3) return "balanced";
  return "speed";
}

// CameraX start-up race: a control call (torch/focus/zoom) issued while the
// session is not yet active. Matched on class name or message text.
function isBenignCameraCancel(error: unknown): boolean {
  const text = error instanceof Error ? `${error.name} ${error.message}` : "";
  return /OperationCanceledException|Camera is not active/i.test(text);
}

/** Format for the scanner the barcode hook builds but CameraView never attaches.
 *  react-native-vision-camera-barcode-scanner 5.2.3 has no skip option and
 *  throws on an empty list; drop this if a later version handles either. */
const UNATTACHED_SCANNER_TYPES: ExpoBarcodeType[] = ["qr"];

function mapBarcodeTypes(
  expoTypes: ExpoBarcodeType[],
): VisionCameraBarcodeType[] {
  return expoTypes.map((type) => BARCODE_TYPE_MAP[type]);
}

function mapBarcodeToResult(
  barcode: Barcode,
  output: CameraOutput | null,
  view: ViewSize,
): BarcodeResult | null {
  if (!isVisionCameraBarcodeType(barcode.format)) return null;
  const expoType = BARCODE_TYPE_REVERSE_MAP[barcode.format];
  if (!expoType) return null;
  // Read per frame: the size is known once the session runs, and the
  // orientation follows how the phone is held.
  const viewBounds =
    output && barcode.boundingBox
      ? frameBoxToViewRect(
          barcode.boundingBox,
          output.currentResolution,
          output.outputOrientation,
          view,
        )
      : undefined;
  return {
    data: barcode.rawValue ?? "",
    type: expoType,
    bounds: barcode.boundingBox
      ? {
          x: barcode.boundingBox.left,
          y: barcode.boundingBox.top,
          width: barcode.boundingBox.right - barcode.boundingBox.left,
          height: barcode.boundingBox.bottom - barcode.boundingBox.top,
        }
      : undefined,
    ...(viewBounds && { viewBounds }),
  };
}

/**
 * Camera component using react-native-vision-camera V5.
 * Provides barcode scanning (via useBarcodeScannerOutput) and photo capture.
 */
export const CameraView = forwardRef<CameraRef, CameraViewProps>(
  (
    {
      barcodeTypes,
      onBarcodeScanned,
      onBarcodesScanned,
      enableTorch = false,
      facing = "back",
      isActive = true,
      photoQuality,
      style,
    },
    ref,
  ) => {
    const device = useCameraDevice(facing);
    const visionCameraRef = useRef<VisionCameraRef>(null);
    const scannerOutputRef = useRef<CameraOutput | null>(null);
    // The preview's size; the window until it is laid out (it fills it).
    const viewSizeRef = useRef<ViewSize>(Dimensions.get("window"));
    const handleLayout = useCallback((event: LayoutChangeEvent) => {
      const { width, height } = event.nativeEvent.layout;
      viewSizeRef.current = { width, height };
    }, []);

    const scannerErrorReportedRef = useRef(false);
    // Camera error + interruption reporting, shared with CameraView.ios.tsx;
    // a CameraX control-call cancel is warned about, not reported.
    const sessionReporting = useCameraSessionReporting({
      isBenignError: isBenignCameraCancel,
    });

    const photoOutput = usePhotoOutput({
      qualityPrioritization: mapQualityPrioritization(photoQuality),
      quality: photoQuality ?? 0.85,
    });

    const handleBarcodeScanned = useCallback(
      (barcodes: Barcode[]) => {
        if (!onBarcodeScanned && !onBarcodesScanned) return;
        const results: BarcodeResult[] = [];
        for (const barcode of barcodes) {
          const result = mapBarcodeToResult(
            barcode,
            scannerOutputRef.current,
            viewSizeRef.current,
          );
          if (result) results.push(result);
        }
        reportBarcodes(results, { onBarcodeScanned, onBarcodesScanned });
      },
      [onBarcodeScanned, onBarcodesScanned],
    );

    // `barcodeTypes` is a fresh array from the caller every render even when its
    // contents are unchanged. useBarcodeScannerOutput's own useMemo keys on
    // `barcodeFormats` identity to decide whether to recreate the native
    // barcode-scanner output — key this on content, not identity, or every
    // ScanScreen re-render (i.e. every barcode frame processed) tears down and
    // rebuilds the native output.
    //
    // The hook builds the native ML Kit scanner during render even when the
    // output is left out of `outputs` below, and an empty format list throws
    // ("Target barcodeFormats cannot be empty!") — a Render Error for the whole
    // scan screen in label / front-label mode. Hand it a placeholder format
    // then; that scanner is never attached, so it never scans or calls back.
    const barcodeTypesKey = barcodeTypes.join(",");
    const barcodeFormats = useMemo(
      () =>
        mapBarcodeTypes(
          barcodeTypes.length > 0 ? barcodeTypes : UNATTACHED_SCANNER_TYPES,
        ),
      // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on barcodeTypesKey (content), not the barcodeTypes array reference
      [barcodeTypesKey],
    );
    const barcodeScannerOutput = useBarcodeScannerOutput({
      barcodeFormats,
      onBarcodeScanned: handleBarcodeScanned,
      onError: (error) => {
        if (scannerErrorReportedRef.current) return;
        scannerErrorReportedRef.current = true;
        logger.error("[CameraView] Barcode scanner error", error);
      },
    });

    // The scan callback is built before the output it reads from.
    useLayoutEffect(() => {
      scannerOutputRef.current = barcodeScannerOutput;
    }, [barcodeScannerOutput]);

    useTakePictureHandle(ref, photoOutput);

    const outputs =
      barcodeTypes.length > 0
        ? [photoOutput, barcodeScannerOutput]
        : [photoOutput];

    // No usable camera for this position (e.g. iOS Simulator) — render the
    // fallback instead of letting VisionCamera throw "no back Cameras".
    if (!device) return <CameraUnavailable />;

    return (
      <CameraShell
        cameraRef={visionCameraRef}
        onLayout={handleLayout}
        device={device}
        isActive={isActive}
        outputs={outputs}
        enableTorch={enableTorch}
        style={style}
        sessionReporting={sessionReporting}
      />
    );
  },
);

CameraView.displayName = "CameraView";
