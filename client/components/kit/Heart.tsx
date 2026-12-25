import React, { useEffect } from "react";
import { StyleSheet, View } from "react-native";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
} from "react-native-reanimated";
import Svg, { Path } from "react-native-svg";

import { useTheme } from "@/hooks/useTheme";
import { kitAnimate, useKitMotion } from "./motion";

const SIZE = 26;
// Feather's heart, so it matches the icons beside it.
const HEART =
  "M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z";

/**
 * A heart that fills from its middle. A picture only: the button around it
 * says what it does and whether it is saved.
 */
export function Heart({ saved }: { saved: boolean }) {
  const { theme } = useTheme();
  const { reducedMotion } = useKitMotion();
  const fill = useSharedValue(saved ? 1 : 0);
  useEffect(() => {
    fill.set(kitAnimate(saved ? 1 : 0, "morph", reducedMotion));
  }, [saved, reducedMotion, fill]);
  const fillStyle = useAnimatedStyle(() => ({
    transform: [{ scale: Math.min(1, Math.max(0, fill.get())) }],
  }));

  return (
    <View
      style={styles.box}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Svg width={SIZE} height={SIZE} viewBox="0 0 24 24">
        <Path
          d={HEART}
          fill="none"
          stroke={theme.textSecondary}
          strokeWidth={2}
          strokeLinejoin="round"
        />
      </Svg>
      <Animated.View style={[styles.fill, fillStyle]}>
        <Svg width={SIZE} height={SIZE} viewBox="0 0 24 24">
          <Path
            d={HEART}
            fill={theme.control}
            stroke={theme.control}
            strokeWidth={2}
            strokeLinejoin="round"
          />
        </Svg>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { width: SIZE, height: SIZE },
  fill: { position: "absolute", top: 0, left: 0 },
});
