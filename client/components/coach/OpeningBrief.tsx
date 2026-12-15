import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, StyleSheet, View } from "react-native";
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
import { BorderRadius, FontFamily, Spacing } from "@/constants/theme";
import { chatReplyTextFadeMs } from "@/constants/animations";
import BriefStatTiles from "./BriefStatTiles";
import CoachMark from "./CoachMark";
import type { BriefAction, RenderedBrief } from "@shared/lib/opening-brief";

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
  /** The check-in answers show only while the chat's text field is focused
   *  (coach sheet slice 3); the chat decides. Defaults to shown. */
  answersVisible?: boolean;
}

/**
 * The coach's opening message in a new chat (spec 2026-11-08): greeting,
 * the day's recap and one pointer — or, when a reminder lit the
 * Coach tab dot, that reason first with chips that answer it.
 *
 * Owner 2026-12-14: the empty chat opens on a centred lockup (the coach
 * mark, the greeting, the recap as a grey line under it) and the coach's
 * question as a plain white bubble right above the composer, its chips
 * under it. No mark or accent bar on the bubble, and no starter prompts.
 * Once the chat has a message the lockup goes and the recap moves back into
 * the bubble.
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
  answersVisible = true,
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
  // The message group's height: the lockup pads its top by it to centre on
  // the whole chat (0 until the first layout).
  const [groupHeight, setGroupHeight] = useState(0);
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
  // With the greeting showing, the recap is the lockup's subline, not part
  // of the bubble.
  const recapInBubble = !showGreeting;
  // One flowing sentence run for screen readers (the saved text uses blank
  // lines between parts).
  const spoken = reminder
    ? recapInBubble
      ? `${reminder.lead} ${brief.recap}`
      : reminder.lead
    : dismissed
      ? recapInBubble
        ? brief.recap
        : ""
      : recapInBubble
        ? brief.text.replace(/\n+/g, " ")
        : (brief.pointer ?? "");
  // The short form is only a recap: with it in the subline there is no
  // bubble left to draw.
  const hasBubble =
    !!reminder ||
    recapInBubble ||
    (!dismissed && (brief.stats.length > 0 || !!brief.pointer));

  return (
    <Animated.View
      entering={
        reducedMotion ? undefined : FadeIn.duration(chatReplyTextFadeMs)
      }
      testID="opening-brief"
      style={styles.container}
    >
      {/* Owner 2026-12-14: only the greeting sits mid-screen; the rest is an
          ordinary coach message at the bottom. The greeting goes once the
          chat has a message (and is not part of the saved text). */}
      {showGreeting && (
        <View
          testID="brief-lockup"
          // Padded by the message's height so the lockup centres on the
          // whole chat, not on the space the message leaves (owner Batch 1).
          style={[
            styles.greetingArea,
            { paddingTop: Spacing.xl + groupHeight },
          ]}
        >
          <CoachMark size={LOCKUP_MARK_SIZE} />
          <ThemedText accessibilityRole="header" style={styles.greeting}>
            {brief.greeting}
          </ThemedText>
          <ThemedText
            testID="brief-subline"
            style={[styles.subline, { color: theme.textSecondary }]}
          >
            {brief.recap}
          </ThemedText>
        </View>
      )}
      <View
        testID="brief-group"
        onLayout={(e) => setGroupHeight(e.nativeEvent.layout.height)}
        // The list already pads 12pt: on the empty chat the message adds
        // nothing, so its edge is the composer's. In a thread it keeps the
        // chat bubbles' inset.
        style={[styles.message, showGreeting && styles.messageFlush]}
      >
        {hasBubble && (
          <View
            testID="brief-message"
            accessible
            accessibilityRole="text"
            accessibilityLabel={`NutriCoach: ${spoken}`}
            style={[
              styles.bubble,
              // The card surface with a hairline: apart from the user's tan
              // bubble (backgroundTertiary), so the speakers never blur.
              { backgroundColor: theme.surface, borderColor: theme.border },
            ]}
          >
            {reminder ? (
              <>
                <ThemedText style={styles.text}>{reminder.lead}</ThemedText>
                {recapInBubble && (
                  <ThemedText style={styles.text}>{brief.recap}</ThemedText>
                )}
              </>
            ) : (
              <>
                {recapInBubble && (
                  <ThemedText style={styles.text}>{brief.recap}</ThemedText>
                )}
                {!dismissed && <BriefStatTiles stats={brief.stats} />}
                {!dismissed && brief.pointer && (
                  <ThemedText style={styles.text}>{brief.pointer}</ThemedText>
                )}
              </>
            )}
          </View>
        )}

        {reminder && answersVisible && (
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
        )}
      </View>
    </Animated.View>
  );
}

/** The lockup's mark: twice the thread's, so it reads as the coach's face. */
const LOCKUP_MARK_SIZE = 44;

const styles = StyleSheet.create({
  // Fills the chat's empty space: the lockup takes what the message leaves,
  // and the message sits on the composer with no space of its own under it.
  container: { flexGrow: 1, paddingTop: Spacing.md },
  greetingArea: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: Spacing.sm,
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.xl,
    paddingBottom: Spacing.xl,
  },
  // The recap under the greeting: one quiet line, not a second heading.
  subline: {
    fontSize: 15,
    lineHeight: 22,
    fontFamily: FontFamily.regular,
    textAlign: "center",
  },
  message: { paddingHorizontal: Spacing.lg, gap: Spacing.sm },
  messageFlush: { paddingHorizontal: 0 },
  // The user bubble's shape (`ChatBubble`), mirrored to the coach's side.
  bubble: {
    alignSelf: "flex-start",
    maxWidth: "85%",
    gap: Spacing.sm,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
    borderRadius: BorderRadius.md,
    borderBottomLeftRadius: BorderRadius.xs,
    borderWidth: StyleSheet.hairlineWidth,
  },
  text: { fontSize: 15, lineHeight: 23, fontFamily: FontFamily.regular },
  // The empty chat's one centred line.
  greeting: {
    fontFamily: FontFamily.semiBold,
    fontSize: 24,
    lineHeight: 32,
    textAlign: "center",
  },
  // The answers are the app's compact action pills (`action-pill.ts`).
  // The vertical padding is room for the pills' 4pt hitSlop, which RN clips
  // to the parent: without it the outer rows stop short of 44pt.
  actions: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: Spacing.sm,
    paddingTop: Spacing.xs,
    paddingBottom: Spacing.xs,
  },
});
