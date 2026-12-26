import { useEffect } from "react";
import {
  Platform,
  type GestureResponderEvent,
  type ViewStyle,
} from "react-native";
import {
  useAnimatedStyle,
  useSharedValue,
  type AnimatedStyle,
} from "react-native-reanimated";

import { kitAnimate, useKitMotion } from "@/components/kit/motion";

const SUNK = 0.94;
const DIMMED = 0.7;
const MAX_TILT = 9;
const PERSPECTIVE = 500;
/** Wider than this and a button tips less, or its far end would swing. */
const FULL_TILT_WIDTH = 90;

/**
 * Degrees a button of this size tips for a thumb at (x, y) in it: the edge
 * under the thumb goes down. None at the middle, or without a size.
 */
export function pressTilt(
  x: number,
  y: number,
  width: number,
  height: number,
): { rotateX: number; rotateY: number } {
  if (!(width > 0) || !(height > 0)) return { rotateX: 0, rotateY: 0 };
  const across = Math.min(1, Math.max(0, x / width));
  const down = Math.min(1, Math.max(0, y / height));
  return {
    rotateX: (0.5 - down) * 2 * MAX_TILT,
    rotateY:
      (across - 0.5) * 2 * MAX_TILT * Math.min(1, FULL_TILT_WIDTH / width),
  };
}

/**
 * A tilt (in degrees) and a scale as one matrix that draws the same shape but
 * has no depth. iOS sorts views beside each other by depth and cuts them where
 * they cross, so with depth a tipped button slices through its neighbours.
 */
export function flatPress(
  rotateX: number,
  rotateY: number,
  scale: number,
): number[] {
  "worklet";
  const a = (rotateX * Math.PI) / 180;
  const b = (rotateY * Math.PI) / 180;
  const away = scale / PERSPECTIVE;
  return [
    ...[scale * Math.cos(b), scale * Math.sin(b) * Math.sin(a), 0],
    away * Math.sin(b) * Math.cos(a),
    ...[0, scale * Math.cos(a), 0, -away * Math.sin(a)],
    ...[0, 0, 1, 0],
    ...[0, 0, 0, 1],
  ];
}

/**
 * The kit's press: sinks and tips toward the thumb, and springs back. Under
 * Reduce Motion it only dims. Put `animatedStyle` last on an animated
 * pressable and wire both handlers. A control with an `opacity` of its own
 * (dimmed while disabled, say) passes it here too.
 */
export function usePressFeel({
  enabled = true,
  opacity = 1,
}: { enabled?: boolean; opacity?: number } = {}): {
  animatedStyle: AnimatedStyle<ViewStyle>;
  onPressIn: (e: GestureResponderEvent) => void;
  onPressOut: () => void;
} {
  const { reducedMotion } = useKitMotion();
  /** 0 at rest, 1 pressed. */
  const pressed = useSharedValue(0);
  const rotateX = useSharedValue(0);
  const rotateY = useSharedValue(0);

  const onPressIn = (e: GestureResponderEvent) => {
    if (!enabled) return;
    // From the button's own box: `locationX` counts from whatever was
    // touched, which is often the label inside it.
    const button = e.currentTarget;
    if (typeof button !== "number") {
      const { x, y, width, height } = button.getBoundingClientRect();
      const { pageX, pageY } = e.nativeEvent;
      const tilt = pressTilt(pageX - x, pageY - y, width, height);
      rotateX.set(tilt.rotateX);
      rotateY.set(tilt.rotateY);
    }
    pressed.set(kitAnimate(1, "snappy", reducedMotion));
  };

  const onPressOut = () => {
    pressed.set(kitAnimate(0, "snappy", reducedMotion));
  };

  // A button that turns off under the thumb never hears it lift.
  useEffect(() => {
    if (!enabled) pressed.set(0);
  }, [enabled, pressed]);

  // Android reads its camera from a matrix's depth, so it needs the list.
  const flat = Platform.OS === "ios";
  const animatedStyle = useAnimatedStyle(() => {
    const down = pressed.get();
    const move = reducedMotion ? 0 : down;
    const tiltX = rotateX.get() * move;
    const tiltY = rotateY.get() * move;
    const scale = 1 - (1 - SUNK) * move;
    return {
      transform: flat
        ? [{ matrix: flatPress(tiltX, tiltY, scale) }]
        : [
            { perspective: PERSPECTIVE },
            { rotateX: `${tiltX}deg` },
            { rotateY: `${tiltY}deg` },
            { scale },
          ],
      // Written at rest too: Reanimated keeps the last value of a missing key.
      ...(reducedMotion
        ? { opacity: opacity * (1 - (1 - DIMMED) * down) }
        : null),
    };
  });

  return { animatedStyle, onPressIn, onPressOut };
}
