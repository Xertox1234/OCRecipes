import { Pressable, StyleSheet, Text, View } from "react-native";
import { Feather } from "@expo/vector-icons";

import ReportReplyButton from "@/components/coach/ReportReplyButton";
import ThumbsButtons from "@/components/coach/ThumbsButtons";
import type { ReplyRating } from "@/hooks/useReplyRating";
import { useTheme } from "@/hooks/useTheme";
import { Spacing, FontFamily } from "@/constants/theme";

interface ReplyActionsProps {
  messageId: number;
  /** Read aloud; left out, the row has no speak control. */
  onSpeak?: () => void;
  isSpeaking: boolean;
  /** Only the reply that can be regenerated passes this. */
  onRetry?: () => void;
  /** Off while the footer still holds the rest of this reply. */
  showReport?: boolean;
  /** Thumbs (Coach v2 step 1); left out on a reply that cannot be rated —
   *  held, still streaming, or a fixed safety reply. */
  rating?: ReplyRating;
  /** The new home (Phase 6): the thumbs first, and "Try again" as an icon. */
  home?: boolean;
  /** Opens on the report reasons. */
  reportOpen?: boolean;
}

/**
 * The quiet row under a saved AI reply: read aloud, thumbs, report and regenerate,
 * side by side and lined up with the reply's text, so every reply ends the
 * same short way instead of a speaker on the right and a flag a line lower.
 */
export default function ReplyActions({
  messageId,
  onSpeak,
  isSpeaking,
  onRetry,
  showReport = true,
  rating,
  home = false,
  reportOpen = false,
}: ReplyActionsProps) {
  const { theme } = useTheme();
  if (!onSpeak && !onRetry && !showReport && !rating) return null;
  const report = showReport ? (
    // A new one when the menu asks for the reasons: it opens as it mounts.
    <ReportReplyButton
      key={reportOpen ? "open" : "closed"}
      messageId={messageId}
      inline
      startOpen={reportOpen}
    />
  ) : null;
  return (
    <View style={styles.row} testID={`reply-actions-${messageId}`}>
      {home && rating ? <ThumbsButtons state={rating} part="thumbs" /> : null}
      {onSpeak ? (
        <Pressable
          onPress={onSpeak}
          style={({ pressed }) => [styles.icon, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel={isSpeaking ? "Stop reading aloud" : "Read aloud"}
          accessibilityState={{ selected: isSpeaking }}
          // Touch-only: the reply row above carries this as an accessibility
          // action, since iOS cannot reach a child of an accessible row.
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          <Feather
            name={isSpeaking ? "stop-circle" : "volume-2"}
            size={16}
            color={isSpeaking ? theme.link : theme.textSecondary}
          />
        </Pressable>
      ) : null}
      {!home && rating ? <ThumbsButtons state={rating} /> : null}
      {home ? null : report}
      {onRetry && home ? (
        <Pressable
          onPress={onRetry}
          style={({ pressed }) => [styles.icon, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel="Try again"
          accessibilityHint="Asks your question again and replaces this reply"
        >
          <Feather name="rotate-ccw" size={15} color={theme.textSecondary} />
        </Pressable>
      ) : null}
      {home ? report : null}
      {home && rating ? <ThumbsButtons state={rating} part="reasons" /> : null}
      {onRetry && !home ? (
        <Pressable
          onPress={onRetry}
          style={({ pressed }) => [styles.retry, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel="Regenerate response"
        >
          <Feather name="rotate-ccw" size={14} color={theme.textSecondary} />
          <Text style={[styles.retryText, { color: theme.textSecondary }]}>
            Regenerate
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  // Lines up with the reply text: the row's side padding plus the avatar dot
  // (22) and its gap (9). The first icon's 44pt box starts 14pt before its
  // glyph, so pull the row back by that much to sit the glyph on the text edge.
  row: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    paddingLeft: Spacing.lg + 31 - 14,
    paddingRight: Spacing.lg,
    marginTop: -Spacing.sm,
    marginBottom: Spacing.xs,
  },
  // A real 44pt box, not hitSlop (Android clips hitSlop to the parent).
  icon: {
    minWidth: 44,
    minHeight: 44,
    justifyContent: "center",
    alignItems: "center",
  },
  retry: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.xs,
    paddingHorizontal: Spacing.sm,
  },
  retryText: { fontFamily: FontFamily.regular, fontSize: 13 },
  pressed: { opacity: 0.6 },
});
