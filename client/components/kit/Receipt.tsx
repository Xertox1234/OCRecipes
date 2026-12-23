import React, { useEffect, type Ref } from "react";
import {
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
  type ViewInstance,
} from "react-native";
import { Feather } from "@expo/vector-icons";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
} from "react-native-reanimated";

import { ThemedText } from "@/components/ThemedText";
import { useTheme } from "@/hooks/useTheme";
import { Spacing } from "@/constants/theme";
import { stackCardRow } from "./display-utils";
import { kitAnimate, useKitMotion } from "./motion";
import { useKitHaptics } from "./useKitHaptics";
import { receiptSpoken, receiptText, type ReceiptParts } from "./receipt-utils";

interface ReceiptProps extends ReceiptParts {
  tone?: "done" | "info";
  /** Shown as a quiet "Undo" link when given. */
  onUndo?: () => void;
  /** The link's words when "Undo" would be wrong: "Try again". */
  undoLabel?: string;
  /** After Undo: the line is struck through and says so. */
  undone?: boolean;
  /** Inside a control that carries the label itself: not its own stop. */
  nested?: boolean;
  /** The text, for moving a screen reader to a line that just appeared. */
  textRef?: Ref<ViewInstance>;
}

/**
 * The one line a finished card folds into: "Logged lunch · Chicken wrap ·
 * 540 kcal  Undo". It settles in when it appears (instant under Reduce
 * Motion). The text is one stop for screen readers; Undo is its own button.
 */
export function Receipt({
  tone = "done",
  onUndo,
  undoLabel,
  undone,
  nested,
  textRef,
  ...parts
}: ReceiptProps) {
  const { theme } = useTheme();
  const { reducedMotion } = useKitMotion();
  const haptic = useKitHaptics();
  const enter = useSharedValue(0);
  // Beside Undo at the accessibility text sizes, the words were cut after a
  // few letters.
  const stacked = stackCardRow(useWindowDimensions().fontScale);

  useEffect(() => {
    enter.set(kitAnimate(1, "settle", reducedMotion));
  }, [enter, reducedMotion]);

  const style = useAnimatedStyle(() => ({
    opacity: enter.get(),
    transform: [{ translateY: (1 - enter.get()) * 6 }],
  }));

  const icon = undone
    ? "rotate-ccw"
    : tone === "done"
      ? "check-circle"
      : "info";
  const iconColour = undone
    ? theme.textSecondary
    : tone === "done"
      ? theme.success
      : theme.link;

  return (
    <Animated.View style={[styles.row, stacked && styles.stacked, style]}>
      <View
        ref={textRef}
        style={[styles.textWrap, stacked && styles.textStacked]}
        accessible={!nested}
        importantForAccessibility={nested ? "no-hide-descendants" : "auto"}
        accessibilityLabel={nested ? undefined : receiptSpoken(parts, undone)}
      >
        <Feather name={icon} size={14} color={iconColour} />
        <ThemedText
          type="small"
          numberOfLines={stacked ? 3 : 1}
          style={[
            styles.text,
            { color: theme.textSecondary },
            undone && styles.struck,
          ]}
        >
          {receiptText(parts)}
        </ThemedText>
      </View>
      {onUndo && !undone ? (
        <Pressable
          onPress={() => {
            haptic("tap");
            onUndo();
          }}
          accessibilityRole="button"
          accessibilityLabel={undoLabel ?? `Undo ${parts.action}`}
          style={[styles.undo, stacked && styles.undoStacked]}
        >
          <ThemedText type="small" style={{ color: theme.link }}>
            {undoLabel ?? "Undo"}
          </ThemedText>
        </Pressable>
      ) : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", minHeight: 44 },
  stacked: {
    flexDirection: "column",
    alignItems: "stretch",
    justifyContent: "center",
  },
  textStacked: { flex: 0 },
  textWrap: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
  },
  text: { flex: 1 },
  struck: { textDecorationLine: "line-through" },
  undoStacked: { alignSelf: "flex-start", paddingHorizontal: 0 },
  undo: {
    minHeight: 44,
    minWidth: 44,
    paddingHorizontal: Spacing.sm,
    alignItems: "center",
    justifyContent: "center",
  },
});
