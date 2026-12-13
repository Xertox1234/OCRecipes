import React from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { Feather, Ionicons } from "@expo/vector-icons";
import { ThemedText } from "@/components/ThemedText";
import { ServingStepperChip } from "./ServingStepperChip";
import { hasCaloriesFact } from "./recipe-detail-utils";
import { useTheme } from "@/hooks/useTheme";
import { Spacing, FontFamily } from "@/constants/theme";

interface RecipeMetaChipsProps {
  /** Per serving; shown whole, as "670 kcal per serving". */
  caloriesPerServing?: number | null;
  /** Applied to the row itself, so no facts means no gap either. */
  style?: StyleProp<ViewStyle>;
  timeDisplay?: string | null;
  difficulty?: string | null;
  servings?: number | null;
  /** When provided, renders an interactive stepper instead of static servings chip */
  servingCount?: number;
  isAdjusted?: boolean;
  onIncrement?: () => void;
  onDecrement?: () => void;
  onSetServings?: (n: number) => void;
}

export function RecipeMetaChips({
  timeDisplay,
  difficulty,
  servings,
  servingCount,
  isAdjusted,
  onIncrement,
  onDecrement,
  onSetServings,
  caloriesPerServing,
  style,
}: RecipeMetaChipsProps) {
  const { theme } = useTheme();

  const hasStepperProps =
    servingCount != null &&
    onIncrement != null &&
    onDecrement != null &&
    onSetServings != null;

  const hasCalories = hasCaloriesFact(caloriesPerServing);

  if (
    !timeDisplay &&
    !difficulty &&
    !servings &&
    !hasStepperProps &&
    !hasCalories
  )
    return null;

  return (
    <View style={[styles.metaRow, style]} testID="recipe-facts">
      {timeDisplay && (
        <View style={styles.metaFact}>
          <Feather
            name="clock"
            size={15}
            color={theme.textSecondary}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          />
          <ThemedText style={[styles.metaText, { color: theme.text }]}>
            {timeDisplay}
          </ThemedText>
        </View>
      )}
      {difficulty && (
        <View style={styles.metaFact}>
          <Feather
            name="bar-chart-2"
            size={15}
            color={theme.textSecondary}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          />
          <ThemedText style={[styles.metaText, { color: theme.text }]}>
            {difficulty}
          </ThemedText>
        </View>
      )}
      {hasCaloriesFact(caloriesPerServing) && (
        <View style={styles.metaFact}>
          <Ionicons
            name="flame-outline"
            size={15}
            color={theme.textSecondary}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          />
          <ThemedText style={[styles.metaText, { color: theme.text }]}>
            {Math.round(caloriesPerServing)} kcal per serving
          </ThemedText>
        </View>
      )}
      {hasStepperProps ? (
        <ServingStepperChip
          servingCount={servingCount}
          isAdjusted={isAdjusted ?? false}
          onIncrement={onIncrement}
          onDecrement={onDecrement}
          onSetServings={onSetServings}
        />
      ) : (
        servings != null && (
          <View style={styles.metaFact}>
            <Feather
              name="users"
              size={15}
              color={theme.textSecondary}
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
            />
            <ThemedText style={[styles.metaText, { color: theme.text }]}>
              {servings} servings
            </ThemedText>
          </View>
        )
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  metaRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    columnGap: Spacing.md,
    rowGap: Spacing.sm,
  },
  // Time and difficulty are plain facts, not controls: no pill around them,
  // so the servings stepper is the only thing here that looks tappable.
  metaFact: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.xs,
  },
  metaText: {
    fontSize: 14,
    fontFamily: FontFamily.medium,
  },
});
