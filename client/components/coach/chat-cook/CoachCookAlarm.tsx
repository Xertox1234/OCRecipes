/**
 * Mounted while a recipe is being cooked in the chat, at its step or docked:
 * says when a timer ends, and keeps the screen awake.
 */
import React, { useEffect, useEffectEvent, useState } from "react";
import {
  AccessibilityInfo,
  AppState,
  Pressable,
  StyleSheet,
  View,
} from "react-native";
import { Feather } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { useKeepAwake } from "expo-keep-awake";
import * as Speech from "expo-speech";

import { ThemedText } from "@/components/ThemedText";
import {
  BorderRadius,
  Spacing,
  MAX_FONT_SCALE_CONSTRAINED,
} from "@/constants/theme";
import { useAccessibility } from "@/hooks/useAccessibility";
import { useHaptics } from "@/hooks/useHaptics";
import { useTheme } from "@/hooks/useTheme";
import { useTTS } from "@/hooks/useTTS";
import { sayTimersInApp } from "@/lib/cook-timer-rings";
import {
  takeFinishedTimers,
  type ChatCookSession,
} from "@/lib/chat-cook-session";

/** Later than this the app was away: shown, no longer called out. */
const LATE_MS = 10_000;

const timersDone = (names: string[]) => `Timer done: ${names.join(", ")}`;

function KeepAwake() {
  useKeepAwake("coach-cook");
  return null;
}

export function CoachCookAlarm({
  cook,
  focused,
  quiet,
}: {
  cook: ChatCookSession;
  focused: boolean;
  /** The microphone is on: the notice and the buzz do it. */
  quiet: boolean;
}) {
  const { theme } = useTheme();
  const haptics = useHaptics();
  const { screenReaderEnabled } = useAccessibility();
  const { speak, stop, isSpeaking } = useTTS();
  // While this is here, the phone's own notification for a timer stays hidden.
  useEffect(() => sayTimersInApp(), []);
  // Every timer that ended since the notice was last dismissed.
  const [ended, setEnded] = useState<string[]>([]);
  const silence = useEffectEvent(() => {
    if (isSpeaking) stop();
  });
  useEffect(() => {
    if (quiet) silence();
  }, [quiet]);

  const report = useEffectEvent(() => {
    const now = Date.now();
    const done = takeFinishedTimers(now);
    if (done.length === 0) return;
    const names = done.map((t) => `${t.label} (step ${t.stepNumber})`);
    const text = timersDone(names);
    setEnded((before) => [...before, ...names]);
    haptics.notification(Haptics.NotificationFeedbackType.Success);
    AccessibilityInfo.announceForAccessibility(text);
    const onTime = done.some((t) => "endsAt" in t && now - t.endsAt < LATE_MS);
    if (!onTime || quiet || screenReaderEnabled) return;
    // Over a step being read: queued behind it, Next would drop it unheard.
    Speech.stop().catch(() => {});
    speak(-now, text);
  });

  // One wait until the next timer ends, not a tick.
  const next = Math.min(
    ...cook.timers.map((t) => ("endsAt" in t ? t.endsAt : Infinity)),
  );
  useEffect(() => {
    if (!Number.isFinite(next)) return;
    // A little after it: a wait that ends early would find nothing done.
    const wait = setTimeout(
      () => report(),
      Math.max(0, next - Date.now()) + 50,
    );
    // A wait stands still while the app is away.
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") report();
    });
    return () => {
      clearTimeout(wait);
      sub.remove();
    };
  }, [next]);

  return (
    <>
      {focused ? <KeepAwake /> : null}
      {ended.length > 0 ? (
        <View
          style={[
            styles.notice,
            { backgroundColor: theme.backgroundSecondary },
          ]}
        >
          <Feather
            name="bell"
            size={18}
            color={theme.linkOnSecondary}
            accessible={false}
          />
          <ThemedText
            type="small"
            style={styles.words}
            maxScale={MAX_FONT_SCALE_CONSTRAINED}
          >
            {timersDone(ended)}
          </ThemedText>
          <Pressable
            onPress={() => setEnded([])}
            accessibilityRole="button"
            accessibilityLabel="Dismiss the timer notice"
            style={styles.close}
          >
            <Feather name="x" size={18} color={theme.text} accessible={false} />
          </Pressable>
        </View>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  notice: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
    marginHorizontal: Spacing.lg,
    marginTop: Spacing.xs,
    paddingLeft: Spacing.md,
    borderRadius: BorderRadius.card,
  },
  words: { flex: 1, paddingVertical: Spacing.xs },
  close: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
});
