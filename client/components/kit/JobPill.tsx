import React, { useEffect } from "react";
import { Pressable, StyleSheet } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { ThemedText } from "@/components/ThemedText";
import { themeFor } from "@/constants/accents";
import { BorderRadius, FontFamily, Spacing } from "@/constants/theme";
import { usePressFeel } from "@/hooks/usePressFeel";
import { useTheme } from "@/hooks/useTheme";
import type { Job, JobKind } from "@/lib/jobs";
import { LineDrawing } from "./LineDrawing";
import type { LineShape } from "./line-shapes";
import { kitAnimate, useKitMotion } from "./motion";

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

const SHAPE: Record<JobKind, LineShape> = {
  reply: "flat",
  recipe: "pan",
  draft: "pan",
  photo: "bowl",
  receipt: "receipt",
};
const LINE_WIDTH = 34;
/** Up this far, or let go this fast, and it goes. */
const GONE_AT = 22;
const GONE_SPEED = 500;
const OUT_OF_SIGHT = 120;

/**
 * What the app is doing while you are elsewhere, then what is ready. A tap
 * opens it, a swipe up puts it away. The colours are the other theme's, so it
 * stands out from any page.
 */
export function JobPill({
  job,
  more,
  onOpen,
  onPutAway,
}: {
  job: Job;
  /** How many others are waiting behind it. */
  more: number;
  onOpen: () => void;
  onPutAway: () => void;
}) {
  const { theme, colorScheme, accent } = useTheme();
  const { reducedMotion } = useKitMotion();
  const other = themeFor(colorScheme === "dark" ? "light" : "dark", accent);

  const running = job.state === "running";
  // One that failed and leads nowhere goes with a tap: it has been read.
  const onPress = job.target ? onOpen : running ? undefined : onPutAway;
  const feel = usePressFeel({ enabled: !!onPress });

  const lift = useSharedValue(0);
  // Swiped away while it ran, and over before it was gone: it is back.
  useEffect(() => lift.set(0), [job.state, lift]);
  const pan = usePanGesture({
    // Up only: down is the page's, or closes a sheet.
    activeOffsetY: -8,
    failOffsetY: 8,
    failOffsetX: [-24, 24],
    onUpdate: (e) => {
      lift.set(Math.min(0, e.translationY));
    },
    onDeactivate: (e) => {
      const gone =
        !e.canceled && (e.translationY < -GONE_AT || e.velocityY < -GONE_SPEED);
      lift.set(kitAnimate(gone ? -OUT_OF_SIGHT : 0, "snappy", reducedMotion));
      if (gone) scheduleOnRN(onPutAway);
    },
  });
  const liftStyle = useAnimatedStyle(() => ({
    opacity: Math.max(0, 1 + lift.get() / OUT_OF_SIGHT),
    transform: [{ translateY: lift.get() }],
  }));

  const others = more > 0 ? `and ${more} more` : null;
  return (
    <GestureDetector gesture={pan}>
      <Animated.View style={[styles.place, liftStyle]}>
        <AnimatedPressable
          onPress={onPress}
          onPressIn={feel.onPressIn}
          onPressOut={feel.onPressOut}
          disabled={!onPress}
          accessible
          accessibilityRole={onPress ? "button" : undefined}
          accessibilityLabel={others ? `${job.words}, ${others}` : job.words}
          accessibilityActions={[{ name: "putAway", label: "Put away" }]}
          onAccessibilityAction={(e) => {
            if (e.nativeEvent.actionName === "putAway") onPutAway();
          }}
          style={[
            styles.pill,
            { backgroundColor: theme.text },
            feel.animatedStyle,
          ]}
        >
          <LineDrawing
            shape={job.state === "ready" ? "tick" : SHAPE[job.kind]}
            running={running}
            width={LINE_WIDTH}
            strokeWidth={2.5}
            color={other.control}
          />
          <ThemedText
            type="small"
            style={[styles.words, { color: theme.backgroundRoot }]}
          >
            {job.words}
          </ThemedText>
          {others ? (
            <ThemedText
              type="small"
              style={[styles.more, { color: other.textSecondary }]}
            >
              {others}
            </ThemedText>
          ) : null}
        </AnimatedPressable>
      </Animated.View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  place: { alignSelf: "center", maxWidth: "100%" },
  pill: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.lg,
    borderRadius: BorderRadius.xl,
  },
  words: { flexShrink: 1, fontFamily: FontFamily.semiBold },
  more: { flexShrink: 0 },
});
