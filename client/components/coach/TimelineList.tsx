/**
 * Coach v2 timeline (Phase 2, PR 4): the one continuous chat as a list.
 * LegendList (Will's pick from the Samsung test, 2026-12-16) sits behind this
 * wrapper so the list library can be swapped without touching the screen.
 * Not inverted: rows are oldest first, aligned to the bottom, and the list
 * stays pinned to the newest message while the user is at the end.
 * Spec: docs/superpowers/specs/2026-12-16-coach-v2-phase2-home-design.md
 */
import React, { useCallback, useImperativeHandle, useRef } from "react";
import {
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  StyleSheet,
  View,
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
import {
  type TimelineRow,
  isAwayFromEnd,
  topVisibleDay,
} from "./timeline-utils";

export interface TimelineListHandle {
  scrollToEnd: (animated?: boolean) => void;
}

type MessageRow = Extract<TimelineRow, { kind: "message" }>;

export function TimelineList({
  ref,
  rows,
  renderMessage,
  footer,
  onLoadOlder,
  onAwayFromEndChange,
  onTopDayChange,
  extraData,
}: {
  ref?: React.Ref<TimelineListHandle>;
  /** Anything outside `rows` that rows draw from: a change redraws them. */
  extraData?: unknown;
  rows: TimelineRow[];
  renderMessage: (row: MessageRow) => React.ReactElement | null;
  /** The live exchange (a question just sent, the reply streaming in). */
  footer?: React.ReactElement | null;
  onLoadOlder: () => void;
  onAwayFromEndChange: (away: boolean) => void;
  onTopDayChange: (day: string | null) => void;
}) {
  const listRef = useRef<LegendListRef>(null);
  useImperativeHandle(ref, () => ({
    scrollToEnd: (animated = true) => {
      void listRef.current?.scrollToEnd({ animated });
    },
  }));

  // Report only changes, not every scroll event.
  const awayRef = useRef(false);
  const onScroll = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      const away = isAwayFromEnd(e.nativeEvent);
      if (away !== awayRef.current) {
        awayRef.current = away;
        onAwayFromEndChange(away);
      }
    },
    [onAwayFromEndChange],
  );

  const onViewableItemsChanged = useCallback(
    ({ viewableItems }: OnViewableItemsChangedInfo<TimelineRow>) => {
      onTopDayChange(topVisibleDay(viewableItems));
    },
    [onTopDayChange],
  );

  const renderItem = useCallback(
    ({ item }: LegendListRenderItemProps<TimelineRow>) =>
      item.kind === "day" ? (
        <DayDivider label={item.label} />
      ) : (
        renderMessage(item)
      ),
    [renderMessage],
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
      maintainScrollAtEnd
      maintainVisibleContentPosition
      initialScrollAtEnd
      onStartReached={onLoadOlder}
      onStartReachedThreshold={0.5}
      onScroll={onScroll}
      onViewableItemsChanged={onViewableItemsChanged}
      ListFooterComponent={footer ?? null}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
    />
  );
}

function DayDivider({ label }: { label: string }) {
  const { theme } = useTheme();
  return (
    <View style={styles.dayRow} accessibilityRole="header">
      <View
        style={[styles.dayChip, { backgroundColor: theme.backgroundSecondary }]}
      >
        <ThemedText type="caption" style={{ color: theme.textSecondary }}>
          {label}
        </ThemedText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
  },
  dayRow: { alignItems: "center", paddingVertical: Spacing.md },
  dayChip: {
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.xs,
    borderRadius: BorderRadius.chip,
  },
});
