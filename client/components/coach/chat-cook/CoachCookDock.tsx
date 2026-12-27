/**
 * The recipe being cooked, docked above the message box while the chat is in
 * front: its step, the timer that ends first, and the way back.
 */
import React, { useEffect, useEffectEvent, useRef } from "react";
import { Pressable, StyleSheet, View, type ViewInstance } from "react-native";
import { Feather } from "@expo/vector-icons";
import Animated from "react-native-reanimated";

import { ThemedText } from "@/components/ThemedText";
import { dockTransitions, useKitMotion } from "@/components/kit/motion";
import {
  BorderRadius,
  FontFamily,
  Spacing,
  MAX_FONT_SCALE_CONSTRAINED,
} from "@/constants/theme";
import { useCookRecipe } from "@/hooks/useCookRecipe";
import { useTheme } from "@/hooks/useTheme";
import { focusForScreenReader } from "@/lib/a11y-focus";
import type { ChatCookSession } from "@/lib/chat-cook-session";
import { timerSecondsLeft } from "@/lib/chat-cook-timers";
import { formatCountdown } from "@/lib/cook-mode-utils";
import { spokenSeconds } from "./cook-panel-utils";
import { stopCooking } from "./stopCooking";
import { useSecondsClock } from "./useSecondsClock";

export function CoachCookDock({
  cook,
  onOpen,
  takeFocus,
  disabled,
}: {
  cook: ChatCookSession;
  onOpen: () => void;
  /** The step was closed from its own button: a screen reader follows. */
  takeFocus: boolean;
  /** What you are saying lies over where the step would open. */
  disabled: boolean;
}) {
  const { theme } = useTheme();
  const { reducedMotion } = useKitMotion();
  const { title, cards } = useCookRecipe(
    cook.recipeId,
    cook.recipeType,
    cook.servings,
  );
  const now = useSecondsClock(cook.timers.some((t) => "endsAt" in t));
  const openRef = useRef<ViewInstance>(null);
  const arrive = useEffectEvent(() => {
    if (takeFocus) focusForScreenReader(openRef);
  });
  useEffect(() => arrive(), []);
  const name = title ?? cook.title;
  const card = cards[Math.min(cook.card, cards.length - 1)];
  const steps = cards.filter((c) => c.kind === "step").length;
  const place =
    card?.kind === "step"
      ? `step ${card.number} of ${steps}`
      : card
        ? "get ready"
        : null;
  const running = cook.timers.filter((t) => "endsAt" in t);
  const left =
    running.length > 0
      ? Math.min(...running.map((t) => timerSecondsLeft(t, now)))
      : null;
  const { entering, exiting } = dockTransitions(reducedMotion);
  const color = theme.onAccent;
  return (
    <Animated.View
      entering={entering}
      exiting={exiting}
      style={[styles.dock, { backgroundColor: theme.accentSolid }]}
      testID="coach-cook-dock"
    >
      <Pressable
        ref={openRef}
        onPress={onOpen}
        disabled={disabled}
        accessibilityState={{ disabled }}
        accessibilityRole="button"
        accessibilityLabel={[
          name,
          place,
          left === null ? null : `timer, ${spokenSeconds(left)} left`,
        ]
          .filter(Boolean)
          .join(", ")}
        accessibilityHint="Back to the step"
        style={({ pressed }) => [styles.open, pressed && styles.pressed]}
      >
        <ThemedText
          type="small"
          style={[styles.words, { color }]}
          maxScale={MAX_FONT_SCALE_CONSTRAINED}
        >
          <ThemedText
            type="small"
            style={[styles.strong, { color }]}
            maxScale={MAX_FONT_SCALE_CONSTRAINED}
          >
            {name}
          </ThemedText>
          {place ? ` · ${place}` : ""}
        </ThemedText>
        {left === null ? null : (
          <ThemedText
            style={[styles.strong, styles.figures, { color }]}
            maxScale={MAX_FONT_SCALE_CONSTRAINED}
          >
            {formatCountdown(left)}
          </ThemedText>
        )}
        <Feather name="chevron-up" size={22} color={color} accessible={false} />
      </Pressable>
      <View style={[styles.line, { backgroundColor: color }]} />
      <Pressable
        onPress={() => stopCooking(name)}
        accessibilityRole="button"
        accessibilityLabel={`Stop cooking ${name}`}
        style={({ pressed }) => [styles.stop, pressed && styles.pressed]}
      >
        <Feather name="x" size={20} color={color} accessible={false} />
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  dock: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 52,
    marginHorizontal: Spacing.lg,
    marginTop: Spacing.xs,
    borderRadius: BorderRadius.card,
  },
  open: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
    minHeight: 52,
    paddingLeft: Spacing.md,
    paddingRight: Spacing.sm,
    paddingVertical: Spacing.xs,
  },
  words: { flex: 1 },
  strong: { fontFamily: FontFamily.semiBold, fontWeight: "600" },
  figures: { fontVariant: ["tabular-nums"] },
  line: { width: StyleSheet.hairlineWidth, height: 24, opacity: 0.6 },
  stop: {
    width: 48,
    minHeight: 52,
    alignItems: "center",
    justifyContent: "center",
  },
  pressed: { opacity: 0.7 },
});
