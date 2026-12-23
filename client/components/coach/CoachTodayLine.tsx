/**
 * The docked "Today" line above the new Coach home's message box (Coach v2
 * Phase 4, step 3), and the whole day it opens. It never calls the Coach, so
 * every plan gets it, also at the daily message limit.
 */
import React, { useCallback, useEffect, useRef } from "react";
import {
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
  type ViewInstance,
} from "react-native";
import { BottomSheetModal, BottomSheetScrollView } from "@gorhom/bottom-sheet";
import { useQuery } from "@tanstack/react-query";
import Animated from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ThemedText } from "@/components/ThemedText";
import { dockTransitions, useKitMotion } from "@/components/kit/motion";
import { SheetHeader } from "@/components/sheet/SheetChrome";
import { useTheme } from "@/hooks/useTheme";
import { GOALS_QUERY_KEY } from "@/hooks/useCalorieGoal";
import { useDailySummary } from "@/hooks/useDailySummary";
import { useKeyboardVisible } from "@/hooks/useKeyboardVisible";
import { useLocalToday } from "@/hooks/useLocalToday";
import { useSheetBackHandler } from "@/hooks/useSheetBackHandler";
import { useSheetHostProps } from "@/hooks/useSheetHostProps";
import { focusForScreenReader } from "@/lib/a11y-focus";
import { BorderRadius, FontFamily, Spacing } from "@/constants/theme";
import type { GoalsResponse } from "@/types/api";
import DayLog from "./blocks/DayLog";
import { liveGoals, liveTotals } from "./blocks/day-progress-utils";
import { stackCardRow } from "./blocks/write-cards/write-card-utils";
import { TODAY_LINE_FAILED, todayLine } from "./today-line-utils";

const SNAP_POINTS = ["92%"];

export default function CoachTodayLine({
  hidden,
  open,
  onOpenChange,
}: {
  /** Today's day log is on screen already. */
  hidden: boolean;
  /**
   * The day is open over the chat. The screen holds this to hide the chat
   * from TalkBack, which has no accessibilityViewIsModal.
   */
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { theme } = useTheme();
  const { reducedMotion } = useKitMotion();
  const insets = useSafeAreaInsets();
  const stacked = stackCardRow(useWindowDimensions().fontScale);
  const today = useLocalToday();
  const keyboardUp = useKeyboardVisible();
  // The day log's own reads, minus the meals: logging a meal anywhere in the
  // app moves both.
  const summary = useDailySummary(today);
  const goalsQuery = useQuery<GoalsResponse>({ queryKey: GOALS_QUERY_KEY });
  const totals = liveTotals(summary.data);
  const goals = liveGoals(goalsQuery.data);
  // Failed, or offline with nothing saved (the read waits), as in the day log.
  const failed = [summary, goalsQuery].some(
    (read) => read.isError || (read.isPending && read.fetchStatus === "paused"),
  );
  // Nothing while the numbers load: a "0" would be untrue.
  const loaded =
    totals && goals
      ? todayLine(totals, goals)
      : failed
        ? TODAY_LINE_FAILED
        : null;
  const line = hidden || keyboardUp ? null : loaded;

  const lineRef = useRef<ViewInstance>(null);
  const sheetRef = useRef<BottomSheetModal>(null);
  const hostProps = useSheetHostProps({
    backgroundColor: theme.backgroundDefault,
    backdropOpacity: 0.35,
    backdropPressBehavior: "close",
  });
  // Imperative host: see useSheetBackHandler's JSDoc.
  const { onSheetChange, onSheetAnimate } = useSheetBackHandler(sheetRef);
  const close = useCallback(() => sheetRef.current?.dismiss(), []);
  const present = () => {
    sheetRef.current?.present();
    onOpenChange(true);
  };
  // Once the sheet has gone: until then it holds the screen reader's focus.
  const onDismiss = useCallback(() => onOpenChange(false), [onOpenChange]);
  // Focus goes back after the render that shows TalkBack the chat again: a
  // hidden line cannot take it.
  const wasOpen = useRef(open);
  useEffect(() => {
    if (wasOpen.current && !open) focusForScreenReader(lineRef);
    wasOpen.current = open;
  }, [open]);

  const { entering, exiting } = dockTransitions(reducedMotion);
  const bar =
    line && line.fraction !== null ? (
      <View
        style={[
          styles.track,
          stacked && styles.trackStacked,
          { backgroundColor: theme.border },
        ]}
      >
        <View
          style={[
            styles.fill,
            {
              width: `${line.fraction * 100}%`,
              backgroundColor: theme.success,
            },
          ]}
        />
      </View>
    ) : null;

  return (
    <>
      {line ? (
        <Animated.View entering={entering} exiting={exiting}>
          <Pressable
            ref={lineRef}
            onPress={present}
            accessibilityRole="button"
            accessibilityLabel={line.spoken}
            accessibilityHint="Opens your day"
            style={({ pressed }) => [
              styles.line,
              stacked && styles.lineStacked,
              { backgroundColor: theme.backgroundSecondary },
              pressed && styles.pressed,
            ]}
            testID="coach-today-line"
          >
            <ThemedText type="small" style={styles.strong}>
              Today
            </ThemedText>
            {stacked ? null : bar}
            <ThemedText type="small">{line.amount}</ThemedText>
            {stacked ? bar : null}
          </Pressable>
        </Animated.View>
      ) : null}
      <BottomSheetModal
        ref={sheetRef}
        snapPoints={SNAP_POINTS}
        enableDynamicSizing={false}
        onChange={onSheetChange}
        onAnimate={onSheetAnimate}
        onDismiss={onDismiss}
        animationConfigs={reducedMotion ? { duration: 0 } : undefined}
        {...hostProps}
      >
        {/* On this inner View: BottomSheetModal never forwards it
            (docs/solutions/conventions/
            a11y-viewismodal-on-sheet-content-not-bottomsheetmodal-2026-07-02.md). */}
        <View style={styles.sheet} accessibilityViewIsModal>
          <SheetHeader title="Today" onDone={close} />
          <BottomSheetScrollView
            contentContainerStyle={{
              paddingHorizontal: Spacing.lg,
              // The sheet reaches the screen's edge: clear Android's buttons.
              paddingBottom: insets.bottom + Spacing.xl,
            }}
          >
            <DayLog date={today} canAct />
          </BottomSheetScrollView>
        </View>
      </BottomSheetModal>
    </>
  );
}

const styles = StyleSheet.create({
  line: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    columnGap: Spacing.md,
    minHeight: 44,
    marginHorizontal: Spacing.lg,
    marginTop: Spacing.xs,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.xs,
    borderRadius: BorderRadius.card,
  },
  lineStacked: {
    flexWrap: "wrap",
    alignContent: "center",
    rowGap: Spacing.xs,
    paddingVertical: Spacing.sm,
  },
  pressed: { opacity: 0.6 },
  strong: { fontFamily: FontFamily.semiBold, fontWeight: "600" },
  track: { flex: 1, height: 6, borderRadius: 3, overflow: "hidden" },
  // Its own row under the words at the accessibility text sizes.
  trackStacked: { flex: 0, width: "100%" },
  fill: { height: "100%", borderRadius: 3 },
  sheet: { flex: 1 },
});
