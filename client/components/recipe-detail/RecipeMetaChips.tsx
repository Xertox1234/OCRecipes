import React from "react";
import { StyleSheet, View } from "react-native";
import { Feather } from "@expo/vector-icons";
import { ThemedText } from "@/components/ThemedText";
import { ServingStepperChip } from "./ServingStepperChip";
import { useTheme } from "@/hooks/useTheme";
import { Spacing, FontFamily } from "@/constants/theme";

interface RecipeMetaChipsProps {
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
}: RecipeMetaChipsProps) {
  const { theme } = useTheme();

  const hasStepperProps =
    servingCount != null &&
    onIncrement != null &&
    onDecrement != null &&
    onSetServings != null;

  if (!timeDisplay && !difficulty && !servings && !hasStepperProps) return null;

  return (
    <View style={styles.metaRow}>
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
    columnGap: Spacing.lg,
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
