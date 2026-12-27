import React from "react";
import { FontFamily, Spacing } from "@/constants/theme";
import { Text, StyleSheet } from "react-native";
import Animated, { FadeOut } from "react-native-reanimated";
import { useTheme } from "@/hooks/useTheme";
import { useHaptics } from "@/hooks/useHaptics";
import { useAccessibility } from "@/hooks/useAccessibility";
import { PressableScale } from "@/components/PressableScale";
import { suggestionColors } from "./quick-replies-utils";
import {
  chatBlockEntrance,
  chatBlockRiseEntrance,
  quickRepliesExitDuration,
} from "@/constants/animations";
import type { QuickReplies as QuickRepliesType } from "@shared/schemas/coach-blocks";

interface Props {
  block: QuickRepliesType;
  // Accepts blockKey so the parent can pass a stable useCallback ref
  // instead of an inline closure (preserves React.memo bail-out).
  onSelect?: (message: string, blockKey?: string) => void;
  blockKey?: string;
  used?: boolean;
  /** Bring the lines in one after another (the live copy of a
   *  just-finished reply). The caller has already gated reduced motion. */
  animateEntry?: boolean;
  /** When the first line starts, in the reply's stagger sequence. */
  entryDelayMs?: number;
}

/** What you might say next, each a line of its own; a tap says it. */
const QuickReplies = React.memo(function QuickReplies({
  block,
  onSelect,
  blockKey,
  used,
  animateEntry = false,
  entryDelayMs = 0,
}: Props) {
  const { theme } = useTheme();
  const haptics = useHaptics();
  const { reducedMotion } = useAccessibility();
  // Unmounting the Animated.View plays its exit, so the row fades out
  // instead of vanishing when a reply is picked.
  if (used) return null;
  const { text, outline } = suggestionColors(theme);
  return (
    <Animated.View
      style={styles.lines}
      exiting={
        reducedMotion ? undefined : FadeOut.duration(quickRepliesExitDuration)
      }
    >
      {block.options.map((option, i) => (
        <Animated.View
          key={i}
          entering={
            animateEntry
              ? chatBlockRiseEntrance(
                  entryDelayMs + i * chatBlockEntrance.staggerMs,
                )
              : undefined
          }
        >
          <PressableScale
            scaleTo={0.95}
            style={[
              styles.line,
              outline ? [styles.outlined, { borderColor: outline }] : null,
            ]}
            onPress={() => {
              haptics.selection();
              onSelect?.(option.message, blockKey);
            }}
            accessibilityRole="button"
            accessibilityLabel={option.label}
          >
            <Text style={[styles.words, { color: text }]}>{option.label}</Text>
          </PressableScale>
        </Animated.View>
      ))}
    </Animated.View>
  );
});

export default QuickReplies;

const styles = StyleSheet.create({
  lines: { marginTop: Spacing.sm, alignItems: "flex-start" },
  // One line comes to 44; a longer one keeps the same space around it.
  line: {
    minWidth: 44,
    minHeight: 44,
    justifyContent: "center",
    paddingVertical: 10,
  },
  outlined: {
    marginVertical: Spacing.xs,
    paddingHorizontal: Spacing.md,
    borderWidth: 1.5,
    borderRadius: 14,
  },
  words: { fontFamily: FontFamily.medium, fontSize: 16, lineHeight: 24 },
});
