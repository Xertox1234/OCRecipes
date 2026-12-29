/**
 * The Coach chat's words, without bubbles: yours on the right in the colour
 * you picked, the Coach's on the left. Neither has a side padding of its own:
 * both start at the edge of the list, where the cards do.
 * Spec: docs/superpowers/specs/2026-12-25-line-parts.md, Messages.
 */
import React, { memo } from "react";
import { Pressable, StyleSheet, View, type ViewInstance } from "react-native";
import Animated, { FadeIn, FadeInUp } from "react-native-reanimated";

import {
  COPY_ACTION,
  getReplyAccessibilityActions,
  handleRateAccessibilityAction,
  handleSpeakAccessibilityAction,
} from "@/components/chat-bubble-utils";
import { splitLead } from "@/components/coach/message-text-utils";
import { MarkdownText } from "@/components/MarkdownText";
import { KitText } from "@/components/kit";
import { ThemedText } from "@/components/ThemedText";
import { chatReplyTextFadeMs, chatSentEntrance } from "@/constants/animations";
import { FontFamily, Spacing } from "@/constants/theme";
import { useAccessibility } from "@/hooks/useAccessibility";
import { useTheme } from "@/hooks/useTheme";
import { spokenMarkdown } from "@shared/lib/markdown-text";

export const YourWords = memo(function YourWords({
  text,
  animateEntry = false,
  lifting = false,
  wordsRef,
}: {
  text: string;
  /** Just sent. A saved message appears in place. */
  animateEntry?: boolean;
  /** The words are on their way here from the message line (`SendLift`). */
  lifting?: boolean;
  wordsRef?: React.Ref<ViewInstance>;
}) {
  const { theme } = useTheme();
  const { reducedMotion } = useAccessibility();
  if (!text) return null;
  return (
    <Animated.View
      entering={
        animateEntry && !lifting && !reducedMotion
          ? FadeInUp.duration(chatSentEntrance.duration)
              .easing(chatSentEntrance.easing)
              .withInitialValues({
                opacity: 0,
                transform: [{ translateY: chatSentEntrance.rise }],
              })
          : undefined
      }
      style={styles.yours}
      accessible
      accessibilityRole="text"
      accessibilityLabel={`You: ${text}`}
    >
      <View
        ref={wordsRef}
        collapsable={false}
        style={[styles.yourPlace, lifting && styles.hidden]}
      >
        <ThemedText style={[yourTextStyle, { color: theme.link }]}>
          {text}
        </ThemedText>
      </View>
    </Animated.View>
  );
});

const EDIT_ACTIONS = [{ name: "edit", label: "Edit" }];

/** A closing "Try again.", which the button beside it says too. */
const SAYS_TRY_AGAIN = /([.!?]) (?:Please try|Try) again\.$/;

/** Your words when they didn't go: still there, with why and a way on. */
export const UnsentWords = memo(function UnsentWords({
  id,
  text,
  reason,
  canRetry,
  busy,
  onRetry,
  onEdit,
}: {
  id: string;
  text: string;
  reason: string;
  canRetry: boolean;
  /** Something else is being sent. */
  busy: boolean;
  onRetry: (id: string) => void;
  /** Back into the message box. */
  onEdit: (id: string) => void;
}) {
  const { theme } = useTheme();
  return (
    <View style={styles.yours} testID={`unsent-${id}`}>
      <Pressable
        onPress={() => onEdit(id)}
        style={({ pressed }) => [styles.unsent, pressed && styles.pressed]}
        accessibilityRole="text"
        accessibilityLabel={`You, not sent: ${text}`}
        accessibilityActions={EDIT_ACTIONS}
        onAccessibilityAction={(e) => {
          if (e.nativeEvent.actionName === "edit") onEdit(id);
        }}
      >
        <ThemedText
          style={[
            styles.yourPlace,
            yourTextStyle,
            { color: theme.textSecondary },
          ]}
        >
          {text}
        </ThemedText>
      </Pressable>
      <View style={styles.why}>
        <KitText variant="secondary">
          {canRetry ? reason.replace(SAYS_TRY_AGAIN, "$1") : reason}
        </KitText>
        {canRetry ? (
          <Pressable
            onPress={() => onRetry(id)}
            disabled={busy}
            accessibilityState={{ disabled: busy }}
            style={({ pressed }) => [
              styles.again,
              (pressed || busy) && styles.pressed,
            ]}
            accessibilityRole="button"
            accessibilityLabel="Try again"
            accessibilityHint="Sends this message again"
          >
            <ThemedText
              type="small"
              style={[styles.againText, { color: theme.link }]}
            >
              Try again
            </ThemedText>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
});

/**
 * Memoized: a streaming chat re-renders its parent about 20 times a second,
 * and each draw parses the markdown (coach chat audit 2026-11-24, L37).
 */
export const CoachWords = memo(function CoachWords({
  text,
  size,
  animateEntry = false,
  onSpeak,
  isSpeaking = false,
  rating,
  onRate,
  onCopy,
}: {
  text: string;
  /** The newest reply opens with a bigger sentence; an older one is quiet. */
  size: "newest" | "older";
  /** Still arriving. A saved reply appears in place. */
  animateEntry?: boolean;
  onSpeak?: () => void;
  isSpeaking?: boolean;
  /** The chosen thumb, or null. Used only with `onRate`. */
  rating?: "up" | "down" | null;
  onRate?: (rating: "up" | "down") => void;
  onCopy?: () => void;
}) {
  const { theme } = useTheme();
  const { reducedMotion } = useAccessibility();
  if (!text) return null;
  const { lead, rest } =
    size === "newest" ? splitLead(text) : { lead: "", rest: text };
  return (
    <Animated.View
      entering={
        animateEntry && !reducedMotion
          ? FadeIn.duration(chatReplyTextFadeMs)
          : undefined
      }
      style={styles.coach}
      accessible
      accessibilityRole="text"
      accessibilityLabel={`NutriCoach: ${spokenMarkdown(text)}`}
      accessibilityActions={getReplyAccessibilityActions(
        !!onSpeak,
        isSpeaking,
        onRate ? rating : undefined,
        !!onCopy,
      )}
      onAccessibilityAction={(e) => {
        handleSpeakAccessibilityAction(e.nativeEvent.actionName, onSpeak);
        handleRateAccessibilityAction(e.nativeEvent.actionName, onRate);
        if (e.nativeEvent.actionName === COPY_ACTION) onCopy?.();
      }}
    >
      {lead ? (
        <MarkdownText style={[styles.lead, { color: theme.text }]}>
          {lead}
        </MarkdownText>
      ) : null}
      {rest ? (
        <MarkdownText
          style={
            size === "newest"
              ? [styles.rest, { color: theme.text }]
              : [styles.older, { color: theme.textSecondary }]
          }
        >
          {rest}
        </MarkdownText>
      ) : null}
    </Animated.View>
  );
});

/** One row of the newest reply's opening sentence, and the room under it: how
 *  far the first words push down what stands below them. */
export const FIRST_WORDS = { row: 26, gap: Spacing.sm };

const styles = StyleSheet.create({
  yours: {
    alignItems: "flex-end",
    // Cards and suggestions have a gap above them but none below.
    marginTop: Spacing.lg,
    marginBottom: Spacing.md,
  },
  yourPlace: { maxWidth: "80%" },
  hidden: { opacity: 0 },
  yourText: {
    fontFamily: FontFamily.medium,
    fontWeight: "500",
    fontSize: 16,
    lineHeight: 24,
  },
  unsent: {
    width: "100%",
    minHeight: 44,
    alignItems: "flex-end",
    justifyContent: "center",
  },
  why: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "flex-end",
    columnGap: Spacing.md,
  },
  again: { minHeight: 44, minWidth: 44, justifyContent: "center" },
  againText: { fontFamily: FontFamily.semiBold, fontWeight: "600" },
  pressed: { opacity: 0.6 },
  coach: { gap: 6, marginBottom: FIRST_WORDS.gap },
  lead: {
    fontFamily: FontFamily.medium,
    fontSize: 18,
    lineHeight: FIRST_WORDS.row,
  },
  rest: { fontFamily: FontFamily.medium, fontSize: 16, lineHeight: 24 },
  older: { fontFamily: FontFamily.medium, fontSize: 14, lineHeight: 21 },
});

/** How wide your words get before they wrap. */
export const yourPlaceStyle = styles.yourPlace;
/** Also what `SendLift` draws, so the words land as they are. */
export const yourTextStyle = styles.yourText;
