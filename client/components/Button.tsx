import React, { ReactNode, Ref } from "react";
import {
  StyleSheet,
  Pressable,
  View,
  ViewStyle,
  type ViewInstance,
  StyleProp,
  ActivityIndicator,
} from "react-native";
import Animated from "react-native-reanimated";

import { ThemedText } from "@/components/ThemedText";
import {
  buttonBoxStyle,
  compactButtonBoxStyle,
  disabledLook,
} from "@/components/button-utils";
import { usePressScale } from "@/hooks/usePressScale";
import { useTheme } from "@/hooks/useTheme";
import { BorderRadius, Spacing, FontFamily } from "@/constants/theme";

type ButtonVariant = "primary" | "secondary" | "outline" | "ghost";

interface ButtonProps {
  onPress?: () => void;
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  disabled?: boolean;
  /** Show a loading spinner and disable interaction */
  loading?: boolean;
  /** Text to display next to spinner when loading (e.g. "Saving...") */
  loadingText?: string;
  variant?: ButtonVariant;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  /** For a button that opens and closes something (a picker, a section). */
  expanded?: boolean;
  /** "compact" is the 44pt, 14pt-label button every Coach card uses. */
  size?: "default" | "compact";
  /** On a backgroundSecondary card: link-coloured labels keep AA contrast. */
  onSecondary?: boolean;
  /** For giving a screen reader back to the button. */
  ref?: Ref<ViewInstance>;
}

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

export function Button({
  onPress,
  children,
  style,
  disabled = false,
  loading = false,
  loadingText,
  variant = "primary",
  accessibilityLabel,
  accessibilityHint,
  expanded,
  size = "default",
  onSecondary = false,
  ref,
}: ButtonProps) {
  const compact = size === "compact";
  const { theme } = useTheme();
  const linkText = onSecondary ? theme.linkOnSecondary : theme.link;
  const isDisabled = disabled || loading;
  const {
    animatedStyle,
    onPressIn: handlePressIn,
    onPressOut: handlePressOut,
  } = usePressScale(0.98, { enabled: !isDisabled });

  // Get variant-specific styles
  const getVariantStyles = (): {
    backgroundColor: string;
    textColor: string;
    borderColor?: string;
    borderWidth?: number;
  } => {
    switch (variant) {
      case "primary":
        return {
          backgroundColor: theme.accentSolid,
          textColor: theme.buttonText,
        };
      case "secondary":
        return {
          backgroundColor: theme.backgroundSecondary,
          textColor: theme.text,
        };
      case "outline":
        return {
          backgroundColor: "transparent",
          textColor: linkText,
          borderColor: theme.link,
          borderWidth: 1.5,
        };
      case "ghost":
        return {
          backgroundColor: "transparent",
          textColor: linkText,
        };
      default:
        return {
          backgroundColor: theme.accentSolid,
          textColor: theme.buttonText,
        };
    }
  };

  const look = disabledLook(variant, { disabled, loading });
  const variantStyles =
    look === "neutral"
      ? {
          backgroundColor: theme.backgroundTertiary,
          textColor: theme.textSecondary,
        }
      : getVariantStyles();

  // Derive accessibility label from children if not provided
  const derivedLabel =
    accessibilityLabel || (typeof children === "string" ? children : undefined);

  return (
    <AnimatedPressable
      ref={ref}
      onPress={isDisabled ? undefined : onPress}
      onPressIn={isDisabled ? undefined : handlePressIn}
      onPressOut={isDisabled ? undefined : handlePressOut}
      disabled={isDisabled}
      accessibilityLabel={derivedLabel}
      accessibilityHint={accessibilityHint}
      accessibilityRole="button"
      accessibilityState={{ disabled: isDisabled, busy: loading, expanded }}
      style={[
        styles.button,
        compact && styles.compact,
        {
          backgroundColor: variantStyles.backgroundColor,
          borderColor: variantStyles.borderColor,
          borderWidth: variantStyles.borderWidth,
          opacity: look === "dim" ? 0.5 : 1,
        },
        style,
        animatedStyle,
      ]}
    >
      {loading ? (
        <View style={styles.loadingRow}>
          <ActivityIndicator color={variantStyles.textColor} size="small" />
          {loadingText ? (
            <ThemedText
              type={compact ? "small" : "body"}
              style={[
                styles.buttonText,
                styles.loadingText,
                { color: variantStyles.textColor },
              ]}
            >
              {loadingText}
            </ThemedText>
          ) : null}
        </View>
      ) : (
        <ThemedText
          type={compact ? "small" : "body"}
          style={[styles.buttonText, { color: variantStyles.textColor }]}
        >
          {children}
        </ThemedText>
      )}
    </AnimatedPressable>
  );
}

const styles = StyleSheet.create({
  button: {
    // Grows with its label at large text sizes (see buttonBoxStyle).
    ...buttonBoxStyle,
    borderRadius: BorderRadius.button,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: Spacing.xl,
  },
  compact: { ...compactButtonBoxStyle, paddingHorizontal: Spacing.lg },
  buttonText: {
    fontFamily: FontFamily.semiBold,
    fontWeight: "600",
    // A label that wraps in a narrow button keeps each line centred.
    textAlign: "center",
  },
  loadingRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
  },
  loadingText: {
    fontFamily: FontFamily.medium,
    // Beside the spinner in a row: lets long or large text wrap instead of
    // running past the button's edges.
    flexShrink: 1,
  },
});
