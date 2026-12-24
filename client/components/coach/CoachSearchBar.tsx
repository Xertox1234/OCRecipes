/**
 * Coach v2: the bar over the message box while the chat is at a search result
 * (Phase 5, step 4): up to an older one, down to a newer one, X to end.
 */
import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Feather } from "@expo/vector-icons";

import { ThemedText } from "@/components/ThemedText";
import {
  BorderRadius,
  FontFamily,
  MAX_FONT_SCALE_CONSTRAINED,
  Spacing,
} from "@/constants/theme";
import { useTheme } from "@/hooks/useTheme";

function BarButton({
  icon,
  label,
  disabled = false,
  onPress,
}: {
  icon: "chevron-up" | "chevron-down" | "x";
  label: string;
  disabled?: boolean;
  onPress: () => void;
}) {
  const { theme } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      style={[styles.button, disabled && styles.off]}
    >
      <Feather
        name={icon}
        size={20}
        color={theme.text}
        accessible={false}
        importantForAccessibility="no-hide-descendants"
      />
    </Pressable>
  );
}

export default function CoachSearchBar({
  typed,
  count,
  newer,
  older,
  busy,
  onStep,
  onEnd,
}: {
  typed: string;
  /** Which result this is; null when the list no longer has it. */
  count: string | null;
  newer: boolean;
  older: boolean;
  /** A step is loading. */
  busy: boolean;
  onStep: (way: "newer" | "older") => void;
  onEnd: () => void;
}) {
  const { theme } = useTheme();
  return (
    <View
      style={[
        styles.bar,
        { backgroundColor: theme.surface, borderColor: theme.border },
      ]}
      testID="coach-search-bar"
    >
      <View
        style={styles.words}
        accessible
        accessibilityLabel={count ? `${typed}, ${count}` : typed}
      >
        <ThemedText
          type="small"
          numberOfLines={1}
          maxScale={MAX_FONT_SCALE_CONSTRAINED}
          style={styles.typed}
        >
          {typed}
        </ThemedText>
        {count ? (
          <ThemedText
            type="small"
            numberOfLines={1}
            maxScale={MAX_FONT_SCALE_CONSTRAINED}
          >
            {` · ${count}`}
          </ThemedText>
        ) : null}
      </View>
      <BarButton
        icon="chevron-down"
        label="Newer result"
        disabled={busy || !newer}
        onPress={() => onStep("newer")}
      />
      <BarButton
        icon="chevron-up"
        label="Older result"
        disabled={busy || !older}
        onPress={() => onStep("older")}
      />
      <BarButton icon="x" label="End the search" onPress={onEnd} />
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 48,
    marginHorizontal: Spacing.lg,
    marginTop: Spacing.sm,
    paddingLeft: Spacing.md,
    borderWidth: 1,
    borderRadius: BorderRadius.md,
  },
  words: { flex: 1, flexDirection: "row", alignItems: "center" },
  typed: {
    flexShrink: 1,
    fontFamily: FontFamily.semiBold,
    fontWeight: "600",
  },
  button: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  off: { opacity: 0.4 },
});
