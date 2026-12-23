/**
 * The full-height sheet the new Coach home opens over the chat: the day and
 * the week (Coach v2 Phase 4). The screen holds `open` to hide the chat from
 * TalkBack, which has no accessibilityViewIsModal. The content mounts only
 * while the sheet is open.
 */
import React, { useCallback, useEffect, useRef } from "react";
import { StyleSheet, View } from "react-native";
import { BottomSheetModal, BottomSheetScrollView } from "@gorhom/bottom-sheet";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useKitMotion } from "@/components/kit/motion";
import { SheetHeader } from "@/components/sheet/SheetChrome";
import { useSheetBackHandler } from "@/hooks/useSheetBackHandler";
import { useSheetHostProps } from "@/hooks/useSheetHostProps";
import { useTheme } from "@/hooks/useTheme";
import { Spacing } from "@/constants/theme";

const SNAP_POINTS = ["92%"];

export function CoachHomeSheet({
  title,
  open,
  onClosed,
  children,
}: {
  title: string;
  open: boolean;
  /** The sheet has gone: until then it holds the screen reader's focus. */
  onClosed: () => void;
  children: React.ReactNode;
}) {
  const { theme } = useTheme();
  const { reducedMotion } = useKitMotion();
  const insets = useSafeAreaInsets();
  const sheetRef = useRef<BottomSheetModal>(null);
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
  useEffect(() => {
    if (open) sheetRef.current?.present();
  }, [open]);

  return (
    <BottomSheetModal
      ref={sheetRef}
      snapPoints={SNAP_POINTS}
      enableDynamicSizing={false}
      onChange={onSheetChange}
      onAnimate={onSheetAnimate}
      onDismiss={onClosed}
      animationConfigs={reducedMotion ? { duration: 0 } : undefined}
      {...hostProps}
    >
      {/* On this inner View: BottomSheetModal never forwards it
          (docs/solutions/conventions/
          a11y-viewismodal-on-sheet-content-not-bottomsheetmodal-2026-07-02.md). */}
      <View style={styles.sheet} accessibilityViewIsModal>
        <SheetHeader title={title} onDone={close} />
        <BottomSheetScrollView
          contentContainerStyle={{
            paddingHorizontal: Spacing.lg,
            // The sheet reaches the screen's edge: clear Android's buttons.
            paddingBottom: insets.bottom + Spacing.xl,
          }}
        >
          {children}
        </BottomSheetScrollView>
      </View>
    </BottomSheetModal>
  );
}

const styles = StyleSheet.create({ sheet: { flex: 1 } });
