import React, { useEffect, useRef } from "react";
import { StyleSheet, View, Text, AccessibilityInfo } from "react-native";
import { FontFamily, Spacing } from "@/constants/theme";
import { useTheme } from "@/hooks/useTheme";
import CoachMark, { COACH_MARK_GAP } from "./CoachMark";

interface CoachStatusRowProps {
  statusText: string;
  /** Announce the first value too: a step that appears under reply text
   *  mounts a fresh row, and nothing else has announced it. */
  announceOnMount?: boolean;
}

/**
 * Shared status indicator shown while the coach is thinking (before any
 * streaming text has been drained to the screen).  Used by both CoachChat
 * (full-screen) and CoachOverlayContent (modal overlay).
 */
export function CoachStatusRow({
  statusText,
  announceOnMount = false,
}: CoachStatusRowProps) {
  const { theme } = useTheme();
  const prevStatusRef = useRef(announceOnMount ? "\u0000" : "");

  // Announce phase changes (e.g. "Searching your data...") to iOS VoiceOver.
  // Skip the first value — the parent already announces "Coach is thinking..."
  // at stream start via announceForAccessibility.
  // accessibilityLiveRegion is Android-only, so we bridge manually here.
  useEffect(() => {
    if (
      statusText &&
      prevStatusRef.current !== "" &&
      statusText !== prevStatusRef.current
    ) {
      AccessibilityInfo.announceForAccessibility(statusText);
    }
    prevStatusRef.current = statusText;
  }, [statusText]);

  return (
    <View style={styles.row}>
      <CoachMark pulsing />
      <Text
        style={[styles.text, { color: theme.textSecondary }]}
        accessibilityLabel={statusText}
      >
        {statusText}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: COACH_MARK_GAP, // the reply's mark takes over in the same place
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.xs,
  },
  text: {
    fontSize: 14,
    fontStyle: "italic",
    fontFamily: FontFamily.regular,
  },
});
