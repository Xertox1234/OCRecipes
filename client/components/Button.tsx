import React, { ReactNode, Ref, useState } from "react";
import {
  StyleSheet,
  Pressable,
  View,
  type GestureResponderEvent,
  ViewStyle,
  type ViewInstance,
  StyleProp,
} from "react-native";
import Animated from "react-native-reanimated";

import { LineDrawing } from "@/components/kit/LineDrawing";
import { useKitHaptics } from "@/components/kit/useKitHaptics";
import { ThemedText } from "@/components/ThemedText";
import {
  buttonBoxStyle,
  buttonVariantColors,
  compactButtonBoxStyle,
  DISABLED_OPACITY,
  disabledLook,
  type ButtonVariant,
} from "@/components/button-utils";
import { usePressFeel } from "@/hooks/usePressFeel";
import { useTheme } from "@/hooks/useTheme";
import { BorderRadius, Spacing, FontFamily } from "@/constants/theme";

interface ButtonProps {
  onPress?: () => void;
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  disabled?: boolean;
  /** Runs a line beside the words, and takes no presses. */
  loading?: boolean;
  /** Said instead of the button's own words while loading ("Saving..."). */
  loadingText?: string;
  variant?: ButtonVariant;
  /**
   * The one haptic a press gives; "confirm" for committing something. The
   * handler adds none of its own, except for how it turned out. "none" is for
   * a handler that must play its own.
   */
  haptic?: "tap" | "confirm" | "none";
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

const FOCUS_RING = 2.5;
/** Clear space between the button's edge and its ring. */
const FOCUS_GAP = 2;
const LOADING_LINE_WIDTH = 28;

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

export function Button({
  onPress,
  children,
  style,
  disabled = false,
  loading = false,
  loadingText,
  variant = "primary",
  haptic = "tap",
  accessibilityLabel,
  accessibilityHint,
  expanded,
  size = "default",
  onSecondary = false,
  ref,
}: ButtonProps) {
  const compact = size === "compact";
  const { theme } = useTheme();
  const isDisabled = disabled || loading;
  const playHaptic = useKitHaptics();
  // Phones send focus only for a real keyboard, never for a touch.
  const [focused, setFocused] = useState(false);

  const look = disabledLook({ disabled, loading });
  const opacity = look === "dim" ? DISABLED_OPACITY : 1;
  const {
    animatedStyle,
    onPressIn: sink,
    onPressOut: rise,
  } = usePressFeel({ enabled: !isDisabled, opacity });

  const handlePress = () => {
    if (haptic !== "none") playHaptic(haptic);
    onPress?.();
  };
  const handlePressIn = (e: GestureResponderEvent) => {
    setFocused(false);
    sink(e);
  };

  const variantStyles = buttonVariantColors(variant, theme, onSecondary);

  // Derive accessibility label from children if not provided
  const derivedLabel =
    accessibilityLabel || (typeof children === "string" ? children : undefined);

  return (
    <AnimatedPressable
      ref={ref}
      onPress={isDisabled ? undefined : handlePress}
      onPressIn={isDisabled ? undefined : handlePressIn}
      onPressOut={rise}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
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
          opacity,
        },
        style,
        animatedStyle,
      ]}
    >
      {loading ? (
        <View style={styles.loadingRow}>
          <LineDrawing
            shape="flat"
            running
            width={LOADING_LINE_WIDTH}
            color={variantStyles.textColor}
          />
          <ThemedText
            type={compact ? "small" : "body"}
            style={[
              styles.buttonText,
              styles.loadingText,
              { color: variantStyles.textColor },
            ]}
          >
            {loadingText ?? children}
          </ThemedText>
        </View>
      ) : (
        <ThemedText
          type={compact ? "small" : "body"}
          style={[
            styles.buttonText,
            styles.wideText,
            { color: variantStyles.textColor },
          ]}
        >
          {children}
        </ThemedText>
      )}
      {focused && !isDisabled ? (
        <View
          testID="button-focus-ring"
          pointerEvents="none"
          style={[styles.focusRing, { borderColor: theme.control }]}
        />
      ) : null}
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
  // As wide as the button lets it be: Android can lay a box cut to its words
  // out a hair too narrow, and the last word is then gone.
  wideText: { alignSelf: "stretch" },
  loadingRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
  },
  loadingText: {
    fontFamily: FontFamily.medium,
    // Beside the line in a row: lets long or large text wrap instead of
    // running past the button's edges.
    flexShrink: 1,
  },
  focusRing: {
    position: "absolute",
    inset: -(FOCUS_GAP + FOCUS_RING),
    borderWidth: FOCUS_RING,
    borderRadius: BorderRadius.button + FOCUS_GAP + FOCUS_RING,
  },
});
