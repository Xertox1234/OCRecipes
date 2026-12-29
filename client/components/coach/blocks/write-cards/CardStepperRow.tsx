import React, { type ReactNode } from "react";
import { StyleSheet, View, useWindowDimensions } from "react-native";
import { ThemedText } from "@/components/ThemedText";
import { useTheme } from "@/hooks/useTheme";
import { Spacing } from "@/constants/theme";
import { rowDivider } from "../coach-card-style";
import { stackCardRow } from "./write-card-utils";

interface Props {
  label: string;
  caption: string;
  /** A line under it: more follows. */
  divided?: boolean;
  /** Less room above and below. */
  tight?: boolean;
  /** The row's `CardStepper`. */
  children: ReactNode;
}

/** A write card row with a counter: what is counted, then − value +. */
export function CardStepperRow({
  label,
  caption,
  divided,
  tight,
  children,
}: Props) {
  const { theme } = useTheme();
  // At the accessibility text sizes the counter goes under the words; side
  // by side, "Protein" broke in two.
  const stacked = stackCardRow(useWindowDimensions().fontScale);
  return (
    <View
      style={[
        styles.row,
        tight && styles.tight,
        stacked && styles.stacked,
        divided && rowDivider(theme.border),
      ]}
    >
      <View style={stacked ? undefined : styles.text}>
        <ThemedText type="body">{label}</ThemedText>
        <ThemedText type="caption" style={{ color: theme.textSecondary }}>
          {caption}
        </ThemedText>
      </View>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: Spacing.sm,
    minHeight: 44,
    paddingVertical: Spacing.sm,
  },
  tight: { paddingVertical: Spacing.xs },
  stacked: { flexDirection: "column", alignItems: "flex-start" },
  text: { flex: 1 },
});
