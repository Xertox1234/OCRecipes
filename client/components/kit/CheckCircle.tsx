import React, { useEffect } from "react";
import { StyleSheet, View } from "react-native";
import Animated, {
  Easing,
  useAnimatedProps,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
} from "react-native-reanimated";
import Svg, { Path } from "react-native-svg";

import { useTheme } from "@/hooks/useTheme";
import { kitAnimate, useKitMotion } from "./motion";

const AnimatedPath = Animated.createAnimatedComponent(Path);

const SIZE = 28;
const TICK = "M7.5 14.5L12 19L20.5 10";
/** A little over the tick's own length, so no dot is left when it is empty. */
const TICK_LENGTH = 19;
const TICK_MS = 180;
/** The circle goes first, so the tick is never drawn past its edge. */
const FILL_LEAD_MS = 120;

/**
 * The circle that fills and ticks when something is done. A picture only: the
 * row it sits in is the button, and says whether it is done.
 */
export function CheckCircle({ checked }: { checked: boolean }) {
  const { theme } = useTheme();
  const { reducedMotion } = useKitMotion();
  const fill = useSharedValue(checked ? 1 : 0);
  const tick = useSharedValue(checked ? 1 : 0);

  useEffect(() => {
    const to = checked ? 1 : 0;
    fill.set(kitAnimate(to, "snappy", reducedMotion));
    const draw = withTiming(to, {
      duration: reducedMotion ? 0 : TICK_MS,
      easing: Easing.out(Easing.cubic),
    });
    tick.set(checked && !reducedMotion ? withDelay(FILL_LEAD_MS, draw) : draw);
  }, [checked, reducedMotion, fill, tick]);

  const fillStyle = useAnimatedStyle(() => ({
    transform: [{ scale: Math.min(1, Math.max(0, fill.get())) }],
  }));
  const tickProps = useAnimatedProps(() => ({
    strokeDashoffset: TICK_LENGTH * (1 - tick.get()),
  }));

  return (
    <View
      style={[styles.ring, { borderColor: theme.textSecondary }]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Animated.View
        style={[styles.fill, { backgroundColor: theme.control }, fillStyle]}
      />
      <Svg width={SIZE} height={SIZE} viewBox="0 0 28 28" style={styles.tick}>
        <AnimatedPath
          d={TICK}
          fill="none"
          stroke={theme.onControl}
          strokeWidth={3}
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeDasharray={[TICK_LENGTH, TICK_LENGTH * 2]}
          animatedProps={tickProps}
        />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  ring: {
    width: SIZE,
    height: SIZE,
    borderRadius: SIZE / 2,
    borderWidth: 2,
  },
  // Out over the ring, which it replaces.
  fill: {
    position: "absolute",
    top: -2,
    left: -2,
    width: SIZE,
    height: SIZE,
    borderRadius: SIZE / 2,
  },
  tick: { position: "absolute", top: -2, left: -2 },
});
