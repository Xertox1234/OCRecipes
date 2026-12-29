/**
 * A whole day for the Today page (`CoachDaySheet`): calories against the goal,
 * the macros, the day's meals, and the meals planned but not eaten. The
 * Coach's own card is `DayCard`.
 */
import React from "react";
import { StyleSheet, View } from "react-native";

import { ThemedText } from "@/components/ThemedText";
import { Button, KitText, SkeletonCard } from "@/components/kit";
import { useTheme } from "@/hooks/useTheme";
import { FontFamily, Spacing } from "@/constants/theme";
import { coachCardSurface } from "./coach-card-style";
import { dayLogHead } from "./day-log-utils";
import { DayMacros, DayMeal } from "./DayMeals";
import { DAY_FAILED, useDayMeals, type DayMealsOptions } from "./useDayMeals";

export default function DayLog(props: DayMealsOptions) {
  const { theme } = useTheme();
  const { title, day, status, failed, retry, rows, act, disabled } =
    useDayMeals(props);
  const card = [styles.card, coachCardSurface(theme)];

  const tryAgain = failed ? (
    <Button variant="outline" size="compact" onSecondary onPress={retry}>
      Try again
    </Button>
  ) : null;

  if (!day) {
    return status === "failed" ? (
      <View style={card}>
        <KitText>{DAY_FAILED}</KitText>
        {tryAgain}
      </View>
    ) : (
      <SkeletonCard label="Loading your day" tiles lines={3} />
    );
  }

  const head = dayLogHead(day.totals, day.goals);

  return (
    <View style={card} testID="day-log">
      <View
        accessible
        accessibilityLabel={`${title}. ${head.spoken}`}
        style={styles.head}
      >
        <KitText variant="secondary">{title}</KitText>
        <View style={styles.calories}>
          <View style={styles.amount}>
            <ThemedText type="h2">{head.calories}</ThemedText>
            <ThemedText style={styles.strong}>cal</ThemedText>
          </View>
          {head.goal ? (
            <KitText variant="secondary">{head.goal}</KitText>
          ) : null}
        </View>
        {head.goal ? (
          <View style={[styles.track, { backgroundColor: theme.border }]}>
            <View
              style={[
                styles.fill,
                {
                  width: `${head.fraction * 100}%`,
                  backgroundColor: theme.success,
                },
              ]}
            />
          </View>
        ) : null}
      </View>

      <DayMacros macros={head.macros} tile />

      {rows.length === 0 ? (
        <KitText variant="secondary">Nothing logged yet.</KitText>
      ) : (
        <View>
          {rows.map((row, i) => (
            <View
              key={row.key}
              style={
                i > 0 && {
                  borderTopWidth: StyleSheet.hairlineWidth,
                  borderTopColor: theme.border,
                }
              }
            >
              <DayMeal
                row={row}
                disabled={disabled}
                onSecondary
                onPress={act}
              />
            </View>
          ))}
        </View>
      )}

      {status === "reply" ? (
        <KitText variant="caption">{"As of the Coach's reply"}</KitText>
      ) : null}
      {status === "stale" ? (
        <KitText variant="caption">This may be out of date.</KitText>
      ) : null}
      {tryAgain}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { padding: Spacing.lg, gap: Spacing.md, marginTop: Spacing.sm },
  head: { gap: Spacing.xs },
  calories: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "baseline",
    justifyContent: "space-between",
    columnGap: Spacing.sm,
  },
  amount: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: Spacing.xs,
  },
  strong: { fontFamily: FontFamily.semiBold, fontWeight: "600" },
  track: { height: 8, borderRadius: 4, overflow: "hidden" },
  fill: { height: "100%", borderRadius: 4 },
});
