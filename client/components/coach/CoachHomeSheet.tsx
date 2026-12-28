/**
 * The full-height sheet the new Coach home opens over the chat: the day and
 * the week (Coach v2 Phase 4). The screen holds `open` to hide the chat from
 * TalkBack, which has no accessibilityViewIsModal. The content mounts only
 * while the sheet is open.
 */
import React, { useCallback, useEffect, useRef } from "react";
import { StyleSheet, View } from "react-native";
import {
  BottomSheetModal,
  BottomSheetScrollView,
  type BottomSheetScrollViewMethods,
} from "@gorhom/bottom-sheet";
import type { SharedValue } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useKitMotion } from "@/components/kit/motion";
import { SheetHeader } from "@/components/sheet/SheetChrome";
import { useSheetBackHandler } from "@/hooks/useSheetBackHandler";
import { useSheetHostProps } from "@/hooks/useSheetHostProps";
import { useTheme } from "@/hooks/useTheme";
import { useWindowTopInset } from "@/lib/page-place";
import { SheetPill } from "@/navigation/PagePill";
import { Spacing } from "@/constants/theme";
import { useCoverableSheet } from "./useCoverableSheet";
import type { WeekScrollRef } from "./useMealDrag";

const SNAP_POINTS = ["92%"];

export function CoachHomeSheet({
  title,
  open,
  onClosed,
  onOpened,
  position,
  over = false,
  covered = false,
  footer,
  scrollRef,
  children,
}: {
  title: string;
  open: boolean;
  /** The sheet has gone: until then it holds the screen reader's focus. */
  onClosed: () => void;
  /** The sheet has stopped: until then its list is held at the top. */
  onOpened?: () => void;
  /**
   * Follows the sheet: 0 is open, -1 closed, between them on its way. Not
   * onAnimate, which says nothing when a closing sheet is caught and reopened.
   */
  position?: SharedValue<number>;
  /** A small sheet on top of another one, as tall as its content. */
  over?: boolean;
  /** Another sheet is on top: hidden from screen readers. */
  covered?: boolean;
  /** Stays in view under the scrolled content, and clears the screen's edge. */
  footer?: React.ReactNode;
  /** The list the content scrolls in, for content that scrolls it itself. */
  scrollRef?: WeekScrollRef;
  children: React.ReactNode;
}) {
  const { theme } = useTheme();
  const { reducedMotion } = useKitMotion();
  const insets = useSafeAreaInsets();
  const windowTop = useWindowTopInset();
  const sheetRef = useRef<BottomSheetModal>(null);
  const container = useCoverableSheet(covered);
  const hostProps = useSheetHostProps({
    backgroundColor: theme.backgroundDefault,
    backdropOpacity: 0.35,
    backdropPressBehavior: "close",
  });
  // Without `open`: present() mounts the sheet a frame later, and one
  // dismissed before that never calls onDismiss, so the chat would stay hidden
  // from TalkBack. Until the sheet animates, back is not its business.
  const { onSheetChange, onSheetAnimate } = useSheetBackHandler(sheetRef);
  const close = useCallback(() => sheetRef.current?.dismiss(), []);
  // Closed by its screen (`open` went false) or by the person (`onClosed`
  // first). Never dismissed unless presented: gorhom would then refuse to show
  // it the next time.
  const presented = useRef(false);
  useEffect(() => {
    if (open === presented.current) return;
    presented.current = open;
    if (open) sheetRef.current?.present();
    else close();
  }, [open, close]);
  const onDismiss = useCallback(() => {
    presented.current = false;
    onClosed();
  }, [onClosed]);

  const onChange = useCallback(
    (index: number) => {
      onSheetChange(index);
      if (index >= 0) onOpened?.();
    },
    [onSheetChange, onOpened],
  );

  const header = <SheetHeader title={title} onDone={close} />;
  return (
    <BottomSheetModal
      ref={sheetRef}
      containerComponent={container}
      // gorhom shrinks the sheet below by default ("switch").
      stackBehavior={over ? "push" : undefined}
      snapPoints={over ? undefined : SNAP_POINTS}
      enableDynamicSizing={over}
      // As tall as its content, but never under the clock.
      topInset={over ? windowTop : undefined}
      onChange={onChange}
      onAnimate={onSheetAnimate}
      animatedIndex={position}
      onDismiss={onDismiss}
      animationConfigs={reducedMotion ? { duration: 0 } : undefined}
      {...hostProps}
    >
      {/* On this inner View: BottomSheetModal never forwards it
          (docs/solutions/conventions/
          a11y-viewismodal-on-sheet-content-not-bottomsheetmodal-2026-07-02.md). */}
      <View
        style={over ? styles.over : styles.sheet}
        accessibilityViewIsModal={!covered}
      >
        {over ? null : header}
        {over ? null : <SheetPill onLeave={close} />}
        <BottomSheetScrollView
          ref={scrollRef as React.Ref<BottomSheetScrollViewMethods>}
          contentContainerStyle={{
            // The sheet reaches the screen's edge: clear Android's buttons.
            paddingBottom: (footer ? 0 : insets.bottom) + Spacing.xl,
          }}
        >
          {/* Inside, so the sheet's height counts it. */}
          {over ? header : null}
          <View style={styles.content}>{children}</View>
        </BottomSheetScrollView>
        {footer}
      </View>
    </BottomSheetModal>
  );
}

const styles = StyleSheet.create({
  sheet: { flex: 1 },
  // No taller than the screen allows, so that what is inside scrolls.
  over: { flexShrink: 1 },
  content: { paddingHorizontal: Spacing.lg },
});
