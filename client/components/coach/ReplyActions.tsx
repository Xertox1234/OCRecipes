import type { Ref } from "react";
import { Pressable, StyleSheet, View, type ViewInstance } from "react-native";
import { Feather } from "@expo/vector-icons";

import ReportReplyButton from "@/components/coach/ReportReplyButton";
import ThumbsButtons from "@/components/coach/ThumbsButtons";
import type { ReplyRating } from "@/hooks/useReplyRating";
import { useTheme } from "@/hooks/useTheme";
import { Spacing } from "@/constants/theme";

interface ReplyActionsProps {
  messageId: number;
  /** Read aloud; left out, the row has no speak control. */
  onSpeak?: () => void;
  isSpeaking: boolean;
  menuOpen: boolean;
  /** The three dots: opens or closes the reply's menu. */
  onMenu: () => void;
  /** The dots, for the focus to come back to. */
  menuRef?: Ref<ViewInstance>;
  /** For the reasons after a thumbs down; left out on a reply that cannot be
   *  rated. */
  rating?: ReplyRating;
  /** The report reasons are open. */
  reporting: boolean;
  onReportCancel: () => void;
  onReportSent: () => void;
}

/**
 * The quiet row under a saved AI reply: read aloud and three dots, on the
 * reply's text edge. What a choice in the menu asks next (why it didn't help,
 * what to report) opens under the row.
 */
export default function ReplyActions({
  messageId,
  onSpeak,
  isSpeaking,
  menuOpen,
  onMenu,
  menuRef,
  rating,
  reporting,
  onReportCancel,
  onReportSent,
}: ReplyActionsProps) {
  const { theme } = useTheme();
  return (
    <View style={styles.row} testID={`reply-actions-${messageId}`}>
      {onSpeak ? (
        <Pressable
          onPress={onSpeak}
          style={({ pressed }) => [styles.icon, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel={isSpeaking ? "Stop reading aloud" : "Read aloud"}
          accessibilityState={{ selected: isSpeaking }}
          // Touch-only: the reply above carries this as an accessibility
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
      <Pressable
        ref={menuRef}
        onPress={onMenu}
        style={({ pressed }) => [styles.icon, pressed && styles.pressed]}
        accessibilityRole="button"
        accessibilityLabel="More"
        accessibilityHint={
          menuOpen ? "Closes this reply's menu" : "Opens this reply's menu"
        }
        accessibilityState={{ expanded: menuOpen }}
      >
        <Feather name="more-horizontal" size={16} color={theme.textSecondary} />
      </Pressable>
      {rating ? <ThumbsButtons state={rating} part="reasons" /> : null}
      {reporting ? (
        <ReportReplyButton
          messageId={messageId}
          inline
          startOpen
          onCancel={onReportCancel}
          onSent={onReportSent}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  // The first icon's 44pt box starts 14pt before its glyph, so the row is
  // pulled back by that much to sit the glyph on the text edge.
  row: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    marginLeft: -14,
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
  pressed: { opacity: 0.6 },
});
