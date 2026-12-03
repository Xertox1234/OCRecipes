import { useImperativeHandle, useRef, type Ref } from "react";
import type { usePhotoOutput } from "react-native-vision-camera";

import { logger } from "@/lib/logger";
import type { CameraRef, PhotoOptions, PhotoResult } from "../types";

/**
 * The `takePicture` imperative handle both platform CameraViews expose.
 * Capture failures are reported once per mount (a hard latch, no re-arm):
 * a rare session-level failure reported for release/OTA-build visibility
 * (js-rendered-feedback-not-evidence-native-call-succeeded-2026-07-25.md),
 * not a high-frequency gesture callback where re-arming matters.
 */
export function useTakePictureHandle(
  ref: Ref<CameraRef>,
  photoOutput: ReturnType<typeof usePhotoOutput>,
) {
  const captureFailureReportedRef = useRef(false);

  useImperativeHandle(ref, () => ({
    takePicture: async (
      _options?: PhotoOptions,
    ): Promise<PhotoResult | null> => {
      try {
        const photoFile = await photoOutput.capturePhotoToFile(
          { flashMode: "off" },
          {},
        );
        return { uri: `file://${photoFile.filePath}` };
      } catch (error) {
        if (!captureFailureReportedRef.current) {
          captureFailureReportedRef.current = true;
          logger.error("[CameraView] takePicture failed", error);
        }
        return null;
      }
    },
  }));
}
