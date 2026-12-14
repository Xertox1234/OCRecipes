import React from "react";
import { StyleSheet, View } from "react-native";

import { ThemedText } from "@/components/ThemedText";
import {
  BorderRadius,
  FontFamily,
  Spacing,
  withOpacity,
} from "@/constants/theme";
import { useTheme } from "@/hooks/useTheme";

import { getCalorieProgress, getCalorieSummaryNote } from "./day-summary-utils";

const BAR_HEIGHT = 6;

/**
 * The day's calories and macros in one short strip, so the meals lead the
 * day screen (owner, 2026-12-13: the ring was the page's main focus). The
 * large ring stays on the nutrition screen.
 */
export const DayCalorieSummary = React.memo(function DayCalorieSummary({
  consumed,
  goal,
  protein,
  carbs,
  fat,
}: {
  consumed: number;
  goal: number;
  protein: number;
  carbs: number;
  fat: number;
}) {
  const { theme } = useTheme();
  const note = getCalorieSummaryNote(consumed, goal);
  const progress = getCalorieProgress(consumed, goal);
  const macros = [
    {
      key: "protein",
      value: protein,
      label: "protein",
      color: theme.proteinAccent,
    },
    { key: "carbs", value: carbs, label: "carbs", color: theme.carbsAccent },
    { key: "fat", value: fat, label: "fat", color: theme.fatAccent },
  ];

  return (
    <View
      testID="day-calorie-summary"
      style={styles.container}
      accessible
      accessibilityRole="progressbar"
      accessibilityValue={{
        min: 0,
        max: goal,
        now: consumed,
        text: `${consumed} of ${goal} calories`,
      }}
      accessibilityLabel={`${consumed} of ${goal} calories consumed. ${protein} grams protein, ${carbs} grams carbs, ${fat} grams fat`}
    >
      <View style={styles.topRow}>
        <ThemedText style={styles.consumed}>
          {consumed.toLocaleString("en-US")}
          <ThemedText style={[styles.goal, { color: theme.textSecondary }]}>
            {` of ${goal.toLocaleString("en-US")} kcal`}
          </ThemedText>
        </ThemedText>
        {note ? (
          <ThemedText style={[styles.note, { color: theme.textSecondary }]}>
            {note}
          </ThemedText>
        ) : null}
      </View>
      <View
        style={[
          styles.track,
          { backgroundColor: withOpacity(theme.textSecondary, 0.15) },
        ]}
      >
        <View
          style={[
            styles.fill,
            { width: `${progress * 100}%`, backgroundColor: theme.accentSolid },
          ]}
        />
      </View>
      <View style={styles.macroRow}>
        {macros.map((m) => (
          <View key={m.key} style={styles.macro}>
            <View style={[styles.dot, { backgroundColor: m.color }]} />
            <ThemedText
              style={[styles.macroText, { color: theme.textSecondary }]}
            >
              <ThemedText style={[styles.macroValue, { color: theme.text }]}>
                {`${m.value}g`}
              </ThemedText>
              {` ${m.label}`}
            </ThemedText>
          </View>
        ))}
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: Spacing.lg,
    marginBottom: Spacing.lg,
    gap: Spacing.sm,
  },
  topRow: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    gap: Spacing.sm,
  },
  consumed: {
    fontSize: 22,
    lineHeight: 28,
    fontFamily: FontFamily.bold,
    flexShrink: 1,
  },
  goal: {
    fontSize: 14,
    fontFamily: FontFamily.medium,
  },
  note: {
    fontSize: 13,
    fontFamily: FontFamily.medium,
  },
  track: {
    height: BAR_HEIGHT,
    borderRadius: BorderRadius.full,
    overflow: "hidden",
  },
  fill: {
    height: BAR_HEIGHT,
    borderRadius: BorderRadius.full,
  },
  macroRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    columnGap: Spacing.lg,
    rowGap: Spacing.xs,
  },
  macro: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.xs,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  macroText: {
    fontSize: 13,
    fontFamily: FontFamily.regular,
  },
  macroValue: {
    fontSize: 13,
    fontFamily: FontFamily.semiBold,
  },
});
