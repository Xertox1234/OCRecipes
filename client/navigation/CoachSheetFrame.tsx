// The Coach dressed as a full-height sheet: it slides up over the area you
// came from (docs/superpowers/specs/2026-12-15-coach-chat-sheet-design.md).
// It stays mounted on the other areas, so a reply still streaming finishes in
// the background: `useCoachStream` aborts only on unmount. SheetTabNavigator
// owns `progress`; this file draws the sheet.
import React, { createContext, useContext } from "react";
import { StyleSheet, View } from "react-native";
import Animated, {
  type SharedValue,
  useAnimatedStyle,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useTheme } from "@/hooks/useTheme";

export const SHEET_OPEN_MS = 320;
/** Room under the status bar for the grab handle, above the Coach header. */
export const SHEET_HANDLE_STRIP = 14;
const SHEET_RADIUS = 16;

const CoachSheetContext = createContext(false);

/** Top inset for the Coach header: the status bar plus the handle strip. */
export function useCoachSheetTopInset(): number {
  const insets = useSafeAreaInsets();
  const inSheet = useContext(CoachSheetContext);
  return insets.top + (inSheet ? SHEET_HANDLE_STRIP : 0);
}

export function CoachSheetFrame({
  progress,
  height,
  children,
}: {
  /** 0 = below the screen, 1 = up. */
  progress: SharedValue<number>;
  height: number;
  children: React.ReactNode;
}) {
  const { theme } = useTheme();

  const sheetStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: (1 - progress.get()) * height }],
  }));

  return (
    <CoachSheetContext.Provider value>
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
        testID="coach-sheet"
      >
        <View style={styles.clip}>{children}</View>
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
});
