import React from "react";
import { StyleSheet, View } from "react-native";

import { SkeletonBox, SkeletonProvider } from "@/components/SkeletonLoader";
import { useTheme } from "@/hooks/useTheme";
import { Spacing } from "@/constants/theme";

interface SkeletonCardProps {
  /** What is coming, read by screen readers: "Working out your lunch". */
  label: string;
  /** Number of text lines under the headline block. */
  lines?: number;
  /** Show a row of three tiles, as a meal estimate has. */
  tiles?: boolean;
}

/**
 * The outline of a card that is on its way, in the Coach card's sand fill.
 * Built on today's SkeletonLoader (one shared shimmer, still under Reduce
 * Motion). Announced once as busy.
 */
export function SkeletonCard({ label, lines = 2, tiles }: SkeletonCardProps) {
  const { theme } = useTheme();
  return (
    <View
      accessible
      accessibilityLabel={label}
      accessibilityState={{ busy: true }}
      style={[styles.card, { backgroundColor: theme.backgroundSecondary }]}
    >
      <SkeletonProvider>
        <SkeletonBox width="45%" height={12} />
        <SkeletonBox width="60%" height={28} borderRadius={6} />
        {tiles ? (
          <View style={styles.tiles}>
            <SkeletonBox width="31%" height={44} borderRadius={10} />
            <SkeletonBox width="31%" height={44} borderRadius={10} />
            <SkeletonBox width="31%" height={44} borderRadius={10} />
          </View>
        ) : null}
        {Array.from({ length: lines }, (_, i) => (
          <SkeletonBox
            key={i}
            width={i === lines - 1 ? "70%" : "100%"}
            height={12}
          />
        ))}
      </SkeletonProvider>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 12, padding: Spacing.lg, gap: Spacing.sm },
  tiles: { flexDirection: "row", justifyContent: "space-between" },
});
