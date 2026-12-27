/**
 * Under a cooking step's timers while one runs: asks once whether timers may
 * ring with the phone locked, and says what the phone will do.
 */
import React, { useEffect, useState } from "react";
import {
  AccessibilityInfo,
  Linking,
  Platform,
  StyleSheet,
  View,
} from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";

import { ThemedText } from "@/components/ThemedText";
import { Button, KitText } from "@/components/kit";
import { BorderRadius, FontFamily, Spacing } from "@/constants/theme";
import { useNotificationPermission } from "@/hooks/useNotificationPermission";
import { useTheme } from "@/hooks/useTheme";
import { syncCookTimerRings } from "@/lib/cook-timer-rings";
import { cookFill } from "./cook-panel-utils";

const ANSWER_KEY = "@ocrecipes/cook_ring_answer";
const ONLY_OPEN = "Timers only ring while the app is open.";

/** "asked": the phone's own question was shown. Null: not answered here yet. */
type Answer = "asked" | "later" | null;

export function CookRingNote() {
  const { theme, isDark } = useTheme();
  const { state, canAsk, turnOn } = useNotificationPermission();
  const [answer, setAnswer] = useState<Answer | undefined>(undefined);

  useEffect(() => {
    let gone = false;
    void AsyncStorage.getItem(ANSWER_KEY)
      .catch(() => null)
      .then((saved) => {
        if (gone) return;
        setAnswer(saved === "asked" || saved === "later" ? saved : null);
      });
    return () => {
      gone = true;
    };
  }, []);

  // Allowed just now, or in the phone's settings while a timer was running.
  useEffect(() => {
    if (state === "on") void syncCookTimerRings();
  }, [state]);

  const reply = (next: "asked" | "later") => {
    setAnswer(next);
    AsyncStorage.setItem(ANSWER_KEY, next).catch(() => {});
  };
  const allow = async () => {
    // Answered only then: its outcome would stand behind the phone's question.
    const on = await turnOn();
    reply("asked");
    // The buttons are gone, so the outcome is said.
    AccessibilityInfo.announceForAccessibility(
      on ? "Timers will ring when the phone is locked." : ONLY_OPEN,
    );
  };

  if (state === "unknown" || answer === undefined) return null;
  if (state === "on") {
    // Until the build with Android's exact alarms, it is at the phone's ease.
    return Platform.OS === "android" ? (
      <KitText variant="secondary">
        With the phone locked, the ring can come late.
      </KitText>
    ) : null;
  }
  if (answer === "later") return null;
  if (answer === null && canAsk) {
    return (
      <View
        style={[styles.ask, { backgroundColor: cookFill(theme, isDark) }]}
        testID="cook-ring-ask"
      >
        <View>
          <ThemedText style={styles.strong}>
            Ring when the phone is locked?
          </ThemedText>
          <KitText variant="secondary">
            Your phone will ask for permission. Without it, timers only ring
            while the app is open.
          </KitText>
        </View>
        <View style={styles.buttons}>
          <Button size="compact" onPress={() => void allow()}>
            Turn on
          </Button>
          <Button
            size="compact"
            variant="ghost"
            onSecondary
            onPress={() => reply("later")}
          >
            Not now
          </Button>
        </View>
      </View>
    );
  }
  return (
    <View style={styles.off}>
      <KitText variant="secondary">{ONLY_OPEN}</KitText>
      <Button
        size="compact"
        variant="ghost"
        onSecondary
        onPress={() => void Linking.openSettings()}
      >
        Open phone settings
      </Button>
    </View>
  );
}

const styles = StyleSheet.create({
  ask: {
    gap: Spacing.md,
    padding: Spacing.md,
    borderRadius: BorderRadius.card,
  },
  strong: { fontFamily: FontFamily.semiBold, fontWeight: "600" },
  buttons: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.sm },
  off: { alignItems: "flex-start" },
});
