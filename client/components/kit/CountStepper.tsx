import React, { useEffect, useRef } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Feather } from "@expo/vector-icons";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSequence,
} from "react-native-reanimated";

import { ThemedText } from "@/components/ThemedText";
import { useTheme } from "@/hooks/useTheme";
import { formatStat } from "./display-utils";
import { stepBy, stepDecimals } from "./input-utils";
import { kitAnimate, useKitMotion } from "./motion";
import { RollingNumber } from "./RollingNumber";
import type { Stepper } from "./Stepper";
import { useKitHaptics } from "./useKitHaptics";

/** Between the two taps that say "that's the end". */
const WALL_GAP_MS = 90;
const WALL_TIP = 3;

/**
 * − number + for small counts, with a number that rolls. At the end of its
 * range the button stays live: the control tips toward the wall and taps
 * twice. One adjustable control for screen readers.
 */
export function CountStepper({
  label,
  value,
  min,
  max,
  step = 1,
  unit,
  onChange,
}: React.ComponentProps<typeof Stepper>) {
  const { theme } = useTheme();
  const haptic = useKitHaptics();
  const { reducedMotion } = useKitMotion();
  const decimals = stepDecimals(step);
  const shown = formatStat(value, decimals);

  const tip = useSharedValue(0);
  const tipStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${tip.get() * WALL_TIP}deg` }],
  }));
  const second = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(second.current), []);

  const go = (delta: 1 | -1) => {
    const next = stepBy(value, delta, min, max, step);
    if (next === value) return false;
    haptic("detent");
    onChange(next);
    return true;
  };
  const press = (delta: 1 | -1) => {
    if (go(delta)) return;
    haptic("tap");
    clearTimeout(second.current);
    second.current = setTimeout(() => haptic("tap"), WALL_GAP_MS);
    tip.set(
      withSequence(
        kitAnimate(delta, "snappy", reducedMotion),
        kitAnimate(0, "snappy", reducedMotion),
      ),
    );
  };

  const button = (delta: 1 | -1) => (
    <Pressable
      onPress={() => press(delta)}
      accessibilityLabel={`${delta < 0 ? "Fewer" : "More"} ${label}`}
      // The box below is the screen-reader control; these are touch-only.
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={({ pressed }) => [styles.button, pressed && styles.pressed]}
    >
      <Feather
        name={delta < 0 ? "minus" : "plus"}
        size={20}
        color={theme.text}
      />
    </Pressable>
  );

  return (
    <Animated.View
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      // In words: with only min, max and now, iOS reads a percentage.
      accessibilityValue={{ text: unit ? `${shown} ${unit}` : shown }}
      accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
      onAccessibilityAction={(e) =>
        go(e.nativeEvent.actionName === "increment" ? 1 : -1)
      }
      style={[
        styles.box,
        { backgroundColor: theme.backgroundTertiary },
        tipStyle,
      ]}
    >
      {button(-1)}
      <View
        style={styles.value}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <RollingNumber type="h4" value={value} decimals={decimals} />
        {unit ? <ThemedText type="body">{unit}</ThemedText> : null}
      </View>
      {button(1)}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  box: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    minHeight: 44,
    borderRadius: 22,
  },
  button: {
    minWidth: 44,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  pressed: { opacity: 0.5 },
  value: {
    minWidth: 56,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
  },
});
