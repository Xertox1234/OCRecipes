import React from "react";
import { StyleSheet, View, Pressable, AccessibilityInfo } from "react-native";
import { Feather } from "@expo/vector-icons";
import Animated, { FadeInUp } from "react-native-reanimated";

import { ChatBubble } from "@/components/ChatBubble";
import { ThemedText } from "@/components/ThemedText";
import { useTheme } from "@/hooks/useTheme";
import { useAccessibility } from "@/hooks/useAccessibility";
import {
  Spacing,
  FontFamily,
  BorderRadius,
  withOpacity,
} from "@/constants/theme";
import {
  SUGGESTED_PROMPTS,
  type SuggestedPrompt,
} from "@/screens/coach-teaching-prompts";

/**
 * The free coach's starter prompts on an empty chat (spec 2026-10-30): "ask"
 * prompts go to the coach, while the teaching and Pro prompts are answered
 * right here, under the prompts, with no AI call.
 */
export const SuggestedPrompts = React.memo(function SuggestedPrompts({
  onSelect,
  onOpenCamera,
  onUpgrade,
  variant = "full",
}: {
  onSelect: (prompt: string) => void;
  onOpenCamera: () => void;
  onUpgrade: () => void;
  /**
   * "actions-only": under the opening brief, which already greets and offers
   * questions — keep just the camera (teach) and Pro prompts reachable.
   */
  variant?: "full" | "actions-only";
}) {
  const { theme } = useTheme();
  const { reducedMotion } = useAccessibility();
  // A teaching or Pro prompt is answered here, under the prompts.
  const [answered, setAnswered] = React.useState<Exclude<
    SuggestedPrompt,
    { kind: "ask" }
  > | null>(null);

  const handlePress = (prompt: SuggestedPrompt) => {
    if (prompt.kind === "ask") {
      onSelect(prompt.text);
    } else {
      setAnswered(prompt);
      // No chat message carries this answer, so tell screen readers directly
      // (no live region here, so on both platforms).
      AccessibilityInfo.announceForAccessibility(prompt.answer);
    }
  };

  const prompts =
    variant === "actions-only"
      ? SUGGESTED_PROMPTS.filter((p) => p.kind !== "ask")
      : SUGGESTED_PROMPTS;

  return (
    <View style={styles.suggestionsContainer}>
      {variant === "full" && (
        <View style={styles.suggestionsHeader}>
          <View
            style={[
              styles.coachAvatar,
              { backgroundColor: withOpacity(theme.link, 0.12) },
            ]}
          >
            <Feather
              name="heart"
              size={24}
              color={theme.link}
              accessible={false}
            />
          </View>
          <ThemedText type="h4" style={styles.suggestionsTitle}>
            NutriCoach
          </ThemedText>
          <ThemedText
            type="small"
            style={[styles.suggestionsSubtitle, { color: theme.textSecondary }]}
          >
            I can help with nutrition advice, meal planning, and reaching your
            health goals. Try asking:
          </ThemedText>
        </View>
      )}
      <View style={styles.promptsGrid}>
        {prompts.map((prompt, index) => (
          <Animated.View
            key={prompt.text}
            entering={
              reducedMotion
                ? undefined
                : FadeInUp.delay(index * 80).duration(300)
            }
          >
            <Pressable
              onPress={() => handlePress(prompt)}
              style={({ pressed }) => [
                styles.promptChip,
                {
                  backgroundColor: pressed
                    ? withOpacity(theme.link, 0.15)
                    : withOpacity(theme.link, 0.08),
                  borderColor: withOpacity(theme.link, 0.2),
                },
              ]}
              accessibilityRole="button"
              accessibilityLabel={`Suggested prompt: ${prompt.text}${
                prompt.kind === "pro" ? " (Pro)" : ""
              }`}
            >
              <Feather
                name="message-circle"
                size={14}
                color={theme.link}
                style={styles.promptIcon}
              />
              <ThemedText
                type="small"
                style={[styles.promptText, { color: theme.text }]}
              >
                {prompt.text}
              </ThemedText>
              {prompt.kind === "pro" ? (
                <View
                  style={[
                    styles.proBadge,
                    { backgroundColor: theme.accentSolid },
                  ]}
                  accessible={false}
                >
                  <ThemedText
                    style={[styles.proBadgeText, { color: theme.onAccent }]}
                  >
                    Pro
                  </ThemedText>
                </View>
              ) : null}
            </Pressable>
          </Animated.View>
        ))}
      </View>
      {answered ? (
        <View style={styles.teachingAnswer}>
          <ChatBubble role="assistant" content={answered.answer} />
          <Pressable
            onPress={answered.kind === "teach" ? onOpenCamera : onUpgrade}
            accessibilityRole="button"
            accessibilityLabel={answered.actionLabel}
            style={({ pressed }) => [
              styles.teachingAction,
              {
                backgroundColor: theme.text,
                opacity: pressed ? 0.85 : 1,
              },
            ]}
          >
            <ThemedText
              style={[
                styles.teachingActionText,
                { color: theme.backgroundRoot },
              ]}
            >
              {answered.actionLabel}
            </ThemedText>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  proBadge: {
    marginLeft: Spacing.xs,
    paddingHorizontal: Spacing.xs,
    borderRadius: BorderRadius.xs,
  },
  proBadgeText: {
    fontSize: 11,
    fontFamily: FontFamily.semiBold,
  },
  teachingAnswer: {
    marginTop: Spacing.lg,
    gap: Spacing.sm,
  },
  teachingAction: {
    alignSelf: "flex-start",
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.sm,
    borderRadius: BorderRadius.full,
    minHeight: 44,
    justifyContent: "center",
  },
  teachingActionText: {
    fontSize: 15,
    fontFamily: FontFamily.semiBold,
  },
  suggestionsContainer: {
    paddingHorizontal: Spacing.xl,
    alignItems: "center",
  },
  suggestionsHeader: {
    alignItems: "center",
    marginBottom: Spacing.xl,
  },
  coachAvatar: {
    width: 56,
    height: 56,
    borderRadius: 28,
    justifyContent: "center",
    alignItems: "center",
    marginBottom: Spacing.md,
  },
  suggestionsTitle: {
    fontFamily: FontFamily.bold,
    marginBottom: Spacing.xs,
  },
  suggestionsSubtitle: {
    textAlign: "center",
    lineHeight: 20,
    paddingHorizontal: Spacing.lg,
  },
  promptsGrid: {
    width: "100%",
    gap: Spacing.sm,
  },
  promptChip: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
    borderRadius: BorderRadius.card,
    borderWidth: 1,
  },
  promptIcon: {
    marginRight: Spacing.sm,
  },
  promptText: {
    fontFamily: FontFamily.medium,
    flex: 1,
  },
});
