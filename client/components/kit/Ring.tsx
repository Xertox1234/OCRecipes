import React from "react";
import { StyleSheet, View } from "react-native";

import { ProgressRing } from "@/components/ProgressRing";
import { ThemedText } from "@/components/ThemedText";
import { useTheme } from "@/hooks/useTheme";
import { FontFamily } from "@/constants/theme";
import { formatStat, ringState } from "./display-utils";

/** The words inside don't grow past the ring. */
const CENTRE_MAX_SCALE = 1.2;

interface RingProps {
  label: string;
  value: number;
  goal: number;
  unit: string;
  spokenUnit?: string;
  size?: number;
  /** The ring alone, a picture for a row that says the numbers itself. */
  bare?: boolean;
}

/**
 * Progress toward a goal, with what's left in the middle. Over the goal the
 * ring stays full and the centre says how far over. Reuses `ProgressRing`
 * (which already snaps under Reduce Motion).
 */
export function Ring({
  label,
  value,
  goal,
  unit,
  spokenUnit,
  size = 96,
  bare,
}: RingProps) {
  const { theme } = useTheme();
  const s = ringState(value, goal);
  const spoken = spokenUnit ?? unit;
  const hasGoal = goal > 0;
  // With no goal there is nothing "left": a dash, not a false "0 left".
  const centre = !hasGoal
    ? "–"
    : s.over
      ? formatStat(value - goal)
      : formatStat(s.remaining);
  const caption = !hasGoal ? "no goal" : `${unit} ${s.over ? "over" : "left"}`;
  const ring = {
    size,
    strokeWidth: Math.max(6, Math.round(size / 12)),
    progress: s.fraction,
    trackColor: theme.backgroundTertiary,
  };
  // The same colour over the goal: nothing beside it says why it changed.
  if (bare) return <ProgressRing {...ring} strokeColor={theme.control} />;
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      accessibilityValue={
        hasGoal
          ? {
              min: 0,
              max: goal,
              now: Math.min(Math.max(value, 0), goal),
              text: `${formatStat(value)} of ${formatStat(goal)} ${spoken}, ${centre} ${spoken} ${s.over ? "over" : "left"}`,
            }
          : { text: `${formatStat(value)} ${spoken}, no goal set` }
      }
      style={styles.wrap}
    >
      <ProgressRing
        {...ring}
        strokeColor={s.over ? theme.badgeWarningText : theme.link}
      >
        <View style={styles.centre}>
          <ThemedText
            type="body"
            maxScale={CENTRE_MAX_SCALE}
            style={styles.value}
          >
            {centre}
          </ThemedText>
          <ThemedText
            type="caption"
            maxScale={CENTRE_MAX_SCALE}
            style={{ color: theme.textSecondary }}
          >
            {caption}
          </ThemedText>
        </View>
      </ProgressRing>
      <ThemedText type="caption" style={{ color: theme.textSecondary }}>
        {label}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: "center", gap: 4 },
  centre: { alignItems: "center" },
  value: { fontFamily: FontFamily.semiBold, fontWeight: "600" },
});
