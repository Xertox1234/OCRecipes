import React, { useEffect, useMemo, useState } from "react";
import { StyleSheet, View, type LayoutChangeEvent } from "react-native";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";

import { ThemedText } from "@/components/ThemedText";
import { useTheme } from "@/hooks/useTheme";
import { FontFamily, Spacing } from "@/constants/theme";
import { kitAnimate, useKitMotion } from "./motion";
import { useKitHaptics } from "./useKitHaptics";
import { rulerTicks, stepBy, valueFromRulerDrag } from "./input-utils";

const MAJOR_LABEL_WIDTH = 48;

interface PortionRulerProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  /** Every Nth tick is long and labelled. */
  majorEvery: number;
  onChange: (next: number) => void;
  /** Shown and spoken value, e.g. (v) => `${v} cups`. */
  format?: (value: number) => string;
  /** Label under a major tick; defaults to the number. */
  formatMajor?: (value: number) => string;
  tickGap?: number;
}

/**
 * A ruler that slides under a fixed needle: drag it to set a portion. It
 * follows the finger smoothly, ticks a detent haptic at each mark and
 * settles onto the nearest mark when let go. One adjustable control for
 * screen readers.
 */
export function PortionRuler({
  label,
  value,
  min,
  max,
  step,
  majorEvery,
  onChange,
  format = String,
  formatMajor = String,
  tickGap = 12,
}: PortionRulerProps) {
  const { theme } = useTheme();
  const { reducedMotion } = useKitMotion();
  const haptic = useKitHaptics();
  const ticks = useMemo(
    () => rulerTicks(min, max, step, majorEvery),
    [min, max, step, majorEvery],
  );
  const [width, setWidth] = useState(0);
  // Continuous value under the needle (unsnapped while dragging).
  const shown = useSharedValue(value);
  const start = useSharedValue(value);
  // translationX already includes the activation slop; measure from here.
  const startX = useSharedValue(0);
  const last = useSharedValue(value);
  const dragging = useSharedValue(false);

  useEffect(() => {
    // While dragging, the gesture owns `last` and `shown`.
    if (dragging.get()) return;
    last.set(value);
    shown.set(kitAnimate(value, "settle", reducedMotion));
  }, [value, reducedMotion, shown, last, dragging]);

  const report = (next: number) => {
    haptic("detent");
    onChange(next);
  };

  const pan = usePanGesture({
    activeOffsetX: [-4, 4],
    failOffsetY: [-12, 12],
    onActivate: (e) => {
      dragging.set(true);
      start.set(shown.get());
      startX.set(e.translationX);
    },
    onUpdate: (e) => {
      const dx = e.translationX - startX.get();
      // `raw` follows the finger; the value reported is snapped to a mark.
      const raw = start.get() - (dx / tickGap) * step;
      shown.set(Math.min(Math.max(raw, min), max));
      const next = valueFromRulerDrag(start.get(), dx, tickGap, min, max, step);
      if (next !== last.get()) {
        last.set(next);
        scheduleOnRN(report, next);
      }
    },
    onFinalize: () => {
      dragging.set(false);
      shown.set(kitAnimate(last.get(), "settle", reducedMotion));
    },
  });

  const rulerStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: width / 2 - ((shown.get() - min) / step) * tickGap },
    ],
  }));

  const onLayout = (e: LayoutChangeEvent) =>
    setWidth(e.nativeEvent.layout.width);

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
        <ThemedText type="h4" style={styles.value}>
          {format(value)}
        </ThemedText>
      </View>
      <GestureDetector gesture={pan}>
        <View
          onLayout={onLayout}
          style={[styles.window, { backgroundColor: theme.surface }]}
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel={label}
          accessibilityValue={{ min, max, now: value, text: format(value) }}
          accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
          onAccessibilityAction={(e) =>
            nudge(e.nativeEvent.actionName === "increment" ? 1 : -1)
          }
        >
          <Animated.View style={[styles.ruler, rulerStyle]}>
            {ticks.map((t, i) => (
              <View
                key={t.value}
                style={[
                  styles.tickSlot,
                  { left: i * tickGap - tickGap / 2, width: tickGap },
                ]}
              >
                <View
                  style={[
                    styles.tick,
                    {
                      height: t.major ? 22 : 12,
                      backgroundColor: t.major ? theme.text : theme.border,
                    },
                  ]}
                />
                {t.major ? (
                  <ThemedText
                    type="caption"
                    numberOfLines={1}
                    style={[
                      styles.major,
                      {
                        color: theme.textSecondary,
                        left: (tickGap - MAJOR_LABEL_WIDTH) / 2,
                      },
                    ]}
                  >
                    {formatMajor(t.value)}
                  </ThemedText>
                ) : null}
              </View>
            ))}
          </Animated.View>
          <View
            pointerEvents="none"
            style={[styles.needle, { backgroundColor: theme.control }]}
          />
        </View>
      </GestureDetector>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: Spacing.xs },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "baseline",
  },
  value: { fontFamily: FontFamily.semiBold },
  window: { height: 56, borderRadius: 10, overflow: "hidden" },
  ruler: { position: "absolute", left: 0, top: 6, bottom: 0 },
  tickSlot: { position: "absolute", alignItems: "center" },
  tick: { width: 2, borderRadius: 1 },
  major: {
    position: "absolute",
    top: 24,
    width: MAJOR_LABEL_WIDTH,
    textAlign: "center",
  },
  needle: {
    position: "absolute",
    left: "50%",
    marginLeft: -1.5,
    top: 0,
    bottom: 0,
    width: 3,
    borderRadius: 1.5,
  },
});
