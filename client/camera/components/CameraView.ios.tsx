import React, { forwardRef, useCallback, useMemo, useRef } from "react";
import {
  useCameraDevice,
  usePhotoOutput,
  useObjectOutput,
  isScannedCode,
  type CameraRef as VisionCameraRef,
  type ScannedObject,
  type ScannedObjectType,
} from "react-native-vision-camera";
import type { ExpoBarcodeType } from "@shared/types/camera";
import { useCameraSessionReporting } from "../hooks/useCameraSessionReporting";
import { useTakePictureHandle } from "../hooks/useTakePictureHandle";
import { CameraUnavailable } from "./CameraUnavailable";
import { CameraShell } from "./CameraShell";
import { reportBarcodes } from "../utils/report-barcodes";
import { rectFromCorners } from "../utils/barcode-framing";
import type { CameraViewProps, CameraRef, BarcodeResult } from "../types";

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

// Maps our ExpoBarcodeType strings to AVFoundation ScannedObjectType strings.
// upc_a is intentionally mapped to 'ean-13' — AVFoundation reports UPC-A barcodes
// as EAN-13 with a leading zero prepended.
const EXPO_TO_OBJECT_TYPE: Partial<Record<ExpoBarcodeType, ScannedObjectType>> =
  {
    ean13: "ean-13",
    ean8: "ean-8",
    upc_a: "ean-13",
    upc_e: "upc-e",
    code128: "code-128",
    code39: "code-39",
    code93: "code-93",
    datamatrix: "data-matrix",
    qr: "qr",
  };

// Reverse map: ScannedObjectType → ExpoBarcodeType.
// No entry for 'ean-13' → 'upc_a' because AVFoundation always reports it as 'ean-13'.
const OBJECT_TYPE_TO_EXPO: Partial<Record<ScannedObjectType, ExpoBarcodeType>> =
  {
    "ean-13": "ean13",
    "ean-8": "ean8",
    "upc-e": "upc_e",
    "code-128": "code128",
    "code-39": "code39",
    "code-93": "code93",
    "data-matrix": "datamatrix",
    qr: "qr",
  };

function mapBarcodeTypes(expoTypes: ExpoBarcodeType[]): ScannedObjectType[] {
  const seen = new Set<ScannedObjectType>();
  const result: ScannedObjectType[] = [];
  for (const expoType of expoTypes) {
    const objectType = EXPO_TO_OBJECT_TYPE[expoType];
    if (objectType && !seen.has(objectType)) {
      seen.add(objectType);
      result.push(objectType);
    }
  }
  return result;
}

/**
 * The code's place on screen. The preview does the conversion (rotation and
 * crop included), and throws until it is ready: no place is known then.
 */
function toViewBounds(
  { x, y, width, height }: ScannedObject["boundingBox"],
  camera: VisionCameraRef | null,
): BarcodeResult["viewBounds"] {
  if (!camera) return undefined;
  try {
    return rectFromCorners(
      camera.convertCameraPointToViewPoint({ x, y }),
      camera.convertCameraPointToViewPoint({ x: x + width, y: y + height }),
    );
  } catch {
    return undefined;
  }
}

function mapObjectToResult(
  obj: ScannedObject,
  camera: VisionCameraRef | null,
): BarcodeResult | null {
  if (!isScannedCode(obj)) return null;
  const expoType = OBJECT_TYPE_TO_EXPO[obj.type];
  if (!expoType) return null;
  const viewBounds = toViewBounds(obj.boundingBox, camera);
  return {
    data: obj.value ?? "",
    type: expoType,
    bounds: {
      x: obj.boundingBox.x,
      y: obj.boundingBox.y,
      width: obj.boundingBox.width,
      height: obj.boundingBox.height,
    },
    ...(viewBounds && { viewBounds }),
  };
}

/**
 * iOS-specific CameraView using useObjectOutput (AVFoundation metadata objects).
 * Avoids the react-native-vision-camera-barcode-scanner pod which crashes
 * swift-frontend 6.2 (Xcode 26 beta) with an ICE on nitrogen-generated interop.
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

    // Camera error + interruption reporting, shared with CameraView.tsx.
    const sessionReporting = useCameraSessionReporting();

    const photoOutput = usePhotoOutput({
      qualityPrioritization: mapQualityPrioritization(photoQuality),
      quality: photoQuality ?? 0.85,
    });

    const handleObjectsScanned = useCallback(
      (objects: ScannedObject[]) => {
        if (!onBarcodeScanned && !onBarcodesScanned) return;
        const results: BarcodeResult[] = [];
        for (const obj of objects) {
          const result = mapObjectToResult(obj, visionCameraRef.current);
          if (result) results.push(result);
        }
        reportBarcodes(results, { onBarcodeScanned, onBarcodesScanned });
      },
      [onBarcodeScanned, onBarcodesScanned],
    );

    // `barcodeTypes` is a fresh array from the caller every render even when its
    // contents are unchanged. useObjectOutput's own useMemo keys on `types`
    // identity to decide whether to recreate the native CameraObjectOutput
    // (an AVCaptureSession reconfigure) — key this on content, not identity,
    // or every ScanScreen re-render (i.e. every barcode frame processed) tears
    // down and rebuilds the native output.
    const barcodeTypesKey = barcodeTypes.join(",");
    const objectTypes = useMemo(
      () => mapBarcodeTypes(barcodeTypes),
      // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on barcodeTypesKey (content), not the barcodeTypes array reference
      [barcodeTypesKey],
    );
    const objectOutput = useObjectOutput({
      types: objectTypes,
      onObjectsScanned:
        barcodeTypes.length > 0 ? handleObjectsScanned : undefined,
    });

    useTakePictureHandle(ref, photoOutput);

    const outputs =
      barcodeTypes.length > 0 ? [photoOutput, objectOutput] : [photoOutput];

    // No usable camera for this position (e.g. iOS Simulator) — render the
    // fallback instead of letting VisionCamera throw "no back Cameras".
    if (!device) return <CameraUnavailable />;

    return (
      <CameraShell
        cameraRef={visionCameraRef}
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
