import React, { useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
} from "react-native-reanimated";

import { ThemedText } from "@/components/ThemedText";
import { FontFamily, MAX_FONT_SCALE_CONSTRAINED } from "@/constants/theme";
import { useTheme } from "@/hooks/useTheme";
import { kitAnimate, useKitMotion } from "./motion";
import { useKitHaptics } from "./useKitHaptics";

const INSET = 4;

interface TabsProps<T extends string> {
  /** What is being chosen, for screen readers ("Meal"). */
  label: string;
  /** Two to four. For more, use chips. */
  options: { value: T; label: string }[];
  value: T;
  onChange: (next: T) => void;
}

/**
 * A few choices where one is always on. A solid block slides to the choice,
 * its front edge first, and the words change colour exactly where it passes.
 */
export function Tabs<T extends string>({
  label,
  options,
  value,
  onChange,
}: TabsProps<T>) {
  const { theme } = useTheme();
  const haptic = useKitHaptics();
  const { reducedMotion } = useKitMotion();
  const [width, setWidth] = useState(0);
  const count = options.length;
  const index = Math.max(
    0,
    options.findIndex((o) => o.value === value),
  );

  // The block's two edges, counted in choices.
  const left = useSharedValue(index);
  const right = useSharedValue(index + 1);
  useEffect(() => {
    const goingRight = index > left.get();
    left.set(
      kitAnimate(index, goingRight ? "settle" : "snappy", reducedMotion),
    );
    right.set(
      kitAnimate(index + 1, goingRight ? "snappy" : "settle", reducedMotion),
    );
  }, [index, left, right, reducedMotion]);

  const each = width / count;
  const blockStyle = useAnimatedStyle(() => {
    // Never past the ends, where the springs would push it.
    const from = Math.max(0, left.get());
    const to = Math.min(count, right.get());
    return {
      width: Math.max(0, to - from) * each,
      transform: [{ translateX: from * each }],
    };
  });
  // Holds the second set of words still while the block moves over them.
  const wordsStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: -Math.max(0, left.get()) * each }],
  }));

  // Drawn twice, so both sets must size and shrink the same way.
  const word = (text: string, colour: string) => (
    <ThemedText
      type="body"
      maxScale={MAX_FONT_SCALE_CONSTRAINED}
      numberOfLines={1}
      adjustsFontSizeToFit
      minimumFontScale={0.6}
      style={[styles.word, { color: colour }]}
    >
      {text}
    </ThemedText>
  );

  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={label}
      style={[styles.track, { backgroundColor: theme.backgroundTertiary }]}
    >
      <View
        style={styles.row}
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      >
        {options.map((o, i) => (
          <Pressable
            key={o.value}
            accessibilityRole="radio"
            accessibilityLabel={o.label}
            accessibilityState={{ selected: i === index }}
            onPress={() => {
              if (i === index) return;
              haptic("detent");
              onChange(o.value);
            }}
            style={styles.choice}
          >
            {word(o.label, theme.textSecondary)}
          </Pressable>
        ))}
        <Animated.View
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={[styles.block, { backgroundColor: theme.control }, blockStyle]}
        >
          <Animated.View
            style={[styles.row, styles.over, { width }, wordsStyle]}
          >
            {options.map((o) => (
              <View key={o.value} style={styles.choice}>
                {word(o.label, theme.onControl)}
              </View>
            ))}
          </Animated.View>
        </Animated.View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // Only the block is inset top and bottom: a choice is as tall as the track.
  track: { minHeight: 50, borderRadius: 16, paddingHorizontal: INSET },
  // The block counts from the left in every language.
  row: { flex: 1, flexDirection: "row", direction: "ltr" },
  choice: {
    flex: 1,
    minHeight: 50,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 4,
  },
  word: { fontFamily: FontFamily.semiBold, textAlign: "center" },
  block: {
    position: "absolute",
    top: INSET,
    bottom: INSET,
    left: 0,
    borderRadius: 12,
    overflow: "hidden",
  },
  // As tall as the row, so its words sit exactly on the ones below.
  over: { position: "absolute", top: -INSET, bottom: -INSET, left: 0 },
});
