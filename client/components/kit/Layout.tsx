import React from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";

import { ThemedText } from "@/components/ThemedText";
import { useTheme } from "@/hooks/useTheme";
import { FontFamily, Spacing } from "@/constants/theme";

type Gap = "none" | "xs" | "sm" | "md" | "lg";

const GAP: Record<Gap, number> = {
  none: 0,
  xs: Spacing.xs,
  sm: Spacing.sm,
  md: Spacing.md,
  lg: Spacing.lg,
};

interface StackProps {
  gap?: Gap;
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}

/** Children top to bottom with an even gap from the spacing scale. */
export function Stack({ gap = "sm", children, style }: StackProps) {
  return <View style={[{ gap: GAP[gap] }, style]}>{children}</View>;
}

interface RowProps extends StackProps {
  /** Spread children to both ends instead of packing them left. */
  spread?: boolean;
  wrap?: boolean;
}

/** Children side by side, vertically centred. */
export function Row({ gap = "sm", spread, wrap, children, style }: RowProps) {
  return (
    <View
      style={[
        styles.row,
        { gap: GAP[gap] },
        spread && styles.spread,
        wrap && styles.wrap,
        style,
      ]}
    >
      {children}
    </View>
  );
}

interface SectionProps {
  title?: string;
  /** "card": the Coach card's sand fill. "plain": no fill, for nesting. */
  tone?: "card" | "plain";
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}

/**
 * A titled group. `tone="card"` is today's Coach card style: the sand
 * `backgroundSecondary` fill, radius 12, no outline.
 */
export function Section({
  title,
  tone = "card",
  children,
  style,
}: SectionProps) {
  const { theme } = useTheme();
  return (
    <View
      style={[
        tone === "card" && [
          styles.card,
          { backgroundColor: theme.backgroundSecondary },
        ],
        styles.section,
        style,
      ]}
    >
      {title ? (
        <ThemedText
          type="small"
          accessibilityRole="header"
          style={[styles.title, { color: theme.textSecondary }]}
        >
          {title}
        </ThemedText>
      ) : null}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center" },
  spread: { justifyContent: "space-between" },
  wrap: { flexWrap: "wrap" },
  card: { borderRadius: 12, padding: Spacing.lg },
  section: { gap: Spacing.sm },
  title: { fontFamily: FontFamily.semiBold, fontWeight: "600" },
});
