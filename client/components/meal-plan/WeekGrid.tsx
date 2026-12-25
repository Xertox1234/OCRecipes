import React, { useEffect, useRef } from "react";
import {
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  View,
  useWindowDimensions,
} from "react-native";
import { Feather } from "@expo/vector-icons";
import { useContentWidth } from "@/hooks/useContentWidth";

import { PressableScale } from "@/components/PressableScale";
import { ThemedText } from "@/components/ThemedText";
import {
  BorderRadius,
  FontFamily,
  Spacing,
  withOpacity,
} from "@/constants/theme";
import { useTheme } from "@/hooks/useTheme";

import { MEAL_LABELS, type MealType } from "./meal-plan-utils";
import {
  BODY_PADDING_TOP,
  CELL_HEIGHT,
  DAY_HEADER_HEIGHT,
  GRID_MAX_FONT_SCALE,
  WeekGridCell,
  isGridTextCapped,
} from "./WeekGridCell";
import {
  GRID_COLUMN_GAP,
  GRID_LABEL_COLUMN_WIDTH,
  GRID_MEAL_TYPES,
  type GridDay,
  getDayHeaderAccessibilityLabel,
  getGridLayout,
  getInitialScrollOffset,
} from "./week-grid-utils";

const KCAL_ROW_HEIGHT = 28;

const DayHeader = React.memo(function DayHeader({
  day,
  onDayPress,
}: {
  day: GridDay;
  onDayPress: (dateStr: string) => void;
}) {
  const { theme } = useTheme();
  const dayName = day.date
    .toLocaleDateString("en-US", { weekday: "short" })
    .toUpperCase();

  return (
    <PressableScale
      scaleTo={0.97}
      onPress={() => onDayPress(day.dateStr)}
      style={[
        styles.dayHeader,
        {
          // Same treatment the date strip gives its selected day.
          backgroundColor: day.isToday
            ? theme.accentSolid
            : withOpacity(theme.text, 0.05),
        },
      ]}
      accessibilityRole="button"
      accessibilityLabel={getDayHeaderAccessibilityLabel(day)}
    >
      <ThemedText
        maxScale={GRID_MAX_FONT_SCALE}
        style={[
          styles.dayName,
          { color: day.isToday ? theme.onAccent : theme.textSecondary },
        ]}
      >
        {dayName}
      </ThemedText>
      {/* The chevron says the header opens the day; the label says it too. */}
      <View style={styles.dayNumRow}>
        <ThemedText
          maxScale={GRID_MAX_FONT_SCALE}
          style={[
            styles.dayNum,
            { color: day.isToday ? theme.onAccent : theme.text },
          ]}
        >
          {day.date.getDate()}
        </ThemedText>
        <Feather
          name="chevron-right"
          size={12}
          color={day.isToday ? theme.onAccent : theme.textSecondary}
          accessibilityElementsHidden
          importantForAccessibility="no"
        />
      </View>
    </PressableScale>
  );
});

/**
 * The Plan tab's week: meal labels fixed on the left, seven day columns
 * scrolling sideways (three visible plus a peek of the next on a phone, five
 * on a tablet), and each day's
 * planned calories along the bottom. Opens on today's column.
 */
export function WeekGrid({
  days,
  onAddPress,
  onDayPress,
}: {
  days: GridDay[];
  onAddPress: (dateStr: string, mealType: MealType) => void;
  onDayPress: (dateStr: string) => void;
}) {
  const { theme } = useTheme();
  const { fontScale } = useWindowDimensions();
  const contentWidth = useContentWidth();
  const {
    columnWidth,
    stride: columnStride,
    endPadding,
  } = getGridLayout(contentWidth);
  const scrollRef = useRef<ScrollViewInstance>(null);

  // Open on today's column, and again whenever the week itself changes. The
  // offset depends only on which week is shown, where today falls in it and
  // the column width, so a meal added to the same week never yanks the grid
  // back while the user is looking at Friday.
  const firstDateStr = days[0]?.dateStr;
  const initialOffset = getInitialScrollOffset(days, contentWidth);
  useEffect(() => {
    scrollRef.current?.scrollTo({ x: initialOffset, animated: false });
  }, [firstDateStr, initialOffset]);

  return (
    <View>
      {/* The grid caps text at GRID_MAX_FONT_SCALE; past it, say where the
          full-size text is. Above the grid so it is not off-screen. Screen
          readers already get full labels, so it is hidden from them. */}
      {isGridTextCapped(fontScale) ? (
        <View
          testID="week-grid-large-text-hint"
          style={styles.largeTextHint}
          accessible={false}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          <ThemedText type="small" style={{ color: theme.textSecondary }}>
            Text is kept small here. Tap a day to see it at full size.
          </ThemedText>
        </View>
      ) : null}
      <View style={styles.grid}>
        {/* Row labels. Every cell's own label names its meal, so this column
          is visual only. */}
        <View
          style={styles.labelColumn}
          accessible={false}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          <View style={styles.labelHeaderSpacer} />
          {GRID_MEAL_TYPES.map((mealType) => (
            <View key={mealType} style={styles.rowLabel}>
              <ThemedText
                maxScale={GRID_MAX_FONT_SCALE}
                style={[styles.rowLabelText, { color: theme.text }]}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.8}
              >
                {MEAL_LABELS[mealType]}
              </ThemedText>
            </View>
          ))}
          <View style={[styles.kcalLabel, { borderTopColor: theme.border }]}>
            <ThemedText
              maxScale={GRID_MAX_FONT_SCALE}
              style={[styles.rowLabelText, { color: theme.text }]}
            >
              kcal
            </ThemedText>
          </View>
        </View>

        <ScrollView
          ref={scrollRef}
          testID="week-grid-scroll"
          horizontal
          showsHorizontalScrollIndicator={false}
          contentOffset={{ x: initialOffset, y: 0 }}
          snapToInterval={columnStride}
          decelerationRate="fast"
          // Off-screen day columns must stay reachable by screen readers.
          removeClippedSubviews={false}
          contentContainerStyle={[styles.columns, { paddingRight: endPadding }]}
        >
          {days.map((day) => (
            <View key={day.dateStr} style={{ width: columnWidth }}>
              <DayHeader day={day} onDayPress={onDayPress} />
              {GRID_MEAL_TYPES.map((mealType) => (
                <View key={mealType} style={styles.cellSlot}>
                  <WeekGridCell
                    day={day}
                    mealType={mealType}
                    onAddPress={onAddPress}
                    onDayPress={onDayPress}
                  />
                </View>
              ))}
              {/* The header's label already speaks the day's total. */}
              <View
                style={[styles.kcalCell, { borderTopColor: theme.border }]}
                accessible={false}
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
              >
                <ThemedText
                  maxScale={GRID_MAX_FONT_SCALE}
                  style={[
                    styles.kcalText,
                    {
                      color:
                        day.calories > 0 ? theme.text : theme.textSecondary,
                    },
                  ]}
                >
                  {day.calories > 0
                    ? day.calories.toLocaleString("en-US")
                    : "–"}
                </ThemedText>
              </View>
            </View>
          ))}
        </ScrollView>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  grid: {
    flexDirection: "row",
  },
  largeTextHint: {
    paddingHorizontal: Spacing.lg,
    paddingBottom: Spacing.sm,
  },
  labelColumn: {
    width: GRID_LABEL_COLUMN_WIDTH,
    paddingLeft: Spacing.lg,
  },
  labelHeaderSpacer: {
    height: DAY_HEADER_HEIGHT,
  },
  // A label starts on its row's title line, not in the middle of the cell.
  rowLabel: {
    height: CELL_HEIGHT,
    marginTop: GRID_COLUMN_GAP,
    paddingTop: BODY_PADDING_TOP,
  },
  rowLabelText: {
    fontSize: 11,
    fontFamily: FontFamily.semiBold,
  },
  // The totals row sits under a hairline that runs the width of the grid.
  kcalLabel: {
    height: KCAL_ROW_HEIGHT,
    marginTop: GRID_COLUMN_GAP,
    justifyContent: "center",
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  columns: {
    gap: GRID_COLUMN_GAP,
  },
  dayHeader: {
    height: DAY_HEADER_HEIGHT,
    borderRadius: BorderRadius.sm,
    alignItems: "center",
    justifyContent: "center",
    gap: 2,
  },
  dayName: {
    fontSize: 11,
    lineHeight: 14,
    fontFamily: FontFamily.medium,
  },
  dayNumRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 1,
  },
  dayNum: {
    fontSize: 16,
    lineHeight: 20,
    fontFamily: FontFamily.semiBold,
  },
  cellSlot: {
    marginTop: GRID_COLUMN_GAP,
  },
  // Reaches across the gap to the next column so the hairline is unbroken;
  // the padding keeps the figure centred on its own column.
  kcalCell: {
    height: KCAL_ROW_HEIGHT,
    marginTop: GRID_COLUMN_GAP,
    marginRight: -GRID_COLUMN_GAP,
    paddingRight: GRID_COLUMN_GAP,
    alignItems: "center",
    justifyContent: "center",
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  kcalText: {
    fontSize: 12,
    fontFamily: FontFamily.semiBold,
    fontVariant: ["tabular-nums"],
  },
});
