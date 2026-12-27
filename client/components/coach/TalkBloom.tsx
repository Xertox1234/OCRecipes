/**
 * Hold to talk: the mic swells with your voice, and your words appear above
 * it, where the message will be.
 * Spec: docs/superpowers/specs/2026-12-25-line-parts.md, TalkBloom.
 */
import React, { useEffect, useRef } from "react";
import {
  ScrollView,
  StyleSheet,
  View,
  type ScrollViewInstance,
} from "react-native";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
} from "react-native-reanimated";

import { ThemedText } from "@/components/ThemedText";
import { Button, KitText } from "@/components/kit";
import { kitAnimate, useKitMotion } from "@/components/kit/motion";
import { AbsoluteFill, Spacing, withOpacity } from "@/constants/theme";
import { useTheme } from "@/hooks/useTheme";
import type { HoldToTalk } from "./HoldToTalk";
import { yourPlaceStyle, yourTextStyle } from "./Messages";
import { bloomScale } from "./talk-bloom-utils";

/** How far the still ring stands out from the mic (pt). */
const RING = 8;

/** Fills the round mic's place, behind it. */
export function TalkBloom({ on, level }: { on: boolean; level: number }) {
  const { theme } = useTheme();
  const { reducedMotion } = useKitMotion();
  const loud = useSharedValue(0);
  // Always there: at rest the circles are just hidden by the mic, so letting
  // go draws them back in.
  const target = on ? level : 0;
  useEffect(() => {
    loud.set(kitAnimate(target, "snappy", false));
  }, [target, loud]);
  const inner = useAnimatedStyle(() => ({
    transform: [{ scale: bloomScale(loud.get()).inner }],
  }));
  const outer = useAnimatedStyle(() => ({
    transform: [{ scale: bloomScale(loud.get()).outer }],
  }));
  const strong = withOpacity(theme.control, 0.28);
  return (
    <View
      style={AbsoluteFill}
      pointerEvents="none"
      aria-hidden
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      testID="talk-bloom"
    >
      {reducedMotion ? (
        on ? (
          <View style={[styles.ring, { backgroundColor: strong }]} />
        ) : null
      ) : (
        <>
          <Animated.View
            style={[
              styles.circle,
              { backgroundColor: withOpacity(theme.control, 0.16) },
              outer,
            ]}
          />
          <Animated.View
            style={[styles.circle, { backgroundColor: strong }, inner]}
          />
        </>
      )}
    </View>
  );
}

/** Above the message line while talking: the words so far, and what to do. */
export function TalkWords({ talk }: { talk: HoldToTalk }) {
  const { theme } = useTheme();
  const said = useRef<ScrollViewInstance>(null);
  if (talk.mode === "off") return null;
  const locked = talk.mode === "locked";
  const hint = locked
    ? talk.hearing
      ? "Listening hands-free"
      : "Tap Send, or Cancel"
    : talk.phase === "cancel"
      ? "Let go to cancel"
      : "Slide up to lock · slide left to cancel";
  return (
    <View
      testID="talk-words"
      style={[styles.words, { backgroundColor: theme.backgroundRoot }]}
    >
      {/* Not a live region: it would re-read every word as it is heard.
          Listening, Sent and Cancelled are announced instead. */}
      <ScrollView
        ref={said}
        style={[styles.said, yourPlaceStyle]}
        showsVerticalScrollIndicator={false}
        onContentSizeChange={() =>
          said.current?.scrollToEnd({ animated: false })
        }
      >
        <ThemedText style={[yourTextStyle, { color: theme.link }]}>
          {talk.transcript || (talk.hearing ? "Listening…" : "")}
        </ThemedText>
      </ScrollView>
      <View style={styles.under}>
        {/* `cancel` buzzes for itself: a slide calls it too. */}
        {locked ? (
          <Button
            variant="ghost"
            size="compact"
            haptic="none"
            onPress={talk.cancel}
          >
            Cancel
          </Button>
        ) : null}
        <View style={styles.hint}>
          <KitText variant="caption">{hint}</KitText>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  circle: { ...AbsoluteFill, borderRadius: 999 },
  ring: {
    position: "absolute",
    top: -RING,
    right: -RING,
    bottom: -RING,
    left: -RING,
    borderRadius: 999,
  },
  words: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    maxHeight: "100%",
    paddingHorizontal: Spacing.lg,
    // The circles reach this far over the line.
    paddingBottom: Spacing["2xl"],
    paddingTop: Spacing.md,
    gap: Spacing.xs,
  },
  // Longer than the chat: it scrolls, and stays at the newest words. Text in
  // a plain box would shrink and lose them.
  said: { alignSelf: "flex-end", flexGrow: 0, flexShrink: 1 },
  under: { flexDirection: "row", alignItems: "center", minHeight: 44 },
  hint: { flex: 1, alignItems: "flex-end" },
});
