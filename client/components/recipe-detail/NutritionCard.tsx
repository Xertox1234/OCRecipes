import React from "react";
import { StyleSheet, View } from "react-native";
import { ThemedText } from "@/components/ThemedText";
import { useTheme } from "@/hooks/useTheme";
import {
  Spacing,
  BorderRadius,
  FontFamily,
  Shadows,
  withOpacity,
  MAX_FONT_SCALE_CONSTRAINED,
} from "@/constants/theme";

export interface NutritionData {
  calories: number;
  protein?: number;
  carbs?: number;
  fat?: number;
  fiber?: number;
  sugar?: number;
  sodium?: number;
}

/** One column: the value large, its label under it with the macro's dot. */
function NutritionStat({
  label,
  amount,
  unit,
  color,
}: {
  label: string;
  amount: number;
  unit: string;
  color?: string;
}) {
  const { theme } = useTheme();

  return (
    <View
      style={styles.stat}
      accessible
      accessibilityLabel={`${label}, ${amount} ${unit === "g" ? "grams" : unit}`}
    >
      {/* Four columns share one row: cap the scale and keep each value on
          one line, shrinking it rather than wrapping the unit. */}
      <ThemedText
        testID={`nutrition-value-${label}`}
        style={styles.statValue}
        maxScale={MAX_FONT_SCALE_CONSTRAINED}
        numberOfLines={1}
        adjustsFontSizeToFit
      >
        {amount}
        <ThemedText style={[styles.statUnit, { color: theme.textSecondary }]}>
          {unit === "g" ? "g" : ` ${unit}`}
        </ThemedText>
      </ThemedText>
      <View style={styles.statLabelRow}>
        {color ? (
          <View style={[styles.statDot, { backgroundColor: color }]} />
        ) : null}
        <ThemedText style={[styles.statLabel, { color: theme.textSecondary }]}>
          {label}
        </ThemedText>
      </View>
    </View>
  );
}

export function NutritionCard({ nutrition }: { nutrition: NutritionData }) {
  const { theme, isDark } = useTheme();

  return (
    <View style={styles.section}>
      <ThemedText accessibilityRole="header" style={styles.sectionTitle}>
        Nutrition per serving
      </ThemedText>
      <View
        style={[
          styles.nutritionCard,
          { backgroundColor: theme.surface },
          isDark
            ? // Dark: surface sits close to the page; a brighter edge lifts it.
              { borderWidth: 1, borderColor: withOpacity(theme.text, 0.16) }
            : Shadows.small,
        ]}
      >
        <NutritionStat
          label="Calories"
          amount={Math.round(nutrition.calories)}
          unit="kcal"
        />
        {nutrition.protein != null && (
          <NutritionStat
            label="Protein"
            amount={Math.round(nutrition.protein)}
            unit="g"
            color={theme.proteinAccent}
          />
        )}
        {nutrition.carbs != null && (
          <NutritionStat
            label="Carbs"
            amount={Math.round(nutrition.carbs)}
            unit="g"
            color={theme.carbsAccent}
          />
        )}
        {nutrition.fat != null && (
          <NutritionStat
            label="Fat"
            amount={Math.round(nutrition.fat)}
            unit="g"
            color={theme.fatAccent}
          />
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    marginBottom: Spacing.xl,
  },
  sectionTitle: {
    fontSize: 18,
    lineHeight: 24,
    fontFamily: FontFamily.semiBold,
    marginBottom: Spacing.md,
  },
  nutritionCard: {
    flexDirection: "row",
    borderRadius: BorderRadius.card,
    paddingVertical: Spacing.lg,
    paddingHorizontal: Spacing.md,
  },
  stat: {
    flex: 1,
    alignItems: "center",
    gap: Spacing.xs,
  },
  statValue: {
    fontSize: 20,
    lineHeight: 26,
    fontFamily: FontFamily.semiBold,
  },
  statUnit: {
    fontSize: 13,
    fontFamily: FontFamily.medium,
  },
  statLabelRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  statDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  statLabel: {
    fontSize: 13,
    lineHeight: 18,
    fontFamily: FontFamily.regular,
  },
});
