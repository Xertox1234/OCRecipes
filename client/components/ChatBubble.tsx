import React from "react";
import { View, StyleSheet, Pressable } from "react-native";
import { Feather } from "@expo/vector-icons";
import Animated, { FadeIn, FadeInUp } from "react-native-reanimated";

import { ThemedText } from "@/components/ThemedText";
import CoachMark, { COACH_MARK_GAP } from "@/components/coach/CoachMark";
import { MarkdownText } from "@/components/MarkdownText";
import { spokenMarkdown } from "@shared/lib/markdown-text";
import { useTheme } from "@/hooks/useTheme";
import { useAccessibility } from "@/hooks/useAccessibility";
import { Spacing, FontFamily, BorderRadius } from "@/constants/theme";
import { chatReplyTextFadeMs, chatSentEntrance } from "@/constants/animations";
import {
  COPY_ACTION,
  getReplyAccessibilityActions,
  handleRateAccessibilityAction,
  handleSpeakAccessibilityAction,
} from "./chat-bubble-utils";

interface ChatBubbleProps {
  role: "user" | "assistant" | "system";
  content: string;
  /** Kept for call-site backwards compatibility — no longer affects rendering. */
  isStreaming?: boolean;
  onSpeak?: () => void;
  isSpeaking?: boolean;
  /** False where the reply's own action row draws Read aloud (Coach
   *  chat); the row still carries the speak accessibility action. */
  showSpeakButton?: boolean;
  /** Animate in on mount. Only a live copy sets this (a message just sent,
   *  a reply streaming in); saved messages (history, scroll-back, the swap
   *  once a reply is saved) appear in place instead of replaying it. */
  animateEntry?: boolean;
  /** The reply's thumbs (Coach v2 step 1), offered as actions on the row:
   *  the chosen one, or null. Left out, the reply cannot be rated. */
  rating?: "up" | "down" | null;
  onRate?: (rating: "up" | "down") => void;
  /** Copies the reply; an action on the row, for a screen reader. */
  onCopy?: () => void;
}

/**
 * Memoized: its props are plain values, and a streaming chat re-renders its
 * parent about 20 times a second. Without it every saved bubble re-parsed its
 * markdown on each tick (coach chat audit 2026-11-24, L37).
 */
export const ChatBubble = React.memo(function ChatBubble({
  role,
  content,
  onSpeak,
  isSpeaking,
  showSpeakButton = true,
  animateEntry = false,
  rating,
  onRate,
  onCopy,
}: ChatBubbleProps) {
  const { theme } = useTheme();
  const { reducedMotion } = useAccessibility();
  const isUser = role === "user";

  if (!content) return null;

  const animate = animateEntry && !reducedMotion;

  if (isUser) {
    const entering = animate
      ? FadeInUp.duration(chatSentEntrance.duration)
          .easing(chatSentEntrance.easing)
          .withInitialValues({
            opacity: 0,
            transform: [{ translateY: chatSentEntrance.rise }],
          })
      : undefined;
    return (
      <Animated.View
        entering={entering}
        style={[styles.bubbleRow, styles.bubbleRowUser]}
        accessible
        accessibilityRole="text"
        accessibilityLabel={`You: ${content}`}
      >
        {/* A soft surface, not the accent (owner 2026-12-14): the person's
            words read as theirs without shouting over the coach's. */}
        <View
          testID="user-bubble"
          style={[
            styles.userBubble,
            { backgroundColor: theme.backgroundTertiary },
          ]}
        >
          <ThemedText
            type="body"
            style={[styles.userBubbleText, { color: theme.text }]}
          >
            {content}
          </ThemedText>
        </View>
      </Animated.View>
    );
  }

  // Assistant — canvas layout: avatar dot + full-width text. Only the text
  // fades in; the dot sits exactly where the thinking dot was, so the reply
  // takes over in place.
  return (
    <View
      style={[styles.bubbleRow, styles.bubbleRowAssistant]}
      accessible
      accessibilityRole="text"
      accessibilityLabel={`NutriCoach: ${spokenMarkdown(content)}`}
      accessibilityActions={getReplyAccessibilityActions(
        !!onSpeak,
        !!isSpeaking,
        onRate ? rating : undefined,
        !!onCopy,
      )}
      onAccessibilityAction={(e) => {
        handleSpeakAccessibilityAction(e.nativeEvent.actionName, onSpeak);
        handleRateAccessibilityAction(e.nativeEvent.actionName, onRate);
        if (e.nativeEvent.actionName === COPY_ACTION) onCopy?.();
      }}
    >
      <View style={styles.markSlot}>
        <CoachMark />
      </View>
      <Animated.View
        entering={animate ? FadeIn.duration(chatReplyTextFadeMs) : undefined}
        style={styles.assistantContent}
      >
        <MarkdownText
          style={{ ...styles.assistantBubbleText, color: theme.text }}
        >
          {content}
        </MarkdownText>
        {onSpeak && showSpeakButton && (
          <Pressable
            onPress={onSpeak}
            style={styles.speakButton}
            accessibilityRole="button"
            accessibilityLabel={
              isSpeaking ? "Stop reading aloud" : "Read aloud"
            }
            accessibilityState={{ selected: isSpeaking }}
            // Touch-only: the row above carries this as an accessibility
            // action, since iOS cannot reach a child of an accessible row.
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          >
            <Feather
              name={isSpeaking ? "stop-circle" : "volume-2"}
              size={16}
              color={theme.textSecondary}
            />
          </Pressable>
        )}
      </Animated.View>
    </View>
  );
});

const styles = StyleSheet.create({
  bubbleRow: {
    flexDirection: "row",
    marginBottom: Spacing.sm,
    paddingHorizontal: Spacing.lg,
  },
  bubbleRowUser: {
    justifyContent: "flex-end",
    // Cards and reply chips have a gap above them but none below.
    marginTop: Spacing.md,
  },
  bubbleRowAssistant: {
    justifyContent: "flex-start",
    alignItems: "flex-start",
    gap: COACH_MARK_GAP, // keeps the text column aligned across layouts
  },
  // User bubble
  userBubble: {
    maxWidth: "80%",
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
    borderRadius: BorderRadius.md,
    borderBottomRightRadius: BorderRadius.xs,
  },
  userBubbleText: {
    fontSize: 15,
    lineHeight: 22,
    fontFamily: FontFamily.regular,
  },
  // Assistant canvas
  markSlot: {
    marginTop: 2,
    flexShrink: 0,
  },
  assistantContent: {
    flex: 1,
  },
  assistantBubbleText: {
    fontSize: 15,
    lineHeight: 23,
    fontFamily: FontFamily.regular,
  },
  // Shared
  // A real 44pt box (not hitSlop, which Android clips to the parent). The
  // icon stays top-right where it sat before; the box grows downward only,
  // so it never reaches up into the message text.
  speakButton: {
    alignSelf: "flex-end",
    minWidth: 44,
    minHeight: 44,
    alignItems: "flex-end",
    justifyContent: "flex-start",
    paddingTop: Spacing.xs + 2,
    paddingRight: 2,
  },
});
