// The Coach tab dressed as a full-height sheet (docs/superpowers/specs/
// 2026-12-15-coach-chat-sheet-design.md). The Coach stays a mounted tab, so a
// reply still streaming when the sheet closes finishes in the background:
// `useCoachStream` aborts only on unmount. SheetTabNavigator owns the open /
// close state; this file draws the sheet, its grab handle and the drag.
import React, {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
} from "react";
import { BackHandler, Pressable, StyleSheet, View } from "react-native";
import Animated, {
  Easing,
  type SharedValue,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useTheme } from "@/hooks/useTheme";
import {
  progressFromDrag,
  shouldCloseSheet,
} from "@/navigation/coach-sheet-utils";

export const SHEET_OPEN_MS = 320;
const SHEET_CLOSE_MS = 240;
const SHEET_EASING = Easing.out(Easing.cubic);
/** Room under the status bar for the grab handle, above the Coach header. */
export const SHEET_HANDLE_STRIP = 14;
const HANDLE_TARGET = 44;
const SHEET_RADIUS = 16;

type SheetDrag = {
  progress: SharedValue<number>;
  height: number;
  reducedMotion: boolean;
  /** Called on the JS thread once the sheet has slid shut. */
  onClosed: () => void;
};

type CoachSheetContextValue = SheetDrag & {
  /** Drag-to-close works only on the chat itself, not on pushed screens. */
  atChatRoot: boolean;
};

type SheetPan = ReturnType<typeof usePanGesture>;

const CoachSheetContext = createContext<CoachSheetContextValue | null>(null);

/**
 * Slides the sheet shut, then hands back to the tab it covered. Callable from
 * either thread: the hand-back always runs from the timing's UI-thread
 * callback (a zero-length timing under reduced motion).
 */
function animateClose({ progress, reducedMotion, onClosed }: SheetDrag) {
  "worklet";
  progress.set(
    withTiming(
      0,
      {
        duration: reducedMotion ? 0 : SHEET_CLOSE_MS,
        easing: SHEET_EASING,
      },
      (finished) => {
        if (finished) scheduleOnRN(onClosed);
      },
    ),
  );
}

/**
 * A downward drag that closes the sheet: from the handle, and from the Coach
 * header (`useCoachSheetDrag`). Vertical only, so taps on header buttons and
 * horizontal scrolls inside it are left alone. A drag may grab the sheet while
 * it is still sliding up.
 */
function useSheetPan(sheet: CoachSheetContextValue | null): SheetPan {
  const start = useSharedValue(1);
  return usePanGesture({
    enabled: sheet !== null && sheet.atChatRoot,
    activeOffsetY: [-8, 8],
    failOffsetX: [-12, 12],
    onActivate: () => {
      if (!sheet) return;
      cancelAnimation(sheet.progress);
      start.set(sheet.progress.get());
    },
    onUpdate: (e) => {
      if (!sheet) return;
      sheet.progress.set(
        progressFromDrag({
          startProgress: start.get(),
          translationY: e.translationY,
          height: sheet.height,
        }),
      );
    },
    onDeactivate: (e) => {
      if (!sheet) return;
      if (
        shouldCloseSheet({
          progress: sheet.progress.get(),
          velocityY: e.velocityY,
        })
      ) {
        animateClose(sheet);
      } else if (sheet.reducedMotion) {
        sheet.progress.set(1);
      } else {
        sheet.progress.set(withSpring(1, { damping: 26, stiffness: 260 }));
      }
    },
  });
}

/**
 * The sheet's drag for the Coach header to wrap itself in. Outside the sheet
 * (a test, a pushed screen) it is a disabled gesture, so the header can always
 * wrap itself without asking where it is.
 */
export function useCoachSheetDrag(): SheetPan {
  return useSheetPan(useContext(CoachSheetContext));
}

/** Top inset for the Coach header: the status bar plus the handle strip. */
export function useCoachSheetTopInset(): number {
  const insets = useSafeAreaInsets();
  const inSheet = useContext(CoachSheetContext) !== null;
  return insets.top + (inSheet ? SHEET_HANDLE_STRIP : 0);
}

export function CoachSheetFrame({
  open,
  progress,
  height,
  atChatRoot,
  reducedMotion,
  onClosed,
  children,
}: CoachSheetContextValue & {
  /** The Coach tab has focus. Closed, it stays mounted and hidden. */
  open: boolean;
  children: React.ReactNode;
}) {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  // Stable, so the chat under it does not re-render with every navigator one.
  const sheet = useMemo<CoachSheetContextValue>(
    () => ({ progress, height, atChatRoot, reducedMotion, onClosed }),
    [progress, height, atChatRoot, reducedMotion, onClosed],
  );
  const handlePan = useSheetPan(sheet);
  const close = () => animateClose(sheet);

  // Android back on the chat itself closes the sheet, to the tab it covered
  // (not the first tab); on a pushed screen the stack pops as usual. Only
  // while the sheet is open — it stays mounted when closed — and registered
  // once per opening, so a modal opened inside the chat later registers after
  // it and gets back first. The listener reads the latest close from a ref.
  const closeRef = useRef(close);
  useLayoutEffect(() => {
    closeRef.current = close;
  });
  const backCloses = open && atChatRoot;
  useEffect(() => {
    if (!backCloses) return undefined;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      closeRef.current();
      return true;
    });
    return () => sub.remove();
  }, [backCloses]);

  const sheetStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: (1 - progress.get()) * height }],
  }));

  return (
    <CoachSheetContext.Provider value={sheet}>
      <Animated.View
        style={[
          styles.sheet,
          // The top edge where the sheet meets the tab behind it.
          {
            backgroundColor: theme.backgroundDefault,
            shadowColor: "#000", // hardcoded — shadow colour is always black
          },
          sheetStyle,
        ]}
        // VoiceOver's two-finger scrub closes the sheet from the chat.
        onAccessibilityEscape={atChatRoot ? close : undefined}
        testID="coach-sheet"
      >
        <View style={styles.clip}>{children}</View>
        {atChatRoot ? (
          // The strip passes touches through: it overlaps the top of the
          // header, whose buttons must stay tappable. Only the handle itself
          // takes a tap or a drag.
          <View
            style={[styles.handleZone, { top: insets.top }]}
            pointerEvents="box-none"
          >
            <GestureDetector gesture={handlePan}>
              <Pressable
                onPress={close}
                accessibilityRole="button"
                accessibilityLabel="Close Coach"
                accessibilityHint="Returns to the screen you were on"
                style={styles.handleTarget}
              >
                <View
                  style={[
                    styles.handle,
                    { backgroundColor: theme.textSecondary },
                  ]}
                />
              </Pressable>
            </GestureDetector>
          </View>
        ) : null}
      </Animated.View>
    </CoachSheetContext.Provider>
  );
}

const styles = StyleSheet.create({
  sheet: {
    flex: 1,
    borderTopLeftRadius: SHEET_RADIUS,
    borderTopRightRadius: SHEET_RADIUS,
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.12,
    shadowRadius: 12,
    elevation: 12,
  },
  clip: {
    flex: 1,
    overflow: "hidden",
    borderTopLeftRadius: SHEET_RADIUS,
    borderTopRightRadius: SHEET_RADIUS,
  },
  // Centred, narrow: the header's title sits left and its buttons right.
  handleZone: {
    position: "absolute",
    left: 0,
    right: 0,
    alignItems: "center",
  },
  handleTarget: {
    width: 120,
    height: HANDLE_TARGET,
    alignItems: "center",
    paddingTop: SHEET_HANDLE_STRIP / 2 - 2,
  },
  handle: { width: 38, height: 5, borderRadius: 3, opacity: 0.45 },
});
