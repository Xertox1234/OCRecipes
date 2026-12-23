import React, { type ComponentProps, type RefObject } from "react";
import {
  StyleSheet,
  View,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import {
  GestureDetector,
  useSimultaneousGestures,
} from "react-native-gesture-handler";
import {
  Camera,
  type CameraDevice,
  type CameraRef as VisionCameraRef,
} from "react-native-vision-camera";
import { useAccessibility } from "@/hooks/useAccessibility";
import { useCameraFocusAndZoom } from "../hooks/useCameraFocusAndZoom";
import { FocusRing } from "./FocusRing";
import { ZoomLabel } from "./ZoomLabel";

interface CameraShellProps {
  /** The wrapper's handle on the `<Camera>` (it converts barcode boxes). */
  cameraRef: RefObject<VisionCameraRef | null>;
  onLayout?: (event: LayoutChangeEvent) => void;
  device: CameraDevice;
  isActive: boolean;
  outputs: ComponentProps<typeof Camera>["outputs"];
  enableTorch: boolean;
  style?: StyleProp<ViewStyle>;
  /** `<Camera>` session callbacks from `useCameraSessionReporting`. */
  sessionReporting: Pick<
    ComponentProps<typeof Camera>,
    "onError" | "onInterruptionStarted" | "onInterruptionEnded"
  >;
}

/**
 * The render shell both platform CameraViews share: the tap-to-focus /
 * pinch-to-zoom gesture surface, the `<Camera>`, and its focus ring and zoom
 * label. Only the scanner output (and what feeds it) differs per platform, so
 * it arrives in `outputs`. Rendered only once a device exists, so the hooks
 * here never run on the no-camera fallback path.
 */
export function CameraShell({
  cameraRef,
  onLayout,
  device,
  isActive,
  outputs,
  enableTorch,
  style,
  sessionReporting,
}: CameraShellProps) {
  const { reducedMotion } = useAccessibility();
  const { focusPoint, zoomLabel, tapGesture, pinchGesture } =
    useCameraFocusAndZoom({ cameraRef, device });
  const composedGesture = useSimultaneousGestures(tapGesture, pinchGesture);

  return (
    <GestureDetector gesture={composedGesture}>
      <View style={[StyleSheet.absoluteFill, style]} onLayout={onLayout}>
        <Camera
          ref={cameraRef}
          style={StyleSheet.absoluteFill}
          device={device}
          isActive={isActive}
          outputs={outputs}
          // Declarative torch (v5) — the framework re-applies it when the
          // session restarts (isActive false→true), unlike an imperative
          // setTorchMode effect which left the hardware torch off on resume.
          // undefined skips the lib's torch updater entirely — setTorchMode
          // throws on torch-less devices and the lib doesn't catch it.
          torchMode={device.hasTorch ? (enableTorch ? "on" : "off") : undefined}
          {...sessionReporting}
        />
        <FocusRing point={focusPoint} reducedMotion={reducedMotion} />
        <ZoomLabel label={zoomLabel} />
      </View>
    </GestureDetector>
  );
}
