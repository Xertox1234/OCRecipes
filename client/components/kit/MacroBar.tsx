import React from "react";
import { StyleSheet, View } from "react-native";

import { ThemedText } from "@/components/ThemedText";
import { useTheme } from "@/hooks/useTheme";
import { Spacing } from "@/constants/theme";
import {
  formatStat,
  macroSegments,
  macroSummary,
  type MacroKey,
  type Macros,
} from "./display-utils";

const LABEL: Record<MacroKey, string> = {
  protein: "Protein",
  carbs: "Carbs",
  fat: "Fat",
};

/**
 * Protein, carbs and fat as one bar split by calories, with a gram legend.
 * Colour is never the only carrier: the legend names each macro.
 */
export function MacroBar(props: Macros) {
  const { theme } = useTheme();
  const segs = macroSegments(props);
  const colour: Record<MacroKey, string> = {
    protein: theme.proteinAccent,
    carbs: theme.carbsAccent,
    fat: theme.fatAccent,
  };
  return (
    <View
      accessible
      accessibilityLabel={macroSummary(props)}
      style={styles.wrap}
    >
      <View style={[styles.bar, { backgroundColor: theme.backgroundTertiary }]}>
        {segs.map((s) =>
          s.fraction > 0 ? (
            <View
              key={s.key}
              style={{ flex: s.fraction, backgroundColor: colour[s.key] }}
            />
          ) : null,
        )}
      </View>
      <View style={styles.legend}>
        {segs.map((s) => (
          <View key={s.key} style={styles.legendItem}>
            <View style={[styles.dot, { backgroundColor: colour[s.key] }]} />
            <ThemedText type="caption">
              {LABEL[s.key]} {formatStat(s.grams)} g
            </ThemedText>
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: Spacing.xs },
  bar: {
    flexDirection: "row",
    height: 10,
    borderRadius: 5,
    overflow: "hidden",
    gap: 2,
  },
  legend: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.md },
  legendItem: { flexDirection: "row", alignItems: "center", gap: 4 },
  dot: { width: 8, height: 8, borderRadius: 4 },
});
