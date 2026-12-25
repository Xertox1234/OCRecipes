import React, { type Ref } from "react";
import {
  StyleSheet,
  useWindowDimensions,
  View,
  type ViewInstance,
} from "react-native";
import { Feather } from "@expo/vector-icons";

import { InlineError } from "@/components/InlineError";
import { Button, KitText } from "@/components/kit";
import { stackCardRow } from "@/components/kit/display-utils";
import { ThemedText } from "@/components/ThemedText";
import { Spacing } from "@/constants/theme";
import { useTheme } from "@/hooks/useTheme";

interface LineProps {
  icon: "check" | "rotate-ccw" | "clock";
  text: string;
  caption?: string;
  button?: {
    label: string;
    onPress: () => void;
    disabled?: boolean;
    /** What it acts on, for screen readers; default is the line's text. */
    about?: string;
  };
  error?: string | null;
  textRef: Ref<ViewInstance>;
  /** Among a card's other parts: no margins of its own. */
  within?: boolean;
}

/**
 * One line on a card for what was done or closed, with at most one button:
 * "3 dinners added to your plan  Undo".
 */
export function CardLine({
  icon,
  text,
  caption,
  button,
  error,
  textRef,
  within,
}: LineProps) {
  const { theme } = useTheme();
  // Beside a button at the largest text sizes, words broke in the middle.
  const stacked = stackCardRow(useWindowDimensions().fontScale);
  return (
    <View style={!within && styles.line}>
      <View style={[styles.row, stacked && styles.rowStacked]}>
        <View
          ref={textRef}
          accessible
          accessibilityLabel={caption ? `${text}. ${caption}` : text}
          style={[styles.words, stacked ? styles.wordsStacked : styles.fill]}
        >
          <Feather
            name={icon}
            size={16}
            color={
              icon === "check" ? theme.successOnSecondary : theme.textSecondary
            }
          />
          <View style={styles.shrink}>
            <ThemedText type="small">{text}</ThemedText>
            {caption ? <KitText variant="caption">{caption}</KitText> : null}
          </View>
        </View>
        {button ? (
          <Button
            variant="ghost"
            size="compact"
            onSecondary
            onPress={button.onPress}
            disabled={button.disabled}
            // Older cards in the chat can show the same button.
            accessibilityLabel={`${button.label}: ${button.about ?? text}`}
          >
            {button.label}
          </Button>
        ) : null}
      </View>
      {error ? <InlineError message={error} onSecondary /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  line: { paddingHorizontal: Spacing.md, paddingVertical: Spacing.xs },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
    minHeight: 44,
  },
  rowStacked: {
    flexDirection: "column",
    alignItems: "flex-start",
    justifyContent: "center",
  },
  words: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
    paddingVertical: Spacing.xs,
  },
  wordsStacked: { alignSelf: "stretch" },
  fill: { flex: 1 },
  shrink: { flexShrink: 1 },
});
