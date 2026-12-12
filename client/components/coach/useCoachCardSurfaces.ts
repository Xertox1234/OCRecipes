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
import { AccessibilityInfo, Keyboard } from "react-native";
import type { BottomSheetModal } from "@gorhom/bottom-sheet";
import { useHaptics } from "@/hooks/useHaptics";
import type { CoachBlock } from "@shared/schemas/coach-blocks";
import {
  isPinnable,
  pinKey,
  pinReducer,
  type CardSurfacesContext,
} from "./card-surface-utils";

export interface CardSheetTarget {
  block: CoachBlock;
  /** Left out for the pinned strip's card: it has no taps to report. */
  messageId?: number;
  blockIndex?: number;
}

export function useCoachCardSurfaces(conversationId: number | null) {
  const haptics = useHaptics();
  const [pinned, dispatch] = useReducer(pinReducer, null);
  // A new object on every open, so opening the same card again presents it
  // again. Never cleared on dismiss: the modal unmounts its content itself,
  // and clearing could land after a second open made during the close
  // animation and leave that sheet empty (review 2026-12-11).
  const [sheetTarget, setSheetTarget] = useState<CardSheetTarget | null>(null);
  const sheetRef = useRef<BottomSheetModal | null>(null);
  // Set by a tap, read by the effect below: only the user's own pin or unpin
  // is announced, not the one a conversation change makes.
  const userChangedPin = useRef(false);

  useEffect(() => {
    dispatch({ type: "conversation", conversationId });
  }, [conversationId]);

  // Present after the target is in state, so the sheet opens with its card.
  useEffect(() => {
    if (sheetTarget) sheetRef.current?.present();
  }, [sheetTarget]);

  const pinnedKey = pinned?.key ?? null;
  useEffect(() => {
    if (!userChangedPin.current) return;
    userChangedPin.current = false;
    haptics.selection();
    AccessibilityInfo.announceForAccessibility(
      pinnedKey ? "Pinned above the message box" : "Unpinned",
    );
  }, [pinnedKey, haptics]);

  // Stable across pins: the reducer decides pin or unpin, so every message
  // row keeps the same object and only the rows whose card changed redraw.
  const onTogglePin = useCallback(
    (messageId: number, blockIndex: number, block: CoachBlock) => {
      if (conversationId === null || !isPinnable(block)) return;
      userChangedPin.current = true;
      dispatch({
        type: "toggle",
        card: {
          key: pinKey(messageId, blockIndex),
          messageId,
          blockIndex,
          conversationId,
          block,
        },
      });
    },
    [conversationId],
  );

  const openSheet = useCallback((target: CardSheetTarget) => {
    // The message box may have the keyboard up; the sheet covers it.
    Keyboard.dismiss();
    setSheetTarget(target);
  }, []);

  const onOpen = useCallback(
    (messageId: number, blockIndex: number, block: CoachBlock) =>
      openSheet({ block, messageId, blockIndex }),
    [openSheet],
  );

  const surfaces = useMemo<CardSurfacesContext>(
    () => ({ onOpen, onTogglePin }),
    [onOpen, onTogglePin],
  );

  const openPinned = useCallback(() => {
    if (pinned) openSheet({ block: pinned.block });
  }, [pinned, openSheet]);

  const unpin = useCallback(() => {
    if (!pinned) return;
    userChangedPin.current = true;
    dispatch({ type: "unpin", key: pinned.key });
  }, [pinned]);

  return { pinned, surfaces, openPinned, unpin, sheetRef, sheetTarget };
}
