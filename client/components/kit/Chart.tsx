import React from "react";
import { StyleSheet, useWindowDimensions, View } from "react-native";
import Svg, { Line } from "react-native-svg";

import { ThemedText } from "@/components/ThemedText";
import { useTheme } from "@/hooks/useTheme";
import { FontFamily, Spacing } from "@/constants/theme";
import { formatStat } from "./display-utils";
import {
  CHART_LABELLED_BARS,
  chartGeometry,
  chartSpoken,
  numberInset,
  numberLift,
  type ChartPoint,
} from "./chart-utils";

interface ChartProps {
  /** What the bars are ("Protein by day"). */
  label: string;
  /** Oldest first. */
  points: ChartPoint[];
  goal?: number | null;
  unit: string;
  /** Spoken unit when it differs from the shown one ("grams" for "g"). */
  spokenUnit?: string;
}

const HEIGHT = 96;
const NUMBER_ROOM = 20;
const NUMBER_MAX_SCALE = 1.2;

/**
 * One bar a day, with the goal as a dashed line. A day with nothing recorded
 * has a dash, not a zero bar. One stop for screen readers, which hear each
 * day of a week, or the dates and range of a longer stretch.
 */
export function Chart({
  label,
  points,
  goal = null,
  unit,
  spokenUnit,
}: ChartProps) {
  const { theme } = useTheme();
  const fontScale = useWindowDimensions().fontScale;
  const { bars, goal: goalAt } = chartGeometry(points, goal, HEIGHT);
  const labelled = points.length <= CHART_LABELLED_BARS;
  const room = NUMBER_ROOM * Math.min(Math.max(fontScale, 1), NUMBER_MAX_SCALE);
  const number = (text: string, colour: string, lift = 0) => (
    <ThemedText
      type="caption"
      maxScale={NUMBER_MAX_SCALE}
      numberOfLines={1}
      adjustsFontSizeToFit
      style={[styles.number, { color: colour, marginBottom: lift }]}
    >
      {text}
    </ThemedText>
  );
  const first = points[0];
  const last = points[points.length - 1];
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={chartSpoken(label, points, goal, spokenUnit ?? unit)}
      style={styles.wrap}
    >
      <View style={styles.head}>
        <ThemedText type="caption" style={{ color: theme.textSecondary }}>
          {label}
        </ThemedText>
        {goal === null ? null : (
          <ThemedText type="caption" style={{ color: theme.textSecondary }}>
            {`Goal ${formatStat(goal)} ${unit}`}
          </ThemedText>
        )}
      </View>
      <View style={[styles.plot, { borderBottomColor: theme.border }]}>
        {goalAt === null ? null : (
          <GoalLine bottom={goalAt} colour={theme.textSecondary} />
        )}
        {points.map((p, i) => {
          const height = bars[i];
          const inside = height !== null && height >= room;
          return (
            <View key={i} style={styles.column}>
              {labelled && !inside
                ? number(
                    p.value === null ? "–" : formatStat(p.value),
                    p.value === null ? theme.textSecondary : theme.text,
                    numberLift(height ?? 0, goalAt, room),
                  )
                : null}
              {height === null ? null : (
                <View
                  testID="chart-bar"
                  style={[
                    styles.bar,
                    { height, backgroundColor: theme.successOnSecondary },
                    inside && {
                      paddingTop: numberInset(height, goalAt, room),
                    },
                  ]}
                >
                  {/* The line behind is covered by a bar that passes it. */}
                  {goalAt !== null && goalAt < height ? (
                    <GoalLine
                      bottom={goalAt}
                      colour={theme.backgroundRoot}
                      testID="chart-goal-on-bar"
                    />
                  ) : null}
                  {labelled && inside
                    ? number(formatStat(p.value ?? 0), theme.backgroundRoot)
                    : null}
                </View>
              )}
            </View>
          );
        })}
      </View>
      {labelled ? (
        <View style={styles.names}>
          {points.map((p, i) => (
            <ThemedText
              key={i}
              type="caption"
              maxScale={NUMBER_MAX_SCALE}
              numberOfLines={1}
              style={[styles.name, { color: theme.textSecondary }]}
            >
              {p.label}
            </ThemedText>
          ))}
        </View>
      ) : (
        <View style={styles.head}>
          <ThemedText type="caption" style={{ color: theme.textSecondary }}>
            {first?.label}
          </ThemedText>
          <ThemedText type="caption" style={{ color: theme.textSecondary }}>
            {last?.label}
          </ThemedText>
        </View>
      )}
    </View>
  );
}

function GoalLine({
  bottom,
  colour,
  testID,
}: {
  bottom: number;
  colour: string;
  testID?: string;
}) {
  return (
    <View style={[styles.goal, { bottom }]} testID={testID}>
      <Svg width="100%" height={2}>
        <Line
          x1="0"
          x2="100%"
          y1={1}
          y2={1}
          stroke={colour}
          strokeWidth={2}
          strokeDasharray="5 4"
        />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: Spacing.xs },
  head: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    columnGap: Spacing.sm,
  },
  plot: {
    height: HEIGHT,
    flexDirection: "row",
    alignItems: "flex-end",
    borderBottomWidth: 1,
  },
  goal: { position: "absolute", left: 0, right: 0, height: 2 },
  column: { flex: 1, paddingHorizontal: 2 },
  bar: {
    borderTopLeftRadius: 4,
    borderTopRightRadius: 4,
    // A recorded zero still shows as a line.
    minHeight: 2,
  },
  number: {
    fontFamily: FontFamily.semiBold,
    fontWeight: "600",
    textAlign: "center",
    paddingTop: 2,
  },
  names: { flexDirection: "row" },
  name: { flex: 1, textAlign: "center" },
});
