import { Pressable, StyleSheet, View } from "react-native";
import { Feather } from "@expo/vector-icons";
import Animated, { FadeIn } from "react-native-reanimated";

import { ThemedText } from "@/components/ThemedText";
import { InlineError } from "@/components/InlineError";
import { PressableScale } from "@/components/PressableScale";
import { useTheme } from "@/hooks/useTheme";
import { useHaptics } from "@/hooks/useHaptics";
import { useAccessibility } from "@/hooks/useAccessibility";
import type { ReplyRating } from "@/hooks/useReplyRating";
import { chatReplyTextFadeMs } from "@/constants/animations";
import {
  BorderRadius,
  Spacing,
  LINK_TEXT_TINT_OPACITY,
  withOpacity,
} from "@/constants/theme";
import { CHAT_MESSAGE_FEEDBACK_REASONS } from "@shared/constants/chat-message-feedback";

/**
 * Thumbs up and down under a saved Coach reply (Coach v2 step 1), in the
 * reply's action row beside Report. A thumbs down then offers a fixed list
 * of reasons in place, the way the report menu opens; a reason is optional.
 * Tapping the chosen thumb again takes the rating back. The state lives in
 * `useReplyRating`, shared with the reply row's screen-reader actions.
 * `part`: a row with buttons after the thumbs draws the reasons last, so they
 * open under the whole row.
 */
export default function ThumbsButtons({
  state,
  part = "all",
}: {
  state: ReplyRating;
  part?: "all" | "thumbs" | "reasons";
}) {
  const { theme } = useTheme();
  const haptics = useHaptics();
  const { reducedMotion } = useAccessibility();
  const { rating, reasonsOpen, sending, error } = state;
  const entering = reducedMotion
    ? undefined
    : FadeIn.duration(chatReplyTextFadeMs);

  const thumb = (which: "up" | "down", label: string) => {
    const chosen = rating === which;
    return (
      <Pressable
        onPress={() => {
          haptics.selection();
          void state.rate(which);
        }}
        disabled={sending}
        style={({ pressed }) => [styles.icon, pressed && styles.pressed]}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityHint={chosen ? "Takes your rating back" : undefined}
        accessibilityState={{ selected: chosen }}
      >
        <Feather
          name={which === "up" ? "thumbs-up" : "thumbs-down"}
          size={15}
          color={chosen ? theme.link : theme.textSecondary}
        />
      </Pressable>
    );
  };

  return (
    <>
      {part === "reasons" ? null : (
        <>
          {thumb("up", "Helpful")}
          {thumb("down", "Not helpful")}
        </>
      )}
      {part !== "thumbs" && reasonsOpen ? (
        <Animated.View entering={entering} style={styles.menu}>
          <ThemedText type="small" style={{ color: theme.text }}>
            What went wrong? (optional)
          </ThemedText>
          <View style={styles.reasons}>
            {CHAT_MESSAGE_FEEDBACK_REASONS.map((r) => (
              <PressableScale
                key={r.id}
                onPress={() => {
                  haptics.selection();
                  void state.chooseReason(r.id);
                }}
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
              onPress={state.closeReasons}
              style={({ pressed }) => [styles.skip, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel="Skip"
            >
              <ThemedText type="small" style={{ color: theme.textSecondary }}>
                Skip
              </ThemedText>
            </Pressable>
          </View>
        </Animated.View>
      ) : null}
      {part !== "thumbs" && error ? (
        <View style={styles.errorLine}>
          <InlineError message={error} />
        </View>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  // A real 44pt box, not hitSlop (Android clips hitSlop to the parent).
  icon: {
    minWidth: 44,
    minHeight: 44,
    justifyContent: "center",
    alignItems: "center",
  },
  pressed: { opacity: 0.6 },
  // In the wrapping action row, the reasons drop to their own full line,
  // stepped back onto the reply's text edge (the row starts 14pt left of it).
  menu: {
    flexBasis: "100%",
    paddingLeft: 14,
    gap: Spacing.sm,
    paddingVertical: Spacing.sm,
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
  skip: {
    minHeight: 44,
    minWidth: 44,
    justifyContent: "center",
    paddingHorizontal: Spacing.sm,
  },
  errorLine: { flexBasis: "100%", paddingLeft: 14 },
});
