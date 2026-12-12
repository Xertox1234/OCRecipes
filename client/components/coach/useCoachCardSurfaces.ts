// client/components/coach/useCoachCardSurfaces.ts
/**
 * The chat's side of Coach roadmap M1: which card is pinned (one at a time,
 * owner ruling 2026-12-09) and which card the sheet is showing. The pin is
 * held in memory for the open conversation only; the spec leaves keeping it
 * across launches for later.
 */
import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from "react";
import { AccessibilityInfo } from "react-native";
import type { BottomSheetModal } from "@gorhom/bottom-sheet";
import { useHaptics } from "@/hooks/useHaptics";
import type { CoachBlock } from "@shared/schemas/coach-blocks";
import type { CardSurfacesContext } from "./CoachMessageRow";
import { isPinnable, pinKey, pinReducer } from "./card-surface-utils";

export interface CardSheetTarget {
  block: CoachBlock;
  /** Left out for the pinned strip's card: it has no taps to report. */
  messageId?: number;
  blockIndex?: number;
}

export function useCoachCardSurfaces(conversationId: number | null) {
  const haptics = useHaptics();
  const [pinned, dispatch] = useReducer(pinReducer, null);
  const [sheetTarget, setSheetTarget] = useState<CardSheetTarget | null>(null);
  const sheetRef = useRef<BottomSheetModal | null>(null);

  useEffect(() => {
    dispatch({ type: "conversation", conversationId });
  }, [conversationId]);

  // Present after the target is in state, so the sheet opens with its card.
  useEffect(() => {
    if (sheetTarget) sheetRef.current?.present();
  }, [sheetTarget]);

  const onTogglePin = useCallback(
    (messageId: number, blockIndex: number, block: CoachBlock) => {
      const key = pinKey(messageId, blockIndex);
      if (pinned?.key === key) {
        dispatch({ type: "unpin", key });
        haptics.selection();
        AccessibilityInfo.announceForAccessibility("Unpinned");
        return;
      }
      if (conversationId === null || !isPinnable(block)) return;
      dispatch({ type: "pin", card: { key, conversationId, block } });
      haptics.selection();
      AccessibilityInfo.announceForAccessibility(
        "Pinned above the message box",
      );
    },
    [conversationId, haptics, pinned?.key],
  );

  const onOpen = useCallback(
    (messageId: number, blockIndex: number, block: CoachBlock) => {
      setSheetTarget({ block, messageId, blockIndex });
    },
    [],
  );

  const surfaces = useMemo<CardSurfacesContext>(
    () => ({ pinnedKey: pinned?.key ?? null, onOpen, onTogglePin }),
    [pinned?.key, onOpen, onTogglePin],
  );

  const openPinned = useCallback(() => {
    if (pinned) setSheetTarget({ block: pinned.block });
  }, [pinned]);

  const unpin = useCallback(() => {
    if (!pinned) return;
    dispatch({ type: "unpin", key: pinned.key });
    haptics.selection();
    AccessibilityInfo.announceForAccessibility("Unpinned");
  }, [pinned, haptics]);

  const onSheetDismissed = useCallback(() => setSheetTarget(null), []);

  return {
    pinned,
    surfaces,
    openPinned,
    unpin,
    sheetRef,
    sheetTarget,
    onSheetDismissed,
  };
}
