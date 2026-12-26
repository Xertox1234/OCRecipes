import React, { useEffect, useState } from "react";
import { StyleSheet, View, type LayoutChangeEvent } from "react-native";
import Animated, {
  useAnimatedProps,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  type SharedValue,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import {
  GestureDetector,
  useCompetingGestures,
  usePanGesture,
  useTapGesture,
} from "react-native-gesture-handler";
import Svg, { Path } from "react-native-svg";

import { ThemedText } from "@/components/ThemedText";
import { KIT_SPRINGS } from "@/constants/kit-motion";
import { MAX_FONT_SCALE_CONSTRAINED, Spacing } from "@/constants/theme";
import { useAccessibility } from "@/hooks/useAccessibility";
import { useTheme } from "@/hooks/useTheme";
import { positionFromValue, stepBy, valueFromPosition } from "./input-utils";
import { kitAnimate, useKitMotion } from "./motion";
import { RollingNumber } from "./RollingNumber";
import type { SliderProps } from "./Slider";
import { plainNumber, rubber, stringPaths } from "./slider-line-utils";
import { useKitHaptics } from "./useKitHaptics";

const AnimatedPath = Animated.createAnimatedComponent(Path);

const HANDLE = 30;
const HANDLE_HELD = 42;
/** Where the line starts and ends, in from each side. */
const EDGE = HANDLE / 2;
const HEIGHT = 44;
const LINE = 5;
/** The furthest the line can bend, and the handle can pass its end. */
const BEND_ROOM = 46;
const PAST_END_ROOM = 12;
/** How hard the line starts back, for each point it was bent. */
const PLUCK = -6;

const DOT = 5;
const MAX_DOTS = 13;
/** How near the handle must be to push a dot down, and how far it goes. */
const HOP_REACH = 22;
const HOP = 7;
const WORD_WIDTH = 72;
const WORD_GAP = 4;

interface StringSliderProps extends SliderProps {
  /** Once, when the finger lifts, and for each screen reader step. */
  onCommit?: (value: number) => void;
  /** Words under some of the steps ("Half"). */
  labels?: (value: number) => string | undefined;
  /** `false` for one in a group where the others have too many to draw. */
  dots?: boolean;
  /** For screen readers, where they need fuller words than fit above it. */
  accessibilityLabel?: string;
  accessibilityHint?: string;
  spoken?: (value: number) => string;
  testID?: string;
}

/**
 * A slider on a line that bends to the thumb and shivers once when it lets
 * go. Drag anywhere along it, or tap, and the handle comes to the finger. One
 * adjustable control for screen readers.
 */
export function StringSlider({
  label,
  value,
  min,
  max,
  step,
  onChange,
  onCommit,
  format = String,
  labels,
  dots = true,
  accessibilityLabel = label,
  accessibilityHint,
  spoken = format,
  testID,
}: StringSliderProps) {
  const { theme } = useTheme();
  const { reducedMotion } = useKitMotion();
  const { screenReaderEnabled } = useAccessibility();
  const haptic = useKitHaptics();
  /** The line's own length. */
  const [length, setLength] = useState(0);
  const span = useSharedValue(0);

  // Where the handle is along the line: under the finger, plus what is left
  // of the way it had to come when the finger landed somewhere else.
  const pos = useSharedValue(0);
  const lag = useSharedValue(0);
  const bend = useSharedValue(0);
  const held = useSharedValue(0);
  const startY = useSharedValue(0);
  const last = useSharedValue(value);
  const dragging = useSharedValue(false);

  useEffect(() => {
    // While dragging, the gesture owns the handle.
    if (dragging.get()) return;
    last.set(value);
    pos.set(
      kitAnimate(
        positionFromValue(value, length, min, max),
        "snappy",
        reducedMotion,
      ),
    );
  }, [value, length, min, max, reducedMotion, pos, last, dragging]);

  const report = (next: number) => {
    haptic("detent");
    onChange(next);
  };
  const commit = (next: number) => onCommit?.(next);

  /** The finger's place on the line, giving a little past either end. */
  const under = (x: number, w: number) => {
    "worklet";
    const at = x - EDGE;
    if (at < 0) return rubber(at, PAST_END_ROOM);
    return at > w ? w + rubber(at - w, PAST_END_ROOM) : at;
  };

  const pan = usePanGesture({
    // Up and down belongs to the chat until a sideways drag has begun.
    activeOffsetX: [-4, 4],
    failOffsetY: [-12, 12],
    onActivate: (e) => {
      dragging.set(true);
      const at = under(e.x, span.get());
      lag.set(pos.get() + lag.get() - at);
      lag.set(kitAnimate(0, "snappy", reducedMotion));
      pos.set(at);
      startY.set(e.translationY);
      held.set(kitAnimate(1, "snappy", reducedMotion));
    },
    onUpdate: (e) => {
      const w = span.get();
      pos.set(under(e.x, w));
      if (!reducedMotion) {
        bend.set(rubber(e.translationY - startY.get(), BEND_ROOM));
      }
      const next = valueFromPosition(e.x - EDGE, w, min, max, step);
      if (next !== last.get()) {
        last.set(next);
        scheduleOnRN(report, next);
      }
    },
    onFinalize: () => {
      if (!dragging.get()) return;
      dragging.set(false);
      held.set(kitAnimate(0, "snappy", reducedMotion));
      pos.set(
        kitAnimate(
          positionFromValue(last.get(), span.get(), min, max),
          "snappy",
          reducedMotion,
        ),
      );
      if (bend.get() !== 0) {
        bend.set(
          withSpring(0, {
            ...KIT_SPRINGS.string,
            velocity: bend.get() * PLUCK,
          }),
        );
      }
      scheduleOnRN(commit, last.get());
    },
  });

  const tap = useTapGesture({
    // VoiceOver's double-tap is a touch at the middle, which would set that.
    enabled: !screenReaderEnabled,
    // Further than this is a scroll.
    maxDistance: 10,
    onActivate: (e) => {
      const w = span.get();
      const next = valueFromPosition(e.x - EDGE, w, min, max, step);
      if (next === last.get()) return;
      last.set(next);
      pos.set(
        kitAnimate(
          positionFromValue(next, w, min, max),
          "snappy",
          reducedMotion,
        ),
      );
      scheduleOnRN(report, next);
      scheduleOnRN(commit, next);
    },
  });
  const touch = useCompetingGestures(pan, tap);

  const onLayout = (e: LayoutChangeEvent) => {
    const w = Math.max(e.nativeEvent.layout.width - EDGE * 2, 0);
    span.set(w);
    // In place at once on first layout, not sliding in from the start.
    if (!dragging.get()) pos.set(positionFromValue(value, w, min, max));
    setLength(w);
  };

  // Each reads the values itself: Reanimated redraws for the values it finds
  // in the updater, and does not look inside a helper that reads them.
  const middle = BEND_ROOM + HEIGHT / 2;
  const filledProps = useAnimatedProps(() => ({
    d: stringPaths(
      EDGE + pos.get() + lag.get(),
      bend.get(),
      EDGE,
      EDGE + span.get(),
      middle,
    ).filled,
  }));
  const restProps = useAnimatedProps(() => ({
    d: stringPaths(
      EDGE + pos.get() + lag.get(),
      bend.get(),
      EDGE,
      EDGE + span.get(),
      middle,
    ).rest,
  }));
  const handleStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: pos.get() + lag.get() },
      { translateY: bend.get() },
      { scale: 1 + (HANDLE_HELD / HANDLE - 1) * held.get() },
    ],
  }));

  const nudge = (steps: 1 | -1) => {
    const next = stepBy(value, steps, min, max, step);
    if (next === value) return;
    report(next);
    commit(next);
  };

  const stops = step > 0 ? Math.round((max - min) / step) + 1 : 0;
  const values =
    dots && stops > 1 && stops <= MAX_DOTS
      ? Array.from({ length: stops }, (_, i) => stepBy(min, i, min, max, step))
      : [];
  const words = values.map((v) => labels?.(v));
  const shown = format(value);
  const rolling = plainNumber(shown);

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
        {rolling ? (
          <RollingNumber type="small" {...rolling} />
        ) : (
          <ThemedText type="small">{shown}</ThemedText>
        )}
      </View>
      <GestureDetector gesture={touch}>
        <View
          testID={testID}
          onLayout={onLayout}
          style={styles.hit}
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel={accessibilityLabel}
          accessibilityHint={accessibilityHint}
          accessibilityValue={{ min, max, now: value, text: spoken(value) }}
          accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
          onAccessibilityAction={(e) =>
            nudge(e.nativeEvent.actionName === "increment" ? 1 : -1)
          }
        >
          {/* Taller than the row, so a bent line is never cut off. */}
          <Svg
            style={styles.line}
            pointerEvents="none"
            width={length + EDGE * 2}
            height={HEIGHT + BEND_ROOM * 2}
          >
            <AnimatedPath
              animatedProps={restProps}
              fill="none"
              stroke={theme.controlOff}
              strokeWidth={LINE}
              strokeLinecap="round"
            />
            <AnimatedPath
              animatedProps={filledProps}
              fill="none"
              stroke={theme.control}
              strokeWidth={LINE}
              strokeLinecap="round"
            />
          </Svg>
          <Animated.View
            style={[
              styles.handle,
              {
                backgroundColor: theme.backgroundRoot,
                borderColor: theme.control,
              },
              handleStyle,
            ]}
          />
        </View>
      </GestureDetector>
      {values.length > 0 ? (
        <View
          style={styles.stops}
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          {/* The words float, so this holds their height open. */}
          {words.some(Boolean) ? (
            <ThemedText
              type="caption"
              maxScale={MAX_FONT_SCALE_CONSTRAINED}
              style={styles.wordSpace}
            >
              {" "}
            </ThemedText>
          ) : null}
          {values.map((v, i) => {
            const x = positionFromValue(v, length, min, max);
            return (
              <Dot
                key={v}
                x={x}
                pos={pos}
                held={held}
                color={v <= value ? theme.control : theme.textSecondary}
              >
                {words[i] ? (
                  <ThemedText
                    type="caption"
                    numberOfLines={1}
                    maxScale={MAX_FONT_SCALE_CONSTRAINED}
                    style={[styles.word, { color: theme.textSecondary }]}
                  >
                    {words[i]}
                  </ThemedText>
                ) : null}
              </Dot>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

/** A step's dot, which hops as the held handle goes over it. */
function Dot({
  x,
  pos,
  held,
  color,
  children,
}: {
  x: number;
  pos: SharedValue<number>;
  held: SharedValue<number>;
  color: string;
  children: React.ReactNode;
}) {
  const { reducedMotion } = useKitMotion();
  const hop = useAnimatedStyle(() => {
    const near = Math.max(0, 1 - Math.abs(pos.get() - x) / HOP_REACH);
    return {
      transform: [
        { translateY: reducedMotion ? 0 : HOP * near * near * held.get() },
      ],
    };
  });
  return (
    <View style={[styles.stop, { left: EDGE + x - WORD_WIDTH / 2 }]}>
      <Animated.View
        testID="slider-dot"
        style={[styles.dot, { backgroundColor: color }, hop]}
      />
      {children}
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
  // The line counts from the left in every language.
  hit: { height: HEIGHT, justifyContent: "center", direction: "ltr" },
  line: { position: "absolute", left: 0, top: -BEND_ROOM },
  handle: {
    position: "absolute",
    left: 0,
    width: HANDLE,
    height: HANDLE,
    borderRadius: HANDLE / 2,
    borderWidth: 3,
  },
  stops: { minHeight: DOT + HOP, direction: "ltr" },
  stop: { position: "absolute", width: WORD_WIDTH, alignItems: "center" },
  dot: { width: DOT, height: DOT, borderRadius: DOT / 2 },
  word: { marginTop: WORD_GAP },
  wordSpace: { marginTop: DOT + WORD_GAP },
});
