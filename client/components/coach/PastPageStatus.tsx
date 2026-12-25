/**
 * Coach v2: how the next messages of the past stand (Phase 5, step 3), beside
 * the list and not in it, so that it moves nothing. Nothing while all is well.
 */
import React, { useEffect } from "react";
import {
  AccessibilityInfo,
  Pressable,
  StyleSheet,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import Animated, {
  FadeIn,
  FadeOut,
  ReduceMotion,
} from "react-native-reanimated";

import { ThemedText } from "@/components/ThemedText";
import { BorderRadius, FontFamily, Spacing } from "@/constants/theme";
import type { PastEnd } from "@/hooks/useCoachPast";
import { useTheme } from "@/hooks/useTheme";

/** Most pages are here before this: no flash of "Loading". */
const APPEAR = FadeIn.delay(400).duration(150).reduceMotion(ReduceMotion.Never);
const LEAVE = FadeOut.duration(120).reduceMotion(ReduceMotion.Never);

export function PastPageStatus({
  end,
  which,
  onRetry,
  style,
}: {
  end: PastEnd;
  which: "Earlier" | "Later";
  onRetry: () => void;
  style?: StyleProp<ViewStyle>;
}) {
  const { theme } = useTheme();
  const failed = `${which} messages didn't load.`;
  useEffect(() => {
    if (end === "failed") AccessibilityInfo.announceForAccessibility(failed);
  }, [end, failed]);

  if (end === "idle") return null;
  const box = [
    styles.box,
    { backgroundColor: theme.surface, borderColor: theme.border },
  ];
  return (
    <Animated.View
      key={end}
      entering={end === "loading" ? APPEAR : undefined}
      exiting={LEAVE}
      style={style}
      pointerEvents="box-none"
    >
      {end === "loading" ? (
        <Animated.View style={box}>
          <ThemedText type="caption" style={{ color: theme.textSecondary }}>
            {`Loading ${which.toLowerCase()} messages…`}
          </ThemedText>
        </Animated.View>
      ) : (
        <Pressable
          onPress={onRetry}
          accessibilityRole="button"
          accessibilityLabel={`${failed} Try again`}
          style={[box, styles.retry]}
        >
          <ThemedText type="caption" style={styles.words}>
            {`${failed} `}
            <ThemedText
              type="caption"
              style={[
                styles.strong,
                { color: theme.link },
                theme.linkLooksLikeText && styles.underlined,
              ]}
            >
              Try again
            </ThemedText>
          </ThemedText>
        </Pressable>
      )}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  box: {
    alignSelf: "center",
    justifyContent: "center",
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.xs,
    borderWidth: 1,
    borderRadius: BorderRadius.button,
  },
  retry: { minHeight: 44 },
  words: { textAlign: "center" },
  strong: { fontFamily: FontFamily.semiBold, fontWeight: "600" },
  underlined: { textDecorationLine: "underline" },
});
