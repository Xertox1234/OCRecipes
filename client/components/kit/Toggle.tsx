import React from "react";
import { StyleSheet, Switch, View } from "react-native";

import { ThemedText } from "@/components/ThemedText";
import { useTheme } from "@/hooks/useTheme";
import { Spacing } from "@/constants/theme";
import { useKitHaptics } from "./useKitHaptics";

interface ToggleProps {
  label: string;
  /** A second line under the label. */
  hint?: string;
  value: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
}

/** A labelled on/off row on the platform switch, 44pt tall. */
export function Toggle({
  label,
  hint,
  value,
  onChange,
  disabled,
}: ToggleProps) {
  const { theme } = useTheme();
  const haptic = useKitHaptics();
  return (
    <View style={styles.row}>
      <View
        style={styles.text}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <ThemedText type="body">{label}</ThemedText>
        {hint ? (
          <ThemedText type="caption" style={{ color: theme.textSecondary }}>
            {hint}
          </ThemedText>
        ) : null}
      </View>
      <Switch
        value={value}
        disabled={disabled}
        onValueChange={(next) => {
          haptic("tap");
          onChange(next);
        }}
        accessibilityLabel={label}
        accessibilityHint={hint}
        trackColor={{
          false: theme.backgroundTertiary,
          true: theme.accentSolid,
        }}
        thumbColor={theme.surface}
        ios_backgroundColor={theme.backgroundTertiary}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.md,
  },
  text: { flex: 1 },
});
