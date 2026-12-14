import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, ScrollView, StyleSheet, View } from "react-native";
import Animated, { FadeIn } from "react-native-reanimated";
import { useTheme } from "@/hooks/useTheme";
import { useAccessibility } from "@/hooks/useAccessibility";
import { PressableScale } from "@/components/PressableScale";
import {
  ACTION_PILL_COMPACT,
  ACTION_PILL_COMPACT_HIT_SLOP,
  ACTION_PILL_COMPACT_TEXT,
  actionPillTint,
} from "@/components/action-pill";
import { ThemedText } from "@/components/ThemedText";
import { FontFamily, Spacing } from "@/constants/theme";
import { chatReplyTextFadeMs } from "@/constants/animations";
import { hasUsedFeature } from "@/lib/feature-tips-storage";
import { withFeatureChip } from "./coach-feature-chip";
import BriefStatTiles from "./BriefStatTiles";
import CoachMark, { COACH_MARK_GAP } from "./CoachMark";
import type { BriefAction, RenderedBrief } from "@shared/lib/opening-brief";

const MAX_CHIPS = 3;

interface OpeningBriefProps {
  brief: RenderedBrief;
  /** Chips and reminder answers: sent as the user's message. */
  onSend: (message: string) => void;
  /** A missed-meal reminder's Log button. */
  onQuickLog: () => void;
  /** Fires once when the brief first shows. */
  onShown?: () => void;
  /** "Not today": clear just this reminder type; the brief sends nothing. */
  onDismiss?: (reminderType: "meal-log") => void;
  /** "Drop it": archive the commitment, then send `message`. */
  onDrop?: (notebookEntryId: number, message: string) => void;
  /** False once the chat has a message: the greeting only opens it. */
  showGreeting?: boolean;
}

/** Server chips, with room kept for one feature the person hasn't used. */
function chipsFor(suggestions: readonly string[]): string[] {
  if (suggestions.length === 0) return [];
  const [feature] = withFeatureChip([], hasUsedFeature);
  return feature
    ? [...suggestions.slice(0, MAX_CHIPS - 1), feature]
    : suggestions.slice(0, MAX_CHIPS);
}

/**
 * The coach's opening message in a new chat (spec 2026-11-08): greeting,
 * the day's recap and one pointer — or, when a reminder lit the
 * Coach tab dot, that reason first with buttons that answer it. Laid out like
 * an assistant message in `ChatBubble` (coach mark + text column). Its
 * starter prompts are `BriefStarters`, which the chat docks by the composer.
 *
 * The spoken text is its own `accessible` group; the answer buttons sit
 * beside it, never inside, so VoiceOver can still reach them.
 */
export default function OpeningBrief({
  brief,
  onSend,
  onQuickLog,
  onShown,
  onDismiss,
  onDrop,
  showGreeting = true,
}: OpeningBriefProps) {
  const { theme } = useTheme();
  const { reducedMotion } = useAccessibility();
  const shown = useRef(false);
  useEffect(() => {
    if (shown.current) return;
    shown.current = true;
    onShown?.();
  }, [onShown]);

  const [dismissed, setDismissed] = useState(false);
  const runAction = (action: BriefAction) => {
    switch (action.kind) {
      case "quick-log":
        onQuickLog();
        return;
      case "send":
        onSend(action.message);
        return;
      case "dismiss":
        setDismissed(true);
        // The reminder and its buttons vanish; the recap takes their place.
        AccessibilityInfo.announceForAccessibility("Okay, not today.");
        onDismiss?.(action.reminderType);
        return;
      case "drop":
        onDrop?.(action.notebookEntryId, action.message);
        return;
    }
  };

  const reminder = dismissed ? null : brief.reminder;
  // One flowing sentence run for screen readers (the saved text uses blank
  // lines between parts).
  const spoken = reminder
    ? reminder.lead
    : dismissed
      ? brief.recap
      : brief.text.replace(/\n+/g, " ");

  return (
    <Animated.View
      entering={
        reducedMotion ? undefined : FadeIn.duration(chatReplyTextFadeMs)
      }
      style={styles.container}
    >
      {/* Owner 2026-12-14: only the greeting sits mid-screen; the rest is an
          ordinary coach message at the bottom. The greeting goes once the
          chat has a message (and is not part of the saved text). */}
      {showGreeting && (
        <View style={styles.greetingArea}>
          <ThemedText accessibilityRole="header" style={styles.greeting}>
            {brief.greeting}
          </ThemedText>
        </View>
      )}
      <View testID="brief-message" style={styles.row}>
        <View style={styles.markSlot}>
          <CoachMark />
        </View>
        <View style={styles.column}>
          <View
            accessible
            accessibilityRole="text"
            accessibilityLabel={`NutriCoach: ${spoken}`}
          >
            {reminder ? (
              <View style={[styles.reminder, { borderLeftColor: theme.link }]}>
                <ThemedText style={styles.text}>{reminder.lead}</ThemedText>
              </View>
            ) : (
              <>
                <ThemedText style={styles.text}>{brief.recap}</ThemedText>
                <BriefStatTiles stats={brief.stats} />
                {brief.pointer && (
                  <ThemedText style={styles.text}>{brief.pointer}</ThemedText>
                )}
              </>
            )}
          </View>

          {reminder && (
            <>
              <View testID="brief-answers" style={styles.actions}>
                {reminder.actions.map((action) => (
                  <PressableScale
                    key={action.label}
                    onPress={() => runAction(action)}
                    accessibilityRole="button"
                    accessibilityLabel={`${action.label}, ${reminder.lead}`}
                    hitSlop={ACTION_PILL_COMPACT_HIT_SLOP}
                    style={[
                      ACTION_PILL_COMPACT,
                      styles.answer,
                      { backgroundColor: actionPillTint(theme.link) },
                    ]}
                  >
                    <ThemedText
                      style={[ACTION_PILL_COMPACT_TEXT, { color: theme.link }]}
                    >
                      {action.label}
                    </ThemedText>
                  </PressableScale>
                ))}
              </View>
              <ThemedText
                style={[styles.text, styles.afterActions]}
                accessibilityLabel={`NutriCoach: ${brief.recap}`}
              >
                {brief.recap}
              </ThemedText>
            </>
          )}
        </View>
      </View>
    </Animated.View>
  );
}

/**
 * The brief's starter prompts as one row just above the composer (owner
 * 2026-12-14: under the brief they sat far from where you type). The row
 * scrolls sideways and its content starts at the screen edge padding, so a
 * long first prompt shows the next one peeking in rather than hiding it.
 */
export function BriefStarters({
  suggestions,
  onSend,
}: {
  suggestions: readonly string[];
  onSend: (message: string) => void;
}) {
  const { theme } = useTheme();
  const chips = chipsFor(suggestions);
  if (chips.length === 0) return null;
  return (
    <ScrollView
      testID="brief-starters"
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      // A sideways ScrollView in a column grows to fill it by default; this
      // keeps the row its pills' height.
      style={styles.startersRow}
      contentContainerStyle={styles.starters}
    >
      {chips.map((chip) => (
        <PressableScale
          key={chip}
          scaleTo={0.95}
          onPress={() => onSend(chip)}
          accessibilityRole="button"
          accessibilityLabel={chip}
          hitSlop={ACTION_PILL_COMPACT_HIT_SLOP}
          style={[
            ACTION_PILL_COMPACT,
            styles.starter,
            { backgroundColor: actionPillTint(theme.link) },
          ]}
        >
          <ThemedText
            numberOfLines={2}
            style={[ACTION_PILL_COMPACT_TEXT, { color: theme.link }]}
          >
            {chip}
          </ThemedText>
        </PressableScale>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  // Fills the chat's empty space: the greeting takes what the message leaves.
  container: { flexGrow: 1, paddingTop: Spacing.md, marginBottom: Spacing.sm },
  greetingArea: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.xl,
  },
  row: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: COACH_MARK_GAP,
    paddingHorizontal: Spacing.lg,
  },
  markSlot: { marginTop: 2, flexShrink: 0 },
  column: { flex: 1, gap: Spacing.sm },
  text: { fontSize: 15, lineHeight: 23, fontFamily: FontFamily.regular },
  // The empty chat's one centred line.
  greeting: {
    fontFamily: FontFamily.semiBold,
    fontSize: 28,
    lineHeight: 36,
    textAlign: "center",
  },
  reminder: { borderLeftWidth: 3, paddingLeft: Spacing.sm, marginTop: 2 },
  // Answers and starters are the app's compact action pills (`action-pill.ts`).
  // The vertical padding is room for the pills' 4pt hitSlop, which RN clips
  // to the parent: without it the outer rows stop short of 44pt.
  actions: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: Spacing.sm,
    paddingTop: Spacing.xs,
    paddingBottom: Spacing.xs,
  },
  // Two to a row, equal width: four answers make a 2x2 set instead of three
  // and a lone "Drop it" (owner 2026-12-14).
  answer: { flexGrow: 1, flexBasis: "40%", justifyContent: "center" },
  afterActions: { marginTop: Spacing.xs },
  startersRow: { flexGrow: 0 },
  // About two thirds of a phone: a long prompt wraps to two lines instead of
  // filling the row, so the next one always peeks in from the edge.
  starter: { maxWidth: 260 },
  // The vertical padding gives the pills' 4pt hitSlop room inside the
  // ScrollView, which is otherwise exactly as tall as its row.
  starters: {
    alignItems: "center",
    gap: Spacing.sm,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.xs,
  },
});
