import React, { useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  Pressable,
  StyleSheet,
  View,
  type ViewInstance,
} from "react-native";
import { Feather } from "@expo/vector-icons";
import { NotificationFeedbackType } from "expo-haptics";
import Animated, { FadeIn } from "react-native-reanimated";

import { ThemedText } from "@/components/ThemedText";
import { InlineError } from "@/components/InlineError";
import { PressableScale } from "@/components/PressableScale";
import { useTheme } from "@/hooks/useTheme";
import { useHaptics } from "@/hooks/useHaptics";
import { useAccessibility } from "@/hooks/useAccessibility";
import { focusForScreenReader } from "@/lib/a11y-focus";
import { useReportChatMessage } from "@/hooks/useReportChatMessage";
import { chatReplyTextFadeMs } from "@/constants/animations";
import {
  BorderRadius,
  Spacing,
  LINK_TEXT_TINT_OPACITY,
  withOpacity,
} from "@/constants/theme";
import {
  CHAT_MESSAGE_REPORT_REASONS,
  type ChatMessageReportReason,
} from "@shared/constants/chat-message-report";

const DONE_TEXT = "Reported. Thank you.";
const OPEN_TEXT = "What is wrong with this reply? Choose a reason.";

/**
 * The report control under a saved AI reply (privacy audit 2026-11-10, G7 —
 * Google Play asks that AI-generated content can be reported without leaving
 * the app). A small flag; tapping it opens the reasons in place, so it works
 * the same in the Coach tab, a chat screen and the coach sheet with no sheet
 * of its own. A report sends the reply's id and the reason, never the text.
 *
 * "Reported" is remembered only while this row stays mounted. A repeat report
 * is harmless: the server keeps the first.
 */
export default function ReportReplyButton({
  messageId,
  inline = false,
  startOpen = false,
  onCancel,
  onSent,
}: {
  messageId: number;
  /** Sits in a reply's action row (ReplyActions): no own indent, and an
   *  opened menu takes a full line below the row. */
  inline?: boolean;
  /** Opened from a menu that already said "Report". */
  startOpen?: boolean;
  /** Cancel, where a menu opened this and takes it away again. */
  onCancel?: () => void;
  onSent?: () => void;
}) {
  const { theme } = useTheme();
  const haptics = useHaptics();
  const { reducedMotion } = useAccessibility();
  const { mutateAsync } = useReportChatMessage();
  const [open, setOpen] = useState(startOpen);
  const [done, setDone] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Read synchronously: two fast taps land before `sending` re-renders.
  const isSending = useRef(false);

  // The menu that opened it is gone: a screen reader goes on at the question.
  const questionRef = useRef<ViewInstance>(null);
  useEffect(() => {
    if (startOpen) focusForScreenReader(questionRef);
  }, [startOpen]);

  const wrap = inline ? styles.inlineWrap : styles.wrap;
  const entering = reducedMotion
    ? undefined
    : FadeIn.duration(chatReplyTextFadeMs);

  const send = async (reason: ChatMessageReportReason) => {
    if (isSending.current) return;
    isSending.current = true;
    setSending(true);
    setError(null);
    haptics.selection();
    // No try/finally: it would opt this component out of React Compiler.
    const sent = await mutateAsync({ messageId, reason }).then(
      () => true,
      () => false,
    );
    isSending.current = false;
    setSending(false);
    if (sent) {
      setDone(true);
      onSent?.();
      haptics.notification(NotificationFeedbackType.Success);
      AccessibilityInfo.announceForAccessibility(DONE_TEXT);
    } else {
      // InlineError announces itself.
      setError("Couldn't send the report. Please try again.");
      haptics.notification(NotificationFeedbackType.Error);
    }
  };

  if (done) {
    return (
      <Animated.View entering={entering} style={[wrap, styles.doneRow]}>
        <Feather
          name="flag"
          size={14}
          color={theme.textSecondary}
          accessible={false}
        />
        <ThemedText type="caption" style={{ color: theme.textSecondary }}>
          {DONE_TEXT}
        </ThemedText>
      </Animated.View>
    );
  }

  if (!open) {
    return (
      <View style={wrap}>
        <Pressable
          onPress={() => {
            setOpen(true);
            // The flag unmounts as the menu opens, so say where focus went.
            AccessibilityInfo.announceForAccessibility(OPEN_TEXT);
          }}
          style={({ pressed }) => [
            styles.flag,
            inline && styles.inlineFlag,
            pressed && styles.pressed,
          ]}
          accessibilityRole="button"
          accessibilityLabel="Report this reply"
        >
          <Feather name="flag" size={14} color={theme.textSecondary} />
        </Pressable>
      </View>
    );
  }

  return (
    <Animated.View
      entering={entering}
      style={[wrap, styles.menu, inline && styles.inlineMenu]}
    >
      <View
        ref={questionRef}
        accessible
        accessibilityLabel="What is wrong with this reply?"
      >
        <ThemedText type="small" style={{ color: theme.text }}>
          What is wrong with this reply?
        </ThemedText>
      </View>
      <View style={styles.reasons}>
        {CHAT_MESSAGE_REPORT_REASONS.map((r) => (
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
            AccessibilityInfo.announceForAccessibility("Report cancelled.");
            if (onCancel) return onCancel();
            setOpen(false);
            setError(null);
          }}
          disabled={sending}
          style={({ pressed }) => [styles.cancel, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel="Cancel"
        >
          <ThemedText type="small" style={{ color: theme.textSecondary }}>
            Cancel
          </ThemedText>
        </Pressable>
      </View>
      <ThemedText type="caption" style={{ color: theme.textSecondary }}>
        We save which reply and your reason, not the text. Our Privacy Officer
        may read this reply to check it.
      </ThemedText>
      <InlineError message={error} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  // Lines up with the reply text: the row's side padding plus the avatar dot
  // (22) and its gap (9), as MemoryRefsTag does.
  wrap: {
    paddingLeft: Spacing.lg + 31,
    paddingRight: Spacing.lg,
    marginTop: -Spacing.xs,
  },
  inlineWrap: {},
  // In a wrapping action row, the menu drops to its own full line.
  // paddingLeft: the action row starts 14pt left of the text (its icons sit
  // centred in 44pt boxes), so the menu steps back onto the text edge.
  inlineMenu: { flexBasis: "100%", paddingLeft: 14 },
  inlineFlag: { alignItems: "center" },
  // A real 44pt box, not hitSlop (Android clips hitSlop to the parent).
  flag: {
    minWidth: 44,
    minHeight: 44,
    justifyContent: "center",
    alignItems: "flex-start",
  },
  pressed: { opacity: 0.6 },
  doneRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.xs,
    minHeight: 44,
  },
  menu: {
    gap: Spacing.sm,
    paddingVertical: Spacing.sm,
    marginBottom: Spacing.sm,
  },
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
