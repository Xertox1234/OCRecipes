import React from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { ThemedText } from "@/components/ThemedText";
import { useTheme } from "@/hooks/useTheme";
import { Spacing, BorderRadius, FontFamily } from "@/constants/theme";

/**
 * The grocery list's Undo bar. It has no timer (owner ruling 2026-11-22,
 * WCAG 2.2.1): the screen closes it on the user's next action on the list,
 * or when they leave. That is why it is not a toast action, which the shared
 * toast hides after 5 seconds.
 */
export function GroceryUndoBar({
  message,
  onUndo,
  disabled = false,
  bottom,
}: {
  message: string;
  onUndo: () => void;
  disabled?: boolean;
  /** Distance from the screen's bottom edge, above the tab bar. */
  bottom: number;
}) {
  const { theme } = useTheme();

  return (
    <View
      accessibilityLiveRegion="polite"
      style={[
        styles.bar,
        { backgroundColor: theme.backgroundSecondary, bottom },
      ]}
    >
      <ThemedText style={styles.message} numberOfLines={2}>
        {message}
      </ThemedText>
      <Pressable
        onPress={onUndo}
        disabled={disabled}
        style={[styles.undo, disabled && styles.undoDisabled]}
        accessibilityRole="button"
        accessibilityLabel={`Undo: ${message}`}
        accessibilityState={{ disabled }}
      >
        <ThemedText style={[styles.undoText, { color: theme.link }]}>
          Undo
        </ThemedText>
      </Pressable>
    </View>
  );
}

/** The bar's height: the 44pt Undo target sets it. Lists pad for it. */
export const GROCERY_UNDO_BAR_HEIGHT = 44;

const styles = StyleSheet.create({
  bar: {
    position: "absolute",
    left: Spacing.lg,
    right: Spacing.lg,
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
    paddingVertical: Spacing.sm,
    paddingLeft: Spacing.md,
    borderRadius: BorderRadius.md,
    shadowColor: "#000", // hardcoded
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 4,
    elevation: 4,
  },
  message: {
    flex: 1,
    fontSize: 14,
    fontFamily: FontFamily.medium,
  },
  // A 44pt target; the negative margin keeps the bar's height.
  undo: {
    minWidth: 64,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
    marginVertical: -Spacing.sm,
    paddingHorizontal: Spacing.md,
  },
  undoDisabled: {
    opacity: 0.4,
  },
  undoText: {
    fontSize: 14,
    fontFamily: FontFamily.semiBold,
  },
});
