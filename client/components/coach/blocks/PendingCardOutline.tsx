import React, { useEffect, useState } from "react";
import { StyleSheet } from "react-native";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
} from "react-native-reanimated";
import { SkeletonBox } from "@/components/SkeletonLoader";
import { useAccessibility } from "@/hooks/useAccessibility";
import { chatBlockEntrance, pendingCardOutline } from "@/constants/animations";
import type { OutlineSize } from "./pending-card-utils";

// Most cards' frame (DayProgress, InlineChart): same top gap, so the card
// lands where its outline was, and the same corner. A few cards differ a
// little (ActionCard's corner is 8); the outline is near, not exact.
const CARD_RADIUS = 12;
const CARD_TOP_GAP = 8;

interface PendingCardOutlineProps {
  size: OutlineSize;
  /**
   * The card has arrived: the outline leaves the layout, sits behind the
   * card and fades out as the card fades in.
   */
  leaving: boolean;
  /** The card's place in the entrance stagger (`blockEntranceDelays`). */
  leaveDelayMs: number;
}

/**
 * The place of a Coach card that is already here but not yet shown, because
 * the reply's text is still typing (roadmap C4). It makes no claim: no words,
 * no numbers. Hidden from screen readers and never pressable; the card
 * record (C1) and the tap record (C2) never see it.
 */
export function PendingCardOutline({
  size,
  leaving,
  leaveDelayMs,
}: PendingCardOutlineProps) {
  const { reducedMotion } = useAccessibility();
  const opacity = useSharedValue(0);

  useEffect(() => {
    opacity.set(
      leaving
        ? withDelay(
            leaveDelayMs,
            withTiming(0, { duration: chatBlockEntrance.duration }),
          )
        : withDelay(
            pendingCardOutline.showDelayMs,
            // Reduced motion: it still waits, then simply appears.
            withTiming(1, {
              duration: reducedMotion ? 0 : pendingCardOutline.fadeInMs,
            }),
          ),
    );
  }, [leaving, leaveDelayMs, reducedMotion, opacity]);

  // Once faded out it is unmounted: left behind the card it would keep the
  // skeleton's shimmer running unseen for as long as the card stays.
  const [gone, setGone] = useState(false);
  useEffect(() => {
    if (!leaving) return;
    const timer = setTimeout(
      () => setGone(true),
      leaveDelayMs + chatBlockEntrance.duration,
    );
    return () => clearTimeout(timer);
  }, [leaving, leaveDelayMs]);

  const fade = useAnimatedStyle(() => ({ opacity: opacity.get() }));

  // Reduced motion: the card simply appears, so its outline simply goes.
  if (leaving && (reducedMotion || gone)) return null;

  return (
    <Animated.View
      testID="pending-card-outline"
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[leaving ? styles.behind : styles.inFlow, fade]}
    >
      <SkeletonBox
        height={pendingCardOutline.heights[size]}
        borderRadius={CARD_RADIUS}
      />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  inFlow: { marginTop: CARD_TOP_GAP },
  // Behind the card and no taller than it: a card shorter than its outline
  // must not leave the outline showing under it.
  behind: {
    position: "absolute",
    top: CARD_TOP_GAP,
    left: 0,
    right: 0,
    bottom: 0,
    overflow: "hidden",
  },
});
