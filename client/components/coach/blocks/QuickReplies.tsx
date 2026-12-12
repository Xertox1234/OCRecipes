import React from "react";
import { FontFamily } from "@/constants/theme";
import { ScrollView, Text, StyleSheet } from "react-native";
import Animated, { FadeOut } from "react-native-reanimated";
import { useTheme } from "@/hooks/useTheme";
import { useHaptics } from "@/hooks/useHaptics";
import { useAccessibility } from "@/hooks/useAccessibility";
import { PressableScale } from "@/components/PressableScale";
import { quickReplyChipColors } from "./quick-replies-utils";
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
  /** Bring the chips in one after another (the live copy of a
   *  just-finished reply). The caller has already gated reduced motion. */
  animateEntry?: boolean;
  /** When the first chip starts, in the reply's stagger sequence. */
  entryDelayMs?: number;
}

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
  const chipColors = quickReplyChipColors(theme);
  return (
    <Animated.View
      exiting={
        reducedMotion ? undefined : FadeOut.duration(quickRepliesExitDuration)
      }
    >
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.container}
        contentContainerStyle={styles.content}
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
                styles.chip,
                {
                  backgroundColor: chipColors.fill,
                  borderColor: chipColors.border,
                },
              ]}
              onPress={() => {
                haptics.selection();
                onSelect?.(option.message, blockKey);
              }}
              accessibilityRole="button"
              accessibilityLabel={option.label}
            >
              <Text style={[styles.chipText, { color: chipColors.text }]}>
                {option.label}
              </Text>
            </PressableScale>
          </Animated.View>
        ))}
      </ScrollView>
    </Animated.View>
  );
});

export default QuickReplies;

const styles = StyleSheet.create({
  container: { marginTop: 8 },
  content: { gap: 8, paddingHorizontal: 2 },
  // A real 44pt box: the horizontal ScrollView is exactly as tall as the
  // chip row, so a vertical hitSlop had nowhere to reach.
  chip: {
    borderRadius: 16,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderWidth: 1,
    minHeight: 44,
    justifyContent: "center",
  },
  chipText: { fontFamily: FontFamily.regular, fontSize: 13 },
});
