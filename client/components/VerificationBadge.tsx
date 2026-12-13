import React from "react";
import { StyleSheet, View } from "react-native";
import { Feather } from "@expo/vector-icons";

import { ThemedText } from "@/components/ThemedText";
import { useTheme } from "@/hooks/useTheme";
import {
  Spacing,
  BorderRadius,
  withOpacity,
  MAX_FONT_SCALE_CONSTRAINED,
  FontFamily,
} from "@/constants/theme";
import {
  getBadgeConfig,
  VERIFICATION_BADGE_FILL_OPACITY,
} from "./verification-badge-utils";
import type { VerificationLevel } from "@shared/types/verification";

interface VerificationBadgeProps {
  level: VerificationLevel;
}

export const VerificationBadge = React.memo(function VerificationBadge({
  level,
}: VerificationBadgeProps) {
  const { theme } = useTheme();
  const config = getBadgeConfig(level);
  const color = theme[config.colorKey];

  return (
    <View
      style={[
        styles.badge,
        {
          backgroundColor: withOpacity(color, VERIFICATION_BADGE_FILL_OPACITY),
        },
      ]}
      accessible={true}
      accessibilityLabel={config.a11yLabel}
      accessibilityRole="text"
    >
      <Feather name={config.icon} size={14} color={color} accessible={false} />
      <ThemedText
        maxScale={MAX_FONT_SCALE_CONSTRAINED}
        style={[styles.label, { color }]}
      >
        {config.label}
      </ThemedText>
    </View>
  );
});

const styles = StyleSheet.create({
  badge: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.xs,
    paddingHorizontal: Spacing.sm,
    paddingVertical: Spacing.xs,
    borderRadius: BorderRadius.full,
  },
  label: {
    fontSize: 12,
    fontFamily: FontFamily.semiBold,
  },
});
