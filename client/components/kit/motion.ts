import { useCallback } from "react";
import {
  useReducedMotion,
  withSpring,
  withTiming,
  type AnimationCallback,
} from "react-native-reanimated";

import { resolveKitMotion, type KitSpringName } from "@/constants/kit-motion";

/**
 * Animates toward `target` with a named kit spring, or jumps there under
 * Reduce Motion. Use inside `sharedValue.set(...)`; safe on the UI thread.
 */
export function kitAnimate(
  target: number,
  name: KitSpringName,
  reducedMotion: boolean,
  done?: AnimationCallback,
): number {
  "worklet";
  const motion = resolveKitMotion(name, reducedMotion);
  return motion.kind === "spring"
    ? withSpring(target, motion.config, done)
    : withTiming(target, motion.config, done);
}

/**
 * The kit's one place that reads Reduce Motion. Parts call
 * `animate(target, "settle")` and never pick spring numbers themselves.
 */
export function useKitMotion() {
  const reducedMotion = useReducedMotion() ?? false;
  const animate = useCallback(
    (target: number, name: KitSpringName, done?: AnimationCallback) => {
      "worklet";
      return kitAnimate(target, name, reducedMotion, done);
    },
    [reducedMotion],
  );
  return { reducedMotion, animate };
}
