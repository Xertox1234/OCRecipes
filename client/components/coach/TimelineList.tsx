/**
 * Coach v2 timeline (Phase 2, PR 4): the one continuous chat as a list.
 * LegendList (Will's pick from the Samsung test, 2026-12-16) sits behind this
 * wrapper so the list library can be swapped without touching the screen.
 * Not inverted: rows are oldest first, aligned to the bottom, and the list
 * stays pinned to the newest message while the user is at the end.
 * Spec: docs/superpowers/specs/2026-12-16-coach-v2-phase2-home-design.md
 */
import React, {
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import {
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  StyleSheet,
  View,
  type ViewInstance,
} from "react-native";
import {
  LegendList,
  type LegendListRef,
  type LegendListRenderItemProps,
  type OnViewableItemsChangedInfo,
} from "@legendapp/list/react-native";

import { ThemedText } from "@/components/ThemedText";
import { useTheme } from "@/hooks/useTheme";
import { BorderRadius, Spacing } from "@/constants/theme";
import { AI_NOTICE_TEXT, type TimelineListRow } from "./ai-notice-utils";
import {
  type TimelineRow,
  isAtEnd,
  isAwayFromEnd,
  topVisibleDay,
  visibleMessageIds,
} from "./timeline-utils";
import { useKeepInView } from "./useKeepInView";

export interface TimelineListHandle {
  scrollToEnd: (animated?: boolean) => void;
  /** Call at the press, before anything opens. */
  keepInView: (heading: ViewInstance, part: ViewInstance) => void;
}

/**
 * At the list's default of 0, a row that only touches the edge counts as on
 * screen, and the row above a day opened at the top names the day before.
 */
const ON_SCREEN = { viewAreaCoveragePercentThreshold: 1 };

const NO_LINES: Readonly<Record<string, string>> = {};

type MessageRow = Extract<TimelineRow, { kind: "message" }>;

export function TimelineList({
  ref,
  rows,
  renderMessage,
  footer,
  onLoadOlder,
  onAwayFromEndChange,
  onRestAtEnd,
  onTopDayChange,
  watchedId = null,
  onWatchedVisibleChange,
  extraData,
  dayLines = NO_LINES,
  stay = false,
  past,
}: {
  ref?: React.Ref<TimelineListHandle>;
  /** Anything outside `rows` that rows draw from: a change redraws them. */
  extraData?: unknown;
  rows: TimelineListRow[];
  renderMessage: (row: MessageRow) => React.ReactElement | null;
  /**
   * What was done on a day, under its divider, by date. A new object when one
   * changes: put it in `extraData` too, or the rows drawn already keep theirs.
   */
  dayLines?: Readonly<Record<string, string>>;
  /** Something opens above the end: keep the place, don't follow the end. */
  stay?: boolean;
  /** The live exchange (a question just sent, the reply streaming in). */
  footer?: React.ReactElement | null;
  onLoadOlder: () => void;
  onAwayFromEndChange: (away: boolean) => void;
  /** The user's own scroll stopped at the end. */
  onRestAtEnd?: () => void;
  onTopDayChange: (day: string | null) => void;
  /** A message to watch: told when it comes on or leaves the screen. */
  watchedId?: number | null;
  onWatchedVisibleChange?: (visible: boolean) => void;
  /**
   * A stretch of the past: opens at a row and loads newer messages at its
   * end, which it never follows. Give each stretch its own `key`.
   */
  past?: {
    startAt: {
      index: number;
      viewPosition: number;
      /** Where a message taller than the screen is shown from. */
      viewPositionFallback?: "start";
    };
    onLoadNewer: () => void;
    /** A scroll stopped at the end of what is loaded. */
    onEnd: () => void;
  };
}) {
  const listRef = useRef<LegendListRef>(null);
  const { keep, resume, stop } = useKeepInView(listRef);
  useEffect(() => {
    if (!stay) stop();
  }, [stay, stop]);
  useImperativeHandle(ref, () => ({
    keepInView: keep,
    scrollToEnd: (animated = true) => {
      stop();
      void listRef.current?.scrollToEnd({ animated });
    },
  }));

  // As it opened: the row's index grows as older messages load above it.
  const [startAt] = useState(past?.startAt);

  // Report only changes while it scrolls, not every scroll event.
  const awayRef = useRef(false);
  const lastScroll = useRef<NativeScrollEvent | null>(null);
  const contentHeight = useRef<number | null>(null);
  const onScroll = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      lastScroll.current = e.nativeEvent;
      const away = isAwayFromEnd({
        ...e.nativeEvent,
        // Android's scroll after the chat shrank still carries the old height.
        contentSize: {
          height: contentHeight.current ?? e.nativeEvent.contentSize.height,
        },
      });
      if (away !== awayRef.current) {
        awayRef.current = away;
        onAwayFromEndChange(away);
      }
    },
    [onAwayFromEndChange],
  );

  // The chat can shrink to its end with no scroll to say so: the reply above
  // loses its buttons when a newer one comes. Growing is left to the scroll
  // that follows it, or every long answer would count as leaving.
  const onContentSizeChange = useCallback(
    (width: number, height: number) => {
      contentHeight.current = height;
      resume();
      const last = lastScroll.current;
      if (!last || !awayRef.current) return;
      if (isAwayFromEnd({ ...last, contentSize: { height } })) return;
      awayRef.current = false;
      onAwayFromEndChange(false);
    },
    [onAwayFromEndChange, resume],
  );

  const onPastEnd = past?.onEnd;
  const onScrollStop = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      // Again, changed or not: the screen counts itself at the newest once it
      // sends the list there, and a touch can stop that scroll on the way.
      onAwayFromEndChange(awayRef.current);
      if (!isAtEnd(e.nativeEvent)) return;
      onPastEnd?.();
      onRestAtEnd?.();
    },
    [onAwayFromEndChange, onPastEnd, onRestAtEnd],
  );

  const visibleRef = useRef<ReadonlySet<number>>(new Set());
  const watchedRef = useRef(false);
  const reportWatched = useCallback(() => {
    const visible = watchedId !== null && visibleRef.current.has(watchedId);
    if (visible === watchedRef.current) return;
    watchedRef.current = visible;
    onWatchedVisibleChange?.(visible);
  }, [watchedId, onWatchedVisibleChange]);
  // Another message is watched: judge it by the last report.
  useEffect(reportWatched, [reportWatched]);

  const onViewableItemsChanged = useCallback(
    ({ viewableItems }: OnViewableItemsChangedInfo<TimelineListRow>) => {
      onTopDayChange(topVisibleDay(viewableItems));
      visibleRef.current = visibleMessageIds(viewableItems);
      reportWatched();
    },
    [onTopDayChange, reportWatched],
  );

  const renderItem = useCallback(
    ({ item }: LegendListRenderItemProps<TimelineListRow>) =>
      item.kind === "day" ? (
        <DayDivider label={item.label} line={dayLines[item.day]} />
      ) : item.kind === "notice" ? (
        <AiNotice />
      ) : (
        renderMessage(item)
      ),
    [renderMessage, dayLines],
  );

  return (
    <LegendList
      ref={listRef}
      data={rows}
      keyExtractor={(row) => row.key}
      getItemType={(row) => row.kind}
      renderItem={renderItem}
      extraData={extraData}
      estimatedItemSize={90}
      // Off: a card host keeps which receipts are open, and a recycled row
      // would carry that into another message.
      recycleItems={false}
      alignItemsAtEnd
      maintainScrollAtEnd={!past && !stay}
      maintainVisibleContentPosition
      initialScrollAtEnd={!past}
      initialScrollIndex={startAt}
      onStartReached={onLoadOlder}
      onStartReachedThreshold={0.5}
      onEndReached={past?.onLoadNewer}
      onScroll={onScroll}
      onContentSizeChange={onContentSizeChange}
      onScrollBeginDrag={stop}
      onScrollEndDrag={onScrollStop}
      onMomentumScrollEnd={onScrollStop}
      viewabilityConfig={ON_SCREEN}
      onViewableItemsChanged={onViewableItemsChanged}
      ListFooterComponent={footer ?? null}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
    />
  );
}

function DayDivider({ label, line }: { label: string; line?: string }) {
  const { theme } = useTheme();
  return (
    <View
      style={styles.dayRow}
      accessible
      accessibilityRole="header"
      accessibilityLabel={line ? `${label}. ${line}` : label}
    >
      <View
        style={[styles.dayChip, { backgroundColor: theme.backgroundSecondary }]}
      >
        <ThemedText type="caption" style={{ color: theme.textSecondary }}>
          {label}
        </ThemedText>
      </View>
      {line ? (
        <ThemedText
          type="caption"
          style={[styles.noticeText, { color: theme.textSecondary }]}
        >
          {line}
        </ThemedText>
      ) : null}
    </View>
  );
}

/** Always drawn, never folded or switched off (owner ruling 2026-12-24). */
export function AiNotice() {
  const { theme } = useTheme();
  return (
    <View style={styles.noticeRow}>
      <ThemedText
        type="caption"
        style={[styles.noticeText, { color: theme.textSecondary }]}
      >
        {AI_NOTICE_TEXT}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
  },
  dayRow: {
    alignItems: "center",
    paddingVertical: Spacing.md,
    gap: Spacing.xs,
  },
  noticeRow: { alignItems: "center", paddingBottom: Spacing.md },
  noticeText: { textAlign: "center" },
  dayChip: {
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.xs,
    borderRadius: BorderRadius.chip,
  },
});
