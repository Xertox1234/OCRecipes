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
      {timeDisplay ? (
        <StatFact label="Time" value={timeDisplay} icon="clock" />
      ) : null}
      {hasCalories ? (
        <StatFact
          label="Calories"
          value={`${Math.round(caloriesPerServing)} kcal`}
          spokenValue={`${Math.round(caloriesPerServing)} kcal per serving`}
          icon="flame"
        />
      ) : null}
      {difficulty ? (
        <StatFact label="Difficulty" value={difficulty} icon="bar-chart-2" />
      ) : null}
      {hasStepperProps ? (
        <ServingStepperChip
          servingCount={servingCount}
          isAdjusted={isAdjusted ?? false}
          onIncrement={onIncrement}
          onDecrement={onDecrement}
          onSetServings={onSetServings}
        />
      ) : servings != null ? (
        <StatFact label="Servings" value={String(servings)} icon="users" />
      ) : null}
    </View>
  );
}

/** One labelled stat: a small label over its value, read as one stop. */
function StatFact({
  label,
  value,
  spokenValue,
  icon,
}: {
  label: string;
  value: string;
  spokenValue?: string;
  icon: "clock" | "flame" | "bar-chart-2" | "users";
}) {
  const { theme } = useTheme();
  const iconProps = {
    size: 15,
    color: theme.textSecondary,
    accessibilityElementsHidden: true,
    importantForAccessibility: "no-hide-descendants" as const,
  };
  return (
    <View
      style={styles.statFact}
      accessible
      accessibilityLabel={`${label}, ${spokenValue ?? value}`}
    >
      <ThemedText style={[styles.statLabel, { color: theme.textSecondary }]}>
        {label}
      </ThemedText>
      <View style={styles.statValueRow}>
        {icon === "flame" ? (
          <Ionicons name="flame-outline" {...iconProps} />
        ) : (
          <Feather name={icon} {...iconProps} />
        )}
        <ThemedText style={[styles.statValue, { color: theme.text }]}>
          {value}
        </ThemedText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  metaRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "flex-start",
    columnGap: Spacing.xl,
    rowGap: Spacing.md,
  },
  // A plain fact, not a control: label over value, no pill, so the servings
  // stepper is the only thing here that looks tappable.
  statFact: {
    gap: 2,
  },
  statValueRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.xs,
  },
  statLabel: {
    fontSize: 13,
    lineHeight: 18,
    fontFamily: FontFamily.regular,
  },
  statValue: {
    fontSize: 16,
    lineHeight: 22,
    fontFamily: FontFamily.semiBold,
  },
});
