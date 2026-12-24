import React, { useRef, useState } from "react";
import { AccessibilityInfo, Pressable, StyleSheet, View } from "react-native";
import { Feather } from "@expo/vector-icons";
import { NotificationFeedbackType } from "expo-haptics";

import { ThemedText } from "@/components/ThemedText";
import { InlineError } from "@/components/InlineError";
import { PressableScale } from "@/components/PressableScale";
import { useTheme } from "@/hooks/useTheme";
import { useHaptics } from "@/hooks/useHaptics";
import { useReportRecipe } from "@/hooks/useReportRecipe";
import {
  BorderRadius,
  Spacing,
  LINK_TEXT_TINT_OPACITY,
  withOpacity,
} from "@/constants/theme";
import {
  RECIPE_REPORT_REASONS,
  type RecipeReportReason,
} from "@shared/constants/recipe-report";

const DONE_TEXT = "Reported. Thank you.";
const QUEUED_TEXT = "Report saved. We'll send it when you're back online.";
const QUESTION = "What is wrong with this recipe?";

/**
 * Report control for a shared community recipe, shown after its steps. The
 * reasons open in place. "Reported" is remembered only while the page stays
 * open; a repeat report is harmless, the server keeps the first.
 */
export function ReportRecipeButton({ recipeId }: { recipeId: number }) {
  const { theme } = useTheme();
  const haptics = useHaptics();
  const { mutateAsync } = useReportRecipe(recipeId);
  const [open, setOpen] = useState(false);
  const [doneText, setDoneText] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Read synchronously: two fast taps land before `sending` re-renders.
  const isSending = useRef(false);

  const send = async (reason: RecipeReportReason) => {
    if (isSending.current) return;
    isSending.current = true;
    setSending(true);
    setError(null);
    haptics.selection();
    // No try/finally: it would opt this component out of React Compiler.
    const result = await mutateAsync(reason).catch(() => null);
    isSending.current = false;
    setSending(false);
    if (result) {
      const text = result.queued ? QUEUED_TEXT : DONE_TEXT;
      setDoneText(text);
      haptics.notification(NotificationFeedbackType.Success);
      AccessibilityInfo.announceForAccessibility(text);
    } else {
      // InlineError announces itself.
      setError("Couldn't send the report. Please try again.");
      haptics.notification(NotificationFeedbackType.Error);
    }
  };

  if (doneText) {
    return (
      <View style={[styles.wrap, styles.row]}>
        <Feather
          name="flag"
          size={16}
          color={theme.textSecondary}
          accessible={false}
        />
        <ThemedText
          type="small"
          style={[styles.doneText, { color: theme.textSecondary }]}
        >
          {doneText}
        </ThemedText>
      </View>
    );
  }

  if (!open) {
    return (
      <Pressable
        onPress={() => {
          setOpen(true);
          // This button unmounts as the reasons open, so say what changed.
          AccessibilityInfo.announceForAccessibility(
            `${QUESTION} Choose a reason.`,
          );
        }}
        style={({ pressed }) => [
          styles.wrap,
          styles.row,
          pressed && styles.pressed,
        ]}
        accessibilityRole="button"
        accessibilityLabel="Report this recipe"
      >
        <Feather
          name="flag"
          size={16}
          color={theme.textSecondary}
          accessible={false}
        />
        <ThemedText type="small" style={{ color: theme.textSecondary }}>
          Report this recipe
        </ThemedText>
      </Pressable>
    );
  }

  return (
    <View style={[styles.wrap, styles.menu]}>
      <ThemedText type="small" style={{ color: theme.text }}>
        {QUESTION}
      </ThemedText>
      <View style={styles.reasons}>
        {RECIPE_REPORT_REASONS.map((r) => (
          <PressableScale
            key={r.id}
            onPress={() => void send(r.id)}
            disabled={sending}
            style={[
              styles.reason,
              {
                borderColor: withOpacity(theme.link, 0.4),
                backgroundColor: withOpacity(
                  theme.link,
                  LINK_TEXT_TINT_OPACITY,
                ),
                opacity: sending ? 0.5 : 1,
              },
            ]}
            accessibilityRole="button"
            accessibilityLabel={r.label}
            accessibilityState={{ disabled: sending }}
          >
            <ThemedText type="small" style={{ color: theme.link }}>
              {r.label}
            </ThemedText>
          </PressableScale>
        ))}
        <Pressable
          onPress={() => {
            setOpen(false);
            setError(null);
            AccessibilityInfo.announceForAccessibility("Report cancelled.");
          }}
          disabled={sending}
          style={({ pressed }) => [styles.cancel, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel="Cancel"
          accessibilityState={{ disabled: sending }}
        >
          <ThemedText type="small" style={{ color: theme.textSecondary }}>
            Cancel
          </ThemedText>
        </Pressable>
      </View>
      <InlineError message={error} />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginHorizontal: Spacing.lg, marginBottom: Spacing.xl },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
    minHeight: 44,
  },
  doneText: { flexShrink: 1 },
  pressed: { opacity: 0.6 },
  menu: { gap: Spacing.sm },
  reasons: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: Spacing.sm,
  },
  reason: {
    minHeight: 44,
    justifyContent: "center",
    paddingHorizontal: Spacing.md,
    borderRadius: BorderRadius.md,
    borderWidth: 1,
  },
  cancel: {
    minHeight: 44,
    minWidth: 44,
    justifyContent: "center",
    paddingHorizontal: Spacing.sm,
  },
});
