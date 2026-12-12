import React, { useState } from "react";
import { View, Text, StyleSheet } from "react-native";
import Svg, { Circle, Polyline } from "react-native-svg";
import { useTheme } from "@/hooks/useTheme";
import {
  BorderRadius,
  Spacing,
  withOpacity,
  FontFamily,
  MAX_FONT_SCALE_CONSTRAINED,
} from "@/constants/theme";
import { ProgressRing } from "@/components/ProgressRing";
import type {
  LayoutPanelBlock,
  LayoutPiece,
} from "@shared/schemas/coach-blocks";
import { chartNumber } from "./inline-chart-utils";
import {
  headlineText,
  noteText,
  pieceSummary,
  ratioPercent,
  seriesSegments,
  type LayoutWindow,
} from "./layout-panel-utils";

/**
 * The Coach's layout panel (roadmap C5): a title, the server-filled pieces in
 * order, and a snapshot caption. Each piece is one screen-reader stop that
 * speaks its `pieceSummary`; the panel itself is not one, so the pieces stay
 * reachable. A pair is one piece, drawn as two halves of equal width.
 */

type LayoutSingle = Extract<LayoutPiece, { figure: string }>;
type StatItem = Extract<LayoutPiece, { piece: "stat_row" }>["items"][number];

const RING_SIZE = 56;
const SPARK_H = 40;

function RingPiece({ piece }: { piece: LayoutSingle }) {
  const { theme } = useTheme();
  if (piece.value.kind !== "ratio") return null;
  const percent = ratioPercent(piece.value);
  return (
    <View style={styles.ringRow}>
      <ProgressRing
        size={RING_SIZE}
        strokeWidth={6}
        progress={Math.min(Math.max(percent / 100, 0), 1)}
        trackColor={withOpacity(theme.textSecondary, 0.25)}
        // Neutral: the server sends no verdict, so colour says nothing.
        strokeColor={theme.link}
      >
        <Text
          style={[styles.ringValue, { color: theme.text }]}
          numberOfLines={1}
          adjustsFontSizeToFit
          maxFontSizeMultiplier={1.2}
        >
          {`${percent}%`}
        </Text>
      </ProgressRing>
      <View style={styles.ringText}>
        <Text
          style={[styles.label, { color: theme.text }]}
          numberOfLines={2}
          maxFontSizeMultiplier={MAX_FONT_SCALE_CONSTRAINED}
        >
          {piece.label}
        </Text>
        <Text
          style={[styles.small, { color: theme.textSecondary }]}
          maxFontSizeMultiplier={MAX_FONT_SCALE_CONSTRAINED}
        >
          of goal
        </Text>
      </View>
    </View>
  );
}

function TrendPiece({ piece }: { piece: LayoutSingle }) {
  const { theme } = useTheme();
  const [width, setWidth] = useState(0);
  if (piece.value.kind !== "series") return null;
  const segments = seriesSegments(piece.value.points, width, SPARK_H);
  return (
    <View>
      <Text
        style={[styles.label, { color: theme.text }]}
        numberOfLines={1}
        maxFontSizeMultiplier={MAX_FONT_SCALE_CONSTRAINED}
      >
        {piece.label}
      </Text>
      <View
        style={styles.spark}
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      >
        {width > 0 ? (
          <Svg width={width} height={SPARK_H}>
            {segments.map((seg, i) =>
              seg.length === 1 ? (
                <Circle
                  key={i}
                  cx={seg[0].x}
                  cy={seg[0].y}
                  r={2.5}
                  fill={theme.link}
                />
              ) : (
                <Polyline
                  key={i}
                  points={seg.map((p) => `${p.x},${p.y}`).join(" ")}
                  fill="none"
                  stroke={theme.link}
                  strokeWidth={2}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              ),
            )}
          </Svg>
        ) : null}
      </View>
    </View>
  );
}

function SinglePiece({
  piece,
  window,
}: {
  piece: LayoutSingle;
  window: LayoutWindow;
}) {
  const { theme } = useTheme();
  const v = piece.value;
  switch (piece.piece) {
    case "headline":
      return v.kind === "count" || v.kind === "scalar" ? (
        <Text
          style={[styles.headline, { color: theme.text }]}
          maxFontSizeMultiplier={MAX_FONT_SCALE_CONSTRAINED}
        >
          {headlineText(piece.figure, piece.label, v)}
        </Text>
      ) : null;
    case "ring":
      return <RingPiece piece={piece} />;
    case "trend":
      return <TrendPiece piece={piece} />;
    case "note":
      return v.kind === "days" ? (
        <Text
          style={[styles.note, { color: theme.text }]}
          maxFontSizeMultiplier={MAX_FONT_SCALE_CONSTRAINED}
        >
          {noteText(piece.figure, piece.label, v.dates, window)}
        </Text>
      ) : null;
  }
}

function statValue(item: StatItem): string {
  const v = item.value;
  switch (v.kind) {
    case "scalar":
      return `${chartNumber(v.value)} ${v.unit}`;
    case "count":
      return `${v.value} of ${v.of}`;
    case "ratio":
      return `${ratioPercent(v)}%`;
  }
}

function StatRow({ items }: { items: StatItem[] }) {
  const { theme } = useTheme();
  return (
    <View style={styles.row}>
      {items.map((item, i) => (
        <View key={i} style={styles.half}>
          <Text
            style={[styles.statValue, { color: theme.text }]}
            numberOfLines={1}
            adjustsFontSizeToFit
            maxFontSizeMultiplier={MAX_FONT_SCALE_CONSTRAINED}
          >
            {statValue(item)}
          </Text>
          <Text
            style={[styles.small, { color: theme.textSecondary }]}
            numberOfLines={2}
            maxFontSizeMultiplier={MAX_FONT_SCALE_CONSTRAINED}
          >
            {item.label}
          </Text>
        </View>
      ))}
    </View>
  );
}

function PieceBody({
  piece,
  window,
}: {
  piece: LayoutPiece;
  window: LayoutWindow;
}) {
  switch (piece.piece) {
    case "pair": {
      // A half with nothing to say draws no blank column: the other half
      // then takes the full width, like a single piece.
      const items = piece.items.filter(
        (item) => pieceSummary(item, window) !== "",
      );
      if (items.length === 1) {
        return <SinglePiece piece={items[0]} window={window} />;
      }
      return (
        <View style={styles.row}>
          {items.map((item, i) => (
            <View key={i} style={styles.half} testID="layout-panel-half">
              <SinglePiece piece={item} window={window} />
            </View>
          ))}
        </View>
      );
    }
    case "stat_row":
      return <StatRow items={piece.items} />;
    default:
      return <SinglePiece piece={piece} window={window} />;
  }
}

const LayoutPanel = React.memo(function LayoutPanel({
  block,
}: {
  block: LayoutPanelBlock;
}) {
  const { theme } = useTheme();
  // A piece with nothing to say draws nothing either: leave it out, so no
  // screen-reader stop is empty.
  const pieces = block.pieces
    .map((piece) => ({ piece, summary: pieceSummary(piece, block.window) }))
    .filter((p) => p.summary !== "");
  return (
    <View
      style={[styles.container, { backgroundColor: theme.backgroundSecondary }]}
      testID="layout-panel"
    >
      <Text
        style={[styles.title, { color: theme.text }]}
        accessibilityRole="header"
      >
        {block.title}
      </Text>
      {pieces.map(({ piece, summary }, i) => (
        <View
          key={i}
          accessible={true}
          accessibilityLabel={summary}
          testID="layout-panel-piece"
        >
          <PieceBody piece={piece} window={block.window} />
        </View>
      ))}
      <Text style={[styles.caption, { color: theme.textSecondary }]}>
        As of the Coach&apos;s reply
      </Text>
    </View>
  );
});

export default LayoutPanel;

const styles = StyleSheet.create({
  container: {
    borderRadius: BorderRadius.sm,
    padding: Spacing.md,
    marginTop: Spacing.sm,
    gap: Spacing.md,
  },
  title: { fontFamily: FontFamily.semiBold, fontSize: 13, fontWeight: "600" },
  headline: { fontFamily: FontFamily.bold, fontSize: 20, fontWeight: "700" },
  row: { flexDirection: "row", gap: Spacing.md },
  half: { flex: 1 },
  ringRow: { flexDirection: "row", alignItems: "center", gap: Spacing.sm },
  ringText: { flex: 1 },
  ringValue: {
    fontFamily: FontFamily.bold,
    fontSize: 12,
    fontWeight: "700",
    paddingHorizontal: 6,
  },
  label: { fontFamily: FontFamily.semiBold, fontSize: 13, fontWeight: "600" },
  small: { fontFamily: FontFamily.regular, fontSize: 11 },
  statValue: { fontFamily: FontFamily.bold, fontSize: 16, fontWeight: "700" },
  spark: { height: SPARK_H, marginTop: Spacing.xs },
  note: { fontFamily: FontFamily.regular, fontSize: 13 },
  caption: { fontFamily: FontFamily.regular, fontSize: 11 },
});
