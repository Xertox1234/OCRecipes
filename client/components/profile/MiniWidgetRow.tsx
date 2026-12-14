import React from "react";
import { StyleSheet, View, Pressable } from "react-native";
import { Feather } from "@expo/vector-icons";

import { ThemedText } from "@/components/ThemedText";
import { ProgressRing } from "@/components/ProgressRing";
import { useTheme } from "@/hooks/useTheme";
import {
  Spacing,
  BorderRadius,
  FontFamily,
  Shadows,
  withOpacity,
} from "@/constants/theme";
import type { ProfileWidgetsResponse } from "@shared/schemas/profile-hub";

interface MiniWidgetRowProps {
  widgets: ProfileWidgetsResponse;
  onCaloriePress: () => void;
}

export const MiniWidgetRow = React.memo(function MiniWidgetRow({
  widgets,
  onCaloriePress,
}: MiniWidgetRowProps) {
  const { theme, isDark } = useTheme();
  const { dailyBudget } = widgets;

  const calorieProgress =
    dailyBudget.calorieGoal > 0
      ? dailyBudget.foodCalories / dailyBudget.calorieGoal
      : 0;

  const caloriePercent = Math.round(calorieProgress * 100);

  return (
    <View style={styles.row}>
      {/* Calorie Widget */}
      <Pressable
        onPress={onCaloriePress}
        accessibilityRole="button"
        accessibilityLabel={`Today's calories: ${dailyBudget.foodCalories} of ${dailyBudget.calorieGoal} goal, ${caloriePercent} percent complete`}
        accessibilityHint="Opens calorie details"
        style={({ pressed }) => [
          styles.widget,
          { backgroundColor: theme.surface },
          isDark
            ? { borderWidth: 1, borderColor: theme.border }
            : Shadows.small,
          pressed && { opacity: 0.7 },
        ]}
      >
        <View
          importantForAccessibility="no-hide-descendants"
          accessible={false}
          style={styles.inner}
        >
          <ProgressRing
            size={48}
            strokeWidth={5}
            progress={calorieProgress}
            trackColor={withOpacity(theme.calorieAccent, 0.15)}
            strokeColor={theme.calorieAccent}
          >
            <ThemedText style={[styles.ringValue, { color: theme.text }]}>
              {caloriePercent}%
            </ThemedText>
          </ProgressRing>
          <View style={styles.text}>
            <ThemedText style={[styles.title, { color: theme.text }]}>
              Today
            </ThemedText>
            <ThemedText
              style={[styles.widgetLabel, { color: theme.textSecondary }]}
            >
              {dailyBudget.foodCalories.toLocaleString()} of{" "}
              {dailyBudget.calorieGoal.toLocaleString()} kcal
            </ThemedText>
          </View>
          <Feather name="chevron-right" size={18} color={theme.textSecondary} />
        </View>
      </Pressable>
    </View>
  );
});

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    paddingHorizontal: Spacing.lg,
  },
  widget: {
    flex: 1,
    borderRadius: BorderRadius.card,
    paddingVertical: Spacing.md,
    paddingHorizontal: Spacing.lg,
  },
  inner: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.md,
  },
  text: {
    flex: 1,
    gap: 2,
  },
  title: {
    fontSize: 16,
    lineHeight: 22,
    fontFamily: FontFamily.semiBold,
  },
  ringValue: {
    fontSize: 12,
    fontFamily: FontFamily.semiBold,
    fontVariant: ["tabular-nums"],
  },
  widgetLabel: {
    fontSize: 14,
    lineHeight: 20,
    fontVariant: ["tabular-nums"],
  },
});
