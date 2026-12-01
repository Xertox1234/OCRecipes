import { StyleSheet, View } from "react-native";
import { useTheme } from "@/hooks/useTheme";
import { ThemedText } from "@/components/ThemedText";
import { BorderRadius, FontFamily, Spacing } from "@/constants/theme";
import type { BriefStat } from "@shared/lib/opening-brief";

/**
 * The opening brief's stat tiles. Shared by the live brief and its saved
 * row, so the tiles look the same before and after the first send. The
 * caller owns how a screen reader hears them.
 */
export default function BriefStatTiles({
  stats,
}: {
  stats: readonly BriefStat[];
}) {
  const { theme } = useTheme();
  if (stats.length === 0) return null;
  return (
    <View style={styles.stats}>
      {stats.map((stat, i) => (
        <View
          // Saved jsonb could repeat a label; the position keeps keys unique.
          key={`${i}-${stat.label}`}
          style={[styles.stat, { backgroundColor: theme.backgroundSecondary }]}
        >
          <ThemedText type="body" style={styles.statValue}>
            {stat.value}
          </ThemedText>
          <ThemedText type="caption" style={{ color: theme.textSecondary }}>
            {stat.label}
          </ThemedText>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  stats: { flexDirection: "row", gap: Spacing.sm, marginVertical: 2 },
  stat: {
    flex: 1,
    borderRadius: BorderRadius.xs,
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.sm,
  },
  statValue: { fontFamily: FontFamily.semiBold },
});
