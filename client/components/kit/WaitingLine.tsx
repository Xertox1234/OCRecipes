import React, { useEffect, useRef } from "react";
import { AccessibilityInfo, Platform, StyleSheet, View } from "react-native";

import { ThemedText } from "@/components/ThemedText";
import { Spacing } from "@/constants/theme";
import { useTheme } from "@/hooks/useTheme";
import { LineDrawing } from "./LineDrawing";
import type { LineShape } from "./line-shapes";

const WIDTH = 96;

/**
 * What is being done right now, in words, under a line that is doing it. It
 * says each new step aloud; whoever shows it says that waiting has begun.
 * `quiet`: whoever shows it says the steps too.
 */
export function WaitingLine({
  words,
  shape,
  quiet = false,
}: {
  words: string;
  shape: LineShape;
  quiet?: boolean;
}) {
  const { theme } = useTheme();

  // Android reads the live region below; an iPhone has to be told.
  const said = useRef(words);
  useEffect(() => {
    if (said.current === words) return;
    said.current = words;
    if (Platform.OS === "ios" && !quiet) {
      AccessibilityInfo.announceForAccessibilityWithOptions(words, {
        queue: true,
      });
    }
  }, [words, quiet]);

  return (
    <View style={styles.box}>
      <LineDrawing shape={shape} running width={WIDTH} />
      <ThemedText
        type="small"
        accessibilityLiveRegion={quiet ? undefined : "polite"}
        style={{ color: theme.textSecondary }}
      >
        {words}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { alignItems: "flex-start", gap: Spacing.sm },
});
