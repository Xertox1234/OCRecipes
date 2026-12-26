import React, { useState } from "react";
import {
  AccessibilityInfo,
  Alert,
  Pressable,
  StyleSheet,
  View,
} from "react-native";
import { Feather } from "@expo/vector-icons";

import { dayName, noonOf } from "@/components/ai-sends/ai-sends-utils";
import { InlineError } from "@/components/InlineError";
import { Button, Toggle } from "@/components/kit";
import { ThemedText } from "@/components/ThemedText";
import { BorderRadius, FontFamily, Spacing } from "@/constants/theme";
import { useToast } from "@/context/ToastContext";
import {
  useDayNotes,
  useForgetAllDayNotes,
  useForgetDayNote,
  useSwitchDayNotes,
} from "@/hooks/useDayNotes";
import { useLocalToday } from "@/hooks/useLocalToday";
import { usePremiumFeature } from "@/hooks/usePremiumFeatures";
import { useRefreshOnFocus } from "@/hooks/useRefreshOnFocus";
import { useTheme } from "@/hooks/useTheme";
import { getDeviceTimezone } from "@/lib/timezone";
import { openAiSharing } from "@/navigation/openAiSharing";
import type { DayNotesResponse } from "@shared/schemas/day-notes";

/** The notebook follows below; the rest on a tap. */
const DAYS_SHOWN = 4;

const HINT =
  "Coach writes a short note about each day you chat, so it can pick up where you left off.";
const WAITING: Record<NonNullable<DayNotesResponse["waitingFor"]>, string> = {
  health: "Waiting until you agree to share health details with Coach.",
  ai: "Waiting for your AI permission to cover past days.",
};

/**
 * "Past days" on "What Coach knows": Coach's notes about the days chatted
 * (Coach v2 Phase 5, spec section 5). With Pro there is a switch; without it
 * old notes can still be read and forgotten.
 */
export function PastDays() {
  const { theme } = useTheme();
  const toast = useToast();
  const isPro = usePremiumFeature("coachPro");
  const today = useLocalToday();
  const [isAllShown, setIsAllShown] = useState(false);
  const { data, isFetching, errorUpdateCount, refetch } = useDayNotes();
  // Back from the AI question.
  useRefreshOnFocus(() => void refetch());

  const nameOf = (day: string) =>
    dayName(day, noonOf(today), getDeviceTimezone());
  const say = (text: string) =>
    AccessibilityInfo.announceForAccessibility(text);

  const { mutateAsync: switchNotes } = useSwitchDayNotes({
    onError: () => toast.error("Couldn't change that. Please try again."),
  });
  const {
    mutate: forget,
    isPending: isForgetting,
    variables: forgetting,
  } = useForgetDayNote({
    onSuccess: (day) => say(`Forgot ${nameOf(day)}`),
    onError: () => toast.error("Couldn't forget that day. Please try again."),
  });
  const { mutate: forgetAll, isPending: isForgettingAll } =
    useForgetAllDayNotes({
      onSuccess: () => say("Forgot all of these days"),
      onError: () =>
        toast.error("Couldn't forget these days. Please try again."),
    });

  const askForgetAll = () =>
    Alert.alert(
      "Forget all of these days?",
      "This deletes every note about a past day, not your chat. It can't be undone.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Forget all",
          style: "destructive",
          onPress: () => forgetAll(),
        },
      ],
    );

  // `isError` is false again while a retry runs; the message stays for it.
  if (!data && errorUpdateCount === 0) return null;
  if (data && !isPro && data.notes.length === 0) return null;

  const notes = data?.notes ?? [];
  const shown = isAllShown ? notes : notes.slice(0, DAYS_SHOWN);
  const older = notes.length - shown.length;

  return (
    <View style={styles.section}>
      {data && isPro && (
        <View
          style={[styles.card, { backgroundColor: theme.backgroundSecondary }]}
        >
          <Toggle
            label="Remember past days"
            hint={
              data.enabled && data.waitingFor ? WAITING[data.waitingFor] : HINT
            }
            value={data.enabled}
            onChange={(next) => switchNotes(next)}
          />
          {data.enabled && data.waitingFor === "ai" && (
            <Pressable
              onPress={openAiSharing}
              accessibilityRole="button"
              accessibilityLabel="Review AI permission"
              style={styles.link}
            >
              <ThemedText type="small" style={{ color: theme.link }}>
                Review AI permission
              </ThemedText>
            </Pressable>
          )}
        </View>
      )}
      <ThemedText
        type="caption"
        style={[styles.title, { color: theme.textSecondary }]}
        accessibilityRole="header"
      >
        Past days
      </ThemedText>

      {!data ? (
        <>
          <InlineError message="Couldn't load your past days." />
          <Pressable
            onPress={() => void refetch()}
            accessibilityRole="button"
            accessibilityLabel="Retry loading past days"
            accessibilityState={{ busy: isFetching }}
            style={styles.link}
          >
            <ThemedText type="small" style={{ color: theme.link }}>
              {isFetching ? "Loading…" : "Retry"}
            </ThemedText>
          </Pressable>
        </>
      ) : (
        <>
          {!isPro && (
            <ThemedText type="small" style={{ color: theme.textSecondary }}>
              Without Pro, Coach doesn&apos;t use these notes or write new ones.
            </ThemedText>
          )}

          {shown.map(({ day, text }, i) => {
            const name = nameOf(day);
            return (
              <View
                key={day}
                style={[
                  styles.day,
                  i > 0 && {
                    borderTopWidth: StyleSheet.hairlineWidth,
                    borderTopColor: theme.border,
                  },
                ]}
              >
                <View style={styles.dayText}>
                  <ThemedText type="small" style={styles.dayName}>
                    {name}
                  </ThemedText>
                  <ThemedText type="small">{text}</ThemedText>
                </View>
                <Pressable
                  onPress={() => forget(day)}
                  disabled={
                    isForgettingAll || (isForgetting && forgetting === day)
                  }
                  style={({ pressed }) => [
                    styles.forget,
                    pressed && { opacity: 0.7 },
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel={`Forget ${name}`}
                >
                  <Feather
                    name="trash-2"
                    size={18}
                    color={theme.textSecondary}
                    accessible={false}
                  />
                </Pressable>
              </View>
            );
          })}

          {older > 0 && (
            <Pressable
              onPress={() => setIsAllShown(true)}
              accessibilityRole="button"
              accessibilityLabel={olderLabel(older)}
              style={styles.link}
            >
              <ThemedText type="small" style={{ color: theme.link }}>
                {olderLabel(older)}
              </ThemedText>
            </Pressable>
          )}

          {notes.length > 0 ? (
            <>
              <ThemedText type="small" style={{ color: theme.textSecondary }}>
                Forgetting a day deletes the note, not your chat.
              </ThemedText>
              <Button
                variant="outline"
                size="compact"
                onPress={askForgetAll}
                disabled={isForgettingAll}
                accessibilityLabel="Forget all of these days"
              >
                Forget all of these days
              </Button>
            </>
          ) : (
            <ThemedText type="small" style={{ color: theme.textSecondary }}>
              {data.enabled && !data.waitingFor
                ? "No notes yet. The first one comes the day after you chat."
                : "No notes yet."}
            </ThemedText>
          )}
        </>
      )}
    </View>
  );
}

const olderLabel = (n: number) => `Show ${n} older ${n === 1 ? "day" : "days"}`;

const styles = StyleSheet.create({
  section: { gap: Spacing.sm, paddingBottom: Spacing.lg },
  title: {
    fontFamily: FontFamily.semiBold,
    letterSpacing: 0.6,
    textTransform: "uppercase",
  },
  card: { borderRadius: BorderRadius.md, padding: Spacing.md },
  day: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: Spacing.xs,
    paddingTop: Spacing.sm,
  },
  dayText: { flex: 1 },
  dayName: { fontFamily: FontFamily.semiBold },
  forget: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  link: { minHeight: 44, justifyContent: "center" },
});
