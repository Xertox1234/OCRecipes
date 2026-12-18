import React from "react";
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type ViewProps,
} from "react-native";
import { Feather } from "@expo/vector-icons";
import { useTheme } from "@/hooks/useTheme";
import { PressableScale } from "@/components/PressableScale";
import { Spacing, Typography, FontFamily } from "@/constants/theme";
import type { VoiceCallStatus } from "@/components/coach/coach-voice-utils";

interface Props {
  status: VoiceCallStatus;
  /** Minutes left in this call (the phone's estimate). */
  minutesLeft: number;
  onStop: () => void;
  /**
   * Hides the bar from TalkBack while the in-chat "+" menu is open over it
   * (no-op on iOS, where the menu's accessibilityViewIsModal covers it).
   */
  importantForAccessibility?: ViewProps["importantForAccessibility"];
}

/**
 * Shown above the message box while a voice call (Coach roadmap V3) is
 * connecting or live: "Live", the minutes left, and a Stop that is always
 * there. Laid out as the hands-free bar.
 */
export default function CoachVoiceCallBar({
  status,
  minutesLeft,
  onStop,
  importantForAccessibility,
}: Props) {
  const { theme } = useTheme();
  if (status !== "connecting" && status !== "live") return null;
  const live = status === "live";
  const detail = live ? `${minutesLeft} min left` : "Connecting…";
  return (
    <View
      importantForAccessibility={importantForAccessibility}
      style={[
        styles.bar,
        {
          backgroundColor: theme.backgroundSecondary,
          borderTopColor: theme.border,
        },
      ]}
    >
      <Feather name="phone" size={18} color={theme.link} accessible={false} />
      <View style={styles.text} accessible accessibilityRole="text">
        <Text style={[styles.title, { color: theme.text }]}>
          {live ? "Live" : "Voice call"}
        </Text>
        <Text style={[styles.status, { color: theme.textSecondary }]}>
          {detail}
        </Text>
      </View>
      <Pressable
        onPress={onStop}
        style={[styles.stop, { borderColor: theme.border }]}
        accessibilityRole="button"
        accessibilityLabel="End voice call"
      >
        <Text style={[styles.stopText, { color: theme.text }]}>Stop</Text>
      </Pressable>
    </View>
  );
}

/**
 * Starts a voice call. Outlined like the hands-free button beside it, so the
 * solid mic stays the primary action.
 */
export function CoachVoiceCallButton({
  onPress,
  disabled,
}: {
  onPress: () => void;
  /** True while a turn is on its way or the mic is already open. */
  disabled?: boolean;
}) {
  const { theme } = useTheme();
  return (
    <PressableScale
      scaleTo={0.85}
      style={[
        styles.button,
        {
          opacity: disabled ? 0.5 : 1,
        },
      ]}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel="Start voice call"
      accessibilityHint="Talk with the Coach out loud, live"
      accessibilityState={{ disabled: !!disabled }}
    >
      <Feather name="phone" size={20} color={theme.link} accessible={false} />
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  // Bare icon in a 44pt box: the solid mic (or send) beside it is the one
  // filled control in the message box.
  button: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  bar: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: Spacing.sm,
  },
  text: {
    flex: 1,
    flexDirection: "row",
    alignItems: "baseline",
    gap: Spacing.sm,
  },
  title: {
    ...Typography.small,
    fontFamily: FontFamily.semiBold,
  },
  status: {
    ...Typography.small,
  },
  stop: {
    minHeight: 44,
    minWidth: 64,
    paddingHorizontal: Spacing.md,
    borderRadius: 22,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  stopText: {
    ...Typography.small,
    fontFamily: FontFamily.semiBold,
  },
});
