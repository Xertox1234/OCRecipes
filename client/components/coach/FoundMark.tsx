/**
 * Coach v2: the outline around the message a search went to (Phase 5, step 4),
 * drawn over it so that nothing moves.
 */
import React, { useEffect, useRef } from "react";
import { StyleSheet, View, type ViewInstance } from "react-native";

import { BorderRadius } from "@/constants/theme";
import { useTheme } from "@/hooks/useTheme";
import { focusForScreenReader } from "@/lib/a11y-focus";

/** The list has settled at the message by then. */
const SETTLED_MS = 300;

export function FoundMark({
  label,
  claimFocus,
}: {
  label: string;
  /**
   * True the first time after a jump: the list draws the row again when it is
   * scrolled back to, and the focus must not go there then.
   */
  claimFocus: () => boolean;
}) {
  const { theme } = useTheme();
  const strip = useRef<ViewInstance>(null);
  useEffect(() => {
    const timer = setTimeout(() => {
      if (claimFocus()) focusForScreenReader(strip);
    }, SETTLED_MS);
    return () => clearTimeout(timer);
  }, [claimFocus]);
  return (
    <>
      {/* Only its top edge is read: over the whole message it would hide the
          card's buttons from a finger exploring the screen. */}
      <View
        ref={strip}
        accessible
        accessibilityLabel={label}
        pointerEvents="none"
        style={styles.strip}
      />
      <View
        pointerEvents="none"
        style={[styles.outline, { borderColor: theme.link }]}
        testID="coach-found"
      />
    </>
  );
}

const styles = StyleSheet.create({
  strip: { position: "absolute", top: -4, left: 0, right: 0, height: 8 },
  outline: {
    ...StyleSheet.absoluteFill,
    top: -4,
    bottom: -4,
    borderWidth: 2,
    borderRadius: BorderRadius.card,
    zIndex: 1,
  },
});
