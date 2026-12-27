/**
 * Calories left today, at the top of the Coach chat. A tap opens the day log.
 * Never the Coach's doing, so every plan has it, also at the daily limit.
 */
import React, { useRef, type RefObject } from "react";
import { Pressable, StyleSheet, View, type ViewInstance } from "react-native";
import { useQuery } from "@tanstack/react-query";

import { ThemedText } from "@/components/ThemedText";
import { RollingNumber } from "@/components/kit/RollingNumber";
import {
  BorderRadius,
  FontFamily,
  MAX_FONT_SCALE_CONSTRAINED,
  Spacing,
} from "@/constants/theme";
import { GOALS_QUERY_KEY } from "@/hooks/useCalorieGoal";
import { useDailySummary } from "@/hooks/useDailySummary";
import { useLocalToday } from "@/hooks/useLocalToday";
import { useTheme } from "@/hooks/useTheme";
import type { GoalsResponse } from "@/types/api";
import { liveGoals, liveTotals } from "./blocks/day-progress-utils";
import { caloriesLeft } from "./calories-left-utils";

export default function CaloriesLeft({
  onOpen,
  disabled,
}: {
  /** With this button, which gets a screen reader's focus back afterwards. */
  onOpen: (button: RefObject<ViewInstance | null>) => void;
  /** While you talk: the day would cover the words, with the mic still on. */
  disabled: boolean;
}) {
  const { theme } = useTheme();
  // The day log's own reads, minus the meals: logging a meal anywhere in the
  // app moves both.
  const summary = useDailySummary(useLocalToday());
  const goalsQuery = useQuery<GoalsResponse>({ queryKey: GOALS_QUERY_KEY });
  const totals = liveTotals(summary.data);
  const goals = liveGoals(goalsQuery.data);
  // Failed, or offline with nothing saved (the read waits), as in the day log.
  const failed = [summary, goalsQuery].some(
    (read) => read.isError || (read.isPending && read.fetchStatus === "paused"),
  );
  const left = totals && goals ? caloriesLeft(totals, goals) : null;
  const ref = useRef<ViewInstance>(null);
  // Nothing while the numbers load: a "0" would be untrue.
  if (!left && !failed) return null;
  return (
    <Pressable
      ref={ref}
      onPress={() => onOpen(ref)}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      // Unread, it is still the way to the day log, where Try again is.
      accessibilityLabel={left?.spoken ?? "Today"}
      accessibilityHint="Opens your day"
      style={({ pressed }) => [styles.button, pressed && styles.pressed]}
      testID="coach-calories-left"
    >
      <View
        style={[styles.patch, { backgroundColor: theme.accentWash }]}
        // One thing to a screen reader, not a number and a word.
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        {left ? (
          <>
            <RollingNumber
              value={left.value}
              color={theme.text}
              maxScale={MAX_FONT_SCALE_CONSTRAINED}
            />
            <ThemedText
              maxScale={MAX_FONT_SCALE_CONSTRAINED}
              style={{ color: theme.text }}
            >
              {left.word}
            </ThemedText>
          </>
        ) : (
          <ThemedText
            maxScale={MAX_FONT_SCALE_CONSTRAINED}
            style={[styles.strong, { color: theme.text }]}
          >
            Today
          </ThemedText>
        )}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: 44,
    justifyContent: "center",
    // Its edge where the chat's own is.
    marginRight: Spacing.sm,
  },
  pressed: { opacity: 0.6 },
  patch: {
    flexDirection: "row",
    gap: Spacing.xs,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.xs,
    borderRadius: BorderRadius.chip,
  },
  strong: { fontFamily: FontFamily.semiBold, fontWeight: "600" },
});
