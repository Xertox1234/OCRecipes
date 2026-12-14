import React from "react";
import { StyleSheet, View } from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useTheme } from "@/hooks/useTheme";
import { withOpacity } from "@/constants/theme";
import { PulsingDot } from "@/components/TypingDots";

/** Diameter of the mark; the coach's text column starts after it + the gap. */
export const COACH_MARK_SIZE = 22;
/** Gap between the mark and the coach's text. */
export const COACH_MARK_GAP = 9;

interface CoachMarkProps {
  /** Breathes while the coach is thinking (reduced motion holds it still). */
  pulsing?: boolean;
}

/**
 * The coach's mark beside its messages (owner 2026-12-14): a soft tint of
 * the link colour with a sprout glyph, in place of the plain orange dot. The
 * thinking row and the reply draw the same mark in the same place, so the
 * reply takes over without a jump. Decorative: the row says "NutriCoach".
 */
export default function CoachMark({ pulsing = false }: CoachMarkProps) {
  const { theme } = useTheme();
  const fill = withOpacity(theme.link, 0.16);
  const glyph = (
    <View testID="coach-mark-glyph">
      <MaterialCommunityIcons name="sprout" size={14} color={theme.link} />
    </View>
  );

  if (pulsing) {
    return (
      <PulsingDot testID="coach-mark" size={COACH_MARK_SIZE} color={fill}>
        {glyph}
      </PulsingDot>
    );
  }
  return (
    <View
      testID="coach-mark"
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      aria-hidden
      style={[styles.mark, { backgroundColor: fill }]}
    >
      {glyph}
    </View>
  );
}

const styles = StyleSheet.create({
  mark: {
    width: COACH_MARK_SIZE,
    height: COACH_MARK_SIZE,
    borderRadius: COACH_MARK_SIZE / 2,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
});
