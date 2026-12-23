/** One big timer of a cooking step: tap to start, pause or carry on. */
import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Feather } from "@expo/vector-icons";

import { ThemedText } from "@/components/ThemedText";
import { Button } from "@/components/kit";
import {
  BorderRadius,
  Spacing,
  MAX_FONT_SCALE_CONSTRAINED,
} from "@/constants/theme";
import { useTheme } from "@/hooks/useTheme";
import { cancelCookTimer, tapCookTimer } from "@/lib/chat-cook-session";
import type { CookTimer } from "@/lib/chat-cook-timers";
import type { StepTimer } from "@/lib/cook-mode-utils";
import { cookFill, timerView } from "./cook-panel-utils";
import { useSecondsClock } from "./useSecondsClock";

const ICON = { idle: "clock", running: "pause", paused: "play" } as const;

export function CookTimerButton({
  id,
  timer,
  stepNumber,
  started,
}: {
  id: string;
  timer: StepTimer;
  stepNumber: number;
  started: CookTimer | undefined;
}) {
  const { theme, isDark } = useTheme();
  const now = useSecondsClock(started !== undefined && "endsAt" in started);
  const { state, time, hint, spoken } = timerView(timer, started, now);
  const on = state === "running";
  const color = on ? theme.buttonText : theme.text;
  return (
    <View style={styles.wrap}>
      <Pressable
        onPress={() => tapCookTimer(id, timer, stepNumber)}
        accessibilityRole="button"
        accessibilityLabel={spoken}
        style={({ pressed }) => [
          styles.button,
          { backgroundColor: on ? theme.accentSolid : cookFill(theme, isDark) },
          pressed && styles.pressed,
        ]}
      >
        <Feather
          name={ICON[state]}
          size={24}
          color={color}
          accessible={false}
        />
        <View style={styles.words}>
          <ThemedText
            type="h1"
            accessibilityRole="text"
            style={[styles.time, { color }]}
            maxScale={MAX_FONT_SCALE_CONSTRAINED}
          >
            {time}
          </ThemedText>
          {hint ? <ThemedText type="small">{hint}</ThemedText> : null}
        </View>
      </Pressable>
      {state === "paused" ? (
        <Button
          variant="ghost"
          size="compact"
          onSecondary
          onPress={() => cancelCookTimer(id)}
          accessibilityLabel={`Cancel the ${timer.label} timer`}
        >
          Cancel timer
        </Button>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: Spacing.xs },
  button: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.md,
    minHeight: 84,
    padding: Spacing.md,
    borderRadius: BorderRadius.card,
  },
  words: { flexShrink: 1 },
  time: { fontVariant: ["tabular-nums"] },
  pressed: { opacity: 0.7 },
});
