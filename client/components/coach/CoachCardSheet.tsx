import React, { useCallback } from "react";
import { StyleSheet, View } from "react-native";
import { BottomSheetModal, BottomSheetScrollView } from "@gorhom/bottom-sheet";

import BlockRenderer from "@/components/coach/blocks";
import { SheetHeader } from "@/components/sheet/SheetChrome";
import { useTheme } from "@/hooks/useTheme";
import { useAccessibility } from "@/hooks/useAccessibility";
import { useLocalToday } from "@/hooks/useLocalToday";
import { useSheetBackHandler } from "@/hooks/useSheetBackHandler";
import { useSheetHostProps } from "@/hooks/useSheetHostProps";
import { Spacing } from "@/constants/theme";
import { cardName } from "./card-surface-utils";
import type { CardSheetTarget } from "./useCoachCardSurfaces";

type BlockRendererProps = React.ComponentProps<typeof BlockRenderer>;

const SNAP_POINTS = ["60%", "92%"];

interface Props {
  sheetRef: React.RefObject<BottomSheetModal | null>;
  target: CardSheetTarget | null;
  onDismissed: () => void;
  /** The chat's card action handler; the sheet closes before it runs. */
  onAction: NonNullable<BlockRendererProps["onAction"]>;
  /** Card taps (Coach roadmap C2), reported as from the card in the chat. */
  onCardTap?: BlockRendererProps["onCardTap"];
}

/**
 * A Coach card opened full height over the chat (Coach roadmap M1). Modal:
 * the message box is behind the backdrop. Talking with the sheet open is
 * left for later (spec 2026-12-11-coach-card-sheet-and-pin-design.md).
 */
export default function CoachCardSheet({
  sheetRef,
  target,
  onDismissed,
  onAction,
  onCardTap,
}: Props) {
  const { theme } = useTheme();
  const { reducedMotion } = useAccessibility();
  const today = useLocalToday();
  const hostProps = useSheetHostProps({
    backgroundColor: theme.backgroundDefault,
    backdropOpacity: 0.35,
    backdropPressBehavior: "close",
  });
  // Imperative host — see useSheetBackHandler's JSDoc.
  const { onSheetChange, onSheetAnimate } = useSheetBackHandler(sheetRef);

  const close = useCallback(() => sheetRef.current?.dismiss(), [sheetRef]);
  const handleAction = useCallback(
    (action: Record<string, unknown>) => {
      sheetRef.current?.dismiss();
      onAction(action);
    },
    [sheetRef, onAction],
  );

  return (
    <BottomSheetModal
      ref={sheetRef}
      snapPoints={SNAP_POINTS}
      enableDynamicSizing={false}
      onChange={onSheetChange}
      onAnimate={onSheetAnimate}
      onDismiss={onDismissed}
      animationConfigs={reducedMotion ? { duration: 0 } : undefined}
      {...hostProps}
    >
      {target ? (
        // accessibilityViewIsModal lives on this inner View — BottomSheetModal
        // never forwards it (docs/solutions/conventions/
        // a11y-viewismodal-on-sheet-content-not-bottomsheetmodal-2026-07-02.md).
        <View style={styles.content} accessibilityViewIsModal>
          <SheetHeader title={cardName(target.block, today)} onDone={close} />
          <BottomSheetScrollView contentContainerStyle={styles.scroll}>
            <BlockRenderer
              block={target.block}
              presentation="sheet"
              onAction={handleAction}
              onCardTap={onCardTap}
              messageId={target.messageId}
              blockIndex={target.blockIndex}
            />
          </BottomSheetScrollView>
        </View>
      ) : null}
    </BottomSheetModal>
  );
}

const styles = StyleSheet.create({
  content: { flex: 1 },
  scroll: { paddingHorizontal: Spacing.lg, paddingBottom: Spacing.xl },
});
