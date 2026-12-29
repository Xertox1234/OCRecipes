/**
 * The one line of the exchange in flight. It draws what the Coach is doing,
 * settles flat under the answer, and opens into the outline of the first card,
 * which the saved copy then fills (`CardLanding`). What it is when:
 * `one-line-utils.ts`. The reply's own speech says the steps (useReplySpeech).
 * Spec: docs/superpowers/specs/2026-12-25-line-parts.md, One line.
 */
import React, { useEffect, useMemo, useState } from "react";
import { StyleSheet, useWindowDimensions, View } from "react-native";
import Animated, {
  interpolateColor,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
} from "react-native-reanimated";

import { ThemedText } from "@/components/ThemedText";
import { LineDrawing } from "@/components/kit/LineDrawing";
import { cardOutline } from "@/components/kit/card-outline";
import {
  lineGlide,
  morphTransitions,
  useKitMotion,
} from "@/components/kit/motion";
import { oneLineMotion } from "@/constants/animations";
import { Spacing } from "@/constants/theme";
import { useTheme } from "@/hooks/useTheme";
import { outlineHeight, trailHeight } from "./blocks/pending-card-utils";
import { FIRST_WORDS } from "./Messages";
import type { OneLineState } from "./one-line-utils";

const WIDTH = 96;
/** Where the line stands in its box while it draws a step. */
const WAITING_TOP = 27;

export function OneLine({
  line,
  words,
}: {
  line: OneLineState;
  /** The answer has begun above it. */
  words: boolean;
}) {
  const { theme } = useTheme();
  const { reducedMotion } = useKitMotion();
  const { fontScale } = useWindowDimensions();
  const card = line.at === "card";

  const under = line.at === "under";

  // Only the first words push it down, in the step that brings them. The glide
  // is read a moment after that step, so it is not taken back before `restMs`;
  // with a step still drawn there is no glide yet to wait for.
  const [pushed, setPushed] = useState(false);
  if (!words && pushed) setPushed(false);
  if (words && !pushed && line.at === "waiting") setPushed(true);
  useEffect(() => {
    if (!words) return;
    const timer = setTimeout(() => setPushed(true), oneLineMotion.restMs);
    return () => clearTimeout(timer);
  }, [words]);
  const lift = pushed ? 0 : FIRST_WORDS.row * fontScale + FIRST_WORDS.gap;
  // One glide for as long as it is the same, not one for each new word.
  const glide = useMemo(
    () => lineGlide(reducedMotion, { from: WAITING_TOP, lift }),
    [reducedMotion, lift],
  );

  // From the line's own colour, so that it is seen to be the line that opens.
  const opened = useSharedValue(0);
  useEffect(() => {
    opened.set(
      !card
        ? 0
        : reducedMotion
          ? 1
          : withDelay(
              oneLineMotion.colorDelayMs,
              withTiming(1, { duration: oneLineMotion.colorMs }),
            ),
    );
  }, [card, reducedMotion, opened]);
  const from = theme.control;
  const to = theme.border;
  const edge = useAnimatedStyle(() => ({
    borderColor: interpolateColor(opened.get(), [0, 1], [from, to]),
  }));

  const slots = line.at === "card" ? line.slots : [];
  const first = slots.findIndex((s) => s !== null && s !== "trail");
  const firstSlot = slots[first];
  const place = (i: number) => {
    const slot = slots[i];
    if (slot === null) return null;
    if (slot === "trail") {
      return <View key={i} style={{ height: trailHeight(fontScale) }} />;
    }
    return (
      <Animated.View
        key={i}
        testID="pending-card-outline"
        entering={morphTransitions(reducedMotion).entering}
        style={[cardOutline(theme), { height: outlineHeight(slot, fontScale) }]}
      />
    );
  };

  return (
    // A real view of its own, with no glide: the words carry it, and what is in
    // it moves only when the line itself changes (`lineGlide`).
    <View
      collapsable={false}
      style={card && styles.cards}
      accessibilityElementsHidden={card}
      importantForAccessibility={card ? "no-hide-descendants" : "auto"}
    >
      {slots.slice(0, Math.max(first, 0)).map((_, i) => place(i))}
      <Animated.View
        key="line"
        testID={card ? "pending-card-outline" : undefined}
        layout={glide}
        style={
          card
            ? [
                cardOutline(theme),
                // For its first frame, before the animated one is there.
                { borderColor: theme.control },
                edge,
                firstSlot &&
                  firstSlot !== "trail" && {
                    height: outlineHeight(firstSlot, fontScale),
                  },
              ]
            : [styles.line, under ? styles.under : styles.waiting]
        }
      >
        {card ? null : (
          <View style={styles.drawing}>
            <LineDrawing
              shape={line.at === "waiting" ? line.shape : "flat"}
              running
              width={WIDTH}
            />
          </View>
        )}
      </Animated.View>
      {line.at === "waiting" ? (
        <Animated.View exiting={morphTransitions(reducedMotion).exiting}>
          <ThemedText type="small" style={{ color: theme.textSecondary }}>
            {line.step}
          </ThemedText>
        </Animated.View>
      ) : null}
      {slots.slice(first + 1).map((_, i) => place(first + 1 + i))}
    </View>
  );
}

const styles = StyleSheet.create({
  // As the saved cards stand (`CoachCardHost`).
  cards: {
    gap: Spacing.sm,
    marginTop: Spacing.xs,
    marginBottom: Spacing.sm,
  },
  // The flat drawing's own stroke, so that this box can open from it. The
  // margins are the rest of the drawing's height, and the room to the words.
  line: { width: 88, height: 3, marginLeft: 4 },
  waiting: { marginTop: WAITING_TOP, marginBottom: 26 + Spacing.sm },
  under: { marginTop: 10, marginBottom: 10 },
  drawing: { position: "absolute", top: -27.3, left: -3.8 },
});
