import React from "react";
import { StyleSheet, View } from "react-native";

import { ThemedText } from "@/components/ThemedText";
import { useTheme } from "@/hooks/useTheme";
import { Spacing } from "@/constants/theme";
import { formatStat } from "./display-utils";

export type StatAccent = "none" | "calories" | "protein" | "carbs" | "fat";

interface StatProps {
  label: string;
  /** Read aloud instead of `label`. */
  spokenLabel?: string;
  value: number;
  unit?: string;
  /** Spoken unit when it differs from the shown one ("grams" for "g"). */
  spokenUnit?: string;
  decimals?: number;
  accent?: StatAccent;
  size?: "sm" | "lg";
  /** An outline of its own, as one of a row. */
  tile?: boolean;
}

/** One number with its unit and label, e.g. "~650 kcal" or "Protein 30 g". */
export function Stat({
  label,
  spokenLabel = label,
  value,
  unit,
  spokenUnit,
  decimals = 0,
  accent = "none",
  size = "sm",
  tile,
}: StatProps) {
  const { theme } = useTheme();
  const accentColor = {
    none: theme.textSecondary,
    calories: theme.calorieAccent,
    protein: theme.proteinAccent,
    carbs: theme.carbsAccent,
    fat: theme.fatAccent,
  }[accent];
  const shown = formatStat(value, decimals);
  return (
    <View
      accessible
      accessibilityLabel={
        Number.isFinite(value)
          ? `${spokenLabel}, ${shown}${unit ? ` ${spokenUnit ?? unit}` : ""}`
          : `${spokenLabel}, no value`
      }
      style={[
        styles.stat,
        // No fill: the orange label is under 4.5:1 on a grey one.
        tile && [styles.tile, { borderColor: theme.border }],
      ]}
    >
      <ThemedText type="caption" style={{ color: accentColor }}>
        {label}
      </ThemedText>
      <ThemedText type={size === "lg" ? "h3" : "body"}>
        {shown}
        {unit ? (
          <ThemedText type="small" style={{ color: theme.textSecondary }}>
            {` ${unit}`}
          </ThemedText>
        ) : null}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  stat: { gap: 2 },
  tile: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 10,
    padding: Spacing.sm,
  },
});
