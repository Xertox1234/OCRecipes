import React, { useEffect, useState } from "react";
import { StyleSheet, View, type LayoutChangeEvent } from "react-native";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";

import { ThemedText } from "@/components/ThemedText";
import { useTheme } from "@/hooks/useTheme";
import { Spacing } from "@/constants/theme";
import { kitAnimate, useKitMotion } from "./motion";
import { useKitHaptics } from "./useKitHaptics";
import { positionFromValue, stepBy, valueFromPosition } from "./input-utils";

const THUMB = 28;

export interface SliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (next: number) => void;
  /** Shown and spoken value, e.g. (v) => `${v} g`. */
  format?: (value: number) => string;
}

/**
 * A horizontal slider on Gesture Handler (no native module). The thumb
 * follows the finger on the UI thread; each new step ticks a detent haptic
 * and reports once. Screen readers get one adjustable control (swipe up or
 * down a step). The whole row is 44pt tall.
 */
export function Slider({
  label,
  value,
  min,
  max,
  step,
  onChange,
  format = String,
}: SliderProps) {
  const { theme } = useTheme();
  const { reducedMotion } = useKitMotion();
  const haptic = useKitHaptics();
  const [width, setWidth] = useState(0);
  const trackWidth = useSharedValue(0);
  const pos = useSharedValue(0);
  const last = useSharedValue(value);
  const dragging = useSharedValue(false);

  useEffect(() => {
    // While dragging, the gesture owns `last`: a late render with an older
    // value must not make the next step report twice.
    if (dragging.get()) return;
    last.set(value);
    pos.set(
      kitAnimate(
        positionFromValue(value, width, min, max),
        "snappy",
        reducedMotion,
      ),
    );
  }, [value, width, min, max, reducedMotion, pos, last, dragging]);

  const report = (next: number) => {
    haptic("detent");
    onChange(next);
  };

  const pan = usePanGesture({
    activeOffsetX: [-4, 4],
    failOffsetY: [-12, 12],
    onActivate: () => {
      dragging.set(true);
    },
    onUpdate: (e) => {
      const w = trackWidth.get();
      const x = Math.min(Math.max(e.x - THUMB / 2, 0), w);
      pos.set(x);
      const next = valueFromPosition(x, w, min, max, step);
      if (next !== last.get()) {
        last.set(next);
        scheduleOnRN(report, next);
      }
    },
    onFinalize: () => {
      dragging.set(false);
      pos.set(
        kitAnimate(
          positionFromValue(last.get(), trackWidth.get(), min, max),
          "snappy",
          reducedMotion,
        ),
      );
    },
  });

  const onLayout = (e: LayoutChangeEvent) => {
    const w = Math.max(e.nativeEvent.layout.width - THUMB, 0);
    trackWidth.set(w);
    // Place the thumb at once on first layout instead of sliding in from 0.
    if (!dragging.get()) pos.set(positionFromValue(value, w, min, max));
    setWidth(w);
  };

  const fillStyle = useAnimatedStyle(() => ({ width: pos.get() + THUMB / 2 }));
  const thumbStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: pos.get() }],
  }));

  const nudge = (steps: 1 | -1) => {
    const next = stepBy(value, steps, min, max, step);
    if (next !== value) report(next);
  };

  return (
    <View style={styles.wrap}>
      <View
        style={styles.header}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <ThemedText type="small" style={{ color: theme.textSecondary }}>
          {label}
        </ThemedText>
        <ThemedText type="small">{format(value)}</ThemedText>
      </View>
      <GestureDetector gesture={pan}>
        <View
          onLayout={onLayout}
          style={styles.hit}
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel={label}
          accessibilityValue={{ min, max, now: value, text: format(value) }}
          accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
          onAccessibilityAction={(e) =>
            nudge(e.nativeEvent.actionName === "increment" ? 1 : -1)
          }
        >
          <View
            style={[
              styles.track,
              {
                backgroundColor: theme.backgroundTertiary,
                borderColor: theme.textSecondary,
              },
            ]}
          >
            <Animated.View
              style={[
                styles.fill,
                { backgroundColor: theme.control },
                fillStyle,
              ]}
            />
          </View>
          <Animated.View
            style={[
              styles.thumb,
              {
                backgroundColor: theme.surface,
                borderColor: theme.textSecondary,
              },
              thumbStyle,
            ]}
          />
        </View>
      </GestureDetector>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: Spacing.xs },
  // Large text has no room for both, so the value drops to a second line.
  header: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    columnGap: Spacing.sm,
  },
  hit: { height: 44, justifyContent: "center" },
  // Outlines at 3:1 on every surface (WCAG 1.4.11); the fills alone are not.
  track: {
    height: 6,
    borderRadius: 3,
    borderWidth: 1,
    marginHorizontal: THUMB / 2,
    overflow: "hidden",
  },
  fill: { height: 4, marginLeft: -THUMB / 2 },
  thumb: {
    position: "absolute",
    left: 0,
    width: THUMB,
    height: THUMB,
    borderRadius: THUMB / 2,
    borderWidth: 2,
  },
});
