import React from "react";
import { StyleSheet, View } from "react-native";
import { Feather } from "@expo/vector-icons";
import { PressableScale } from "@/components/PressableScale";
import { ThemedText } from "@/components/ThemedText";
import { useTheme } from "@/hooks/useTheme";
import { useHaptics } from "@/hooks/useHaptics";
import { BorderRadius } from "@/constants/theme";

interface Props {
  value: number;
  /** What is counted, for screen readers ("Large eggs"). */
  name: string;
  min?: number;
  max?: number;
  onChange: (next: number) => void;
  /** The value one step up or down; default is ±1. The result is clamped. */
  next?: (value: number, delta: 1 | -1) => number;
  /** The value as shown and read out, when it is not the bare number. */
  display?: string;
}

/**
 * − value + for a write card row. One adjustable control for screen readers
 * (swipe up/down), two buttons for touch — each a real 44pt box around a
 * 32pt circle (no hitSlop: see touch-targets.test.tsx); each step ticks a
 * selection haptic, and the ends do nothing rather than wrap.
 */
export function CardStepper({
  value,
  name,
  min = 0,
  max = 20,
  onChange,
  next: nextOf,
  display,
}: Props) {
  const { theme } = useTheme();
  const haptics = useHaptics();
  const step = (delta: 1 | -1) => {
    const next = Math.min(
      max,
      Math.max(min, nextOf ? nextOf(value, delta) : value + delta),
    );
    if (next === value) return;
    haptics.selection();
    onChange(next);
  };
  const button = (delta: 1 | -1) => (
    <PressableScale
      onPress={() => step(delta)}
      disabled={delta < 0 ? value <= min : value >= max}
      accessibilityRole="button"
      accessibilityLabel={`${delta < 0 ? "Fewer" : "More"} ${name}`}
      // The row below is the screen-reader control; these are touch-only.
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={styles.target}
    >
      <View style={[styles.button, { borderColor: theme.border }]}>
        <Feather
          name={delta < 0 ? "minus" : "plus"}
          size={16}
          color={theme.link}
        />
      </View>
    </PressableScale>
  );
  return (
    <View
      style={styles.row}
      // Without `accessible` iOS never makes this an element, and the role,
      // value and actions below are ignored.
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={name}
      // Always in words: with only min, max and now, iOS reads a percentage
      // ("10%" for 2 of 20).
      accessibilityValue={{ text: display ?? String(value) }}
      accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
      onAccessibilityAction={(e) =>
        step(e.nativeEvent.actionName === "increment" ? 1 : -1)
      }
    >
      {button(-1)}
      <ThemedText
        type="body"
        style={styles.value}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        {display ?? value}
      </ThemedText>
      {button(1)}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center" },
  target: {
    minWidth: 44,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  button: {
    width: 32,
    height: 32,
    borderRadius: BorderRadius.full,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  value: { minWidth: 20, textAlign: "center" },
});
