import React from "react";
import { StyleSheet } from "react-native";
import { Feather } from "@expo/vector-icons";
import { useTheme } from "@/hooks/useTheme";
import { PressableScale } from "@/components/PressableScale";

interface Props {
  onPress: () => void;
  /** True while a turn is on its way or the mic is already open. */
  disabled?: boolean;
}

/**
 * Starts hands-free turn-taking (Coach roadmap V2). The message box's one
 * orange button at rest (coach sheet slice 3, owner pick C); Send takes its
 * place once the person types.
 */
export default function CoachHandsFreeButton({ onPress, disabled }: Props) {
  const { theme } = useTheme();
  return (
    <PressableScale
      scaleTo={0.85}
      style={[
        styles.button,
        {
          backgroundColor: theme.accentSolid,
          opacity: disabled ? 0.5 : 1,
        },
      ]}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel="Start hands-free conversation"
      accessibilityHint="The Coach listens, answers aloud, then listens again"
      accessibilityState={{ disabled: !!disabled }}
    >
      <Feather
        name="headphones"
        size={18}
        color={theme.buttonText}
        accessible={false}
      />
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  button: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
});
