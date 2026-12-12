import React, { useEffect, useRef } from "react";
import { StyleSheet, Pressable, ViewStyle, StyleProp } from "react-native";
import Animated, {
  interpolateColor,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";

import { ThemedText } from "@/components/ThemedText";
import { useAccessibility } from "@/hooks/useAccessibility";
import { useHaptics } from "@/hooks/useHaptics";
import { usePressScale } from "@/hooks/usePressScale";
import { useTheme } from "@/hooks/useTheme";
import { chipColors, type ChipVariant } from "@/components/chip-utils";
import { chipSelectTimingConfig } from "@/constants/animations";
import {
  BorderRadius,
  Spacing,
  FontFamily,
  MAX_FONT_SCALE_CONSTRAINED,
} from "@/constants/theme";

interface ChipProps {
  /** Chip label text */
  label: string;
  /** Visual variant */
  variant?: ChipVariant;
  /**
   * Whether the chip is selected/active. Passing it (even `false`) makes the
   * chip selectable: a press ticks the `selection()` haptic before `onPress`,
   * so callers must not buzz themselves. Omit it for action chips.
   */
  selected?: boolean;
  /** Press handler */
  onPress?: () => void;
  /** Custom styles */
  style?: StyleProp<ViewStyle>;
  /** Accessibility label */
  accessibilityLabel?: string;
  /** Override the default accessibility role (defaults to "button") */
  accessibilityRole?: "button" | "tab" | "radio";
  /** Decorative content before the label (e.g. a colour swatch). */
  leading?: React.ReactNode;
  /**
   * Keeps the chip a labelled button but inert and reported disabled — use it
   * for a busy moment instead of dropping `onPress`, which turns the chip
   * into a static view that loses its role.
   */
  disabled?: boolean;
  /**
   * The chip sits on a backgroundSecondary card: a selected outline or filter
   * chip fills with the page colour so its label keeps AA contrast.
   */
  onSecondary?: boolean;
}

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);
const AnimatedThemedText = Animated.createAnimatedComponent(ThemedText);

export function Chip({
  label,
  variant = "outline",
  selected: selectedProp,
  onPress,
  style,
  accessibilityLabel,
  accessibilityRole,
  leading,
  disabled,
  onSecondary = false,
}: ChipProps) {
  const selected = selectedProp ?? false;
  const selectable = selectedProp !== undefined;
  const { theme } = useTheme();
  const haptics = useHaptics();
  const { reducedMotion } = useAccessibility();
  const {
    animatedStyle,
    onPressIn: handlePressIn,
    onPressOut: handlePressOut,
  } = usePressScale(0.95, { enabled: !!onPress && !disabled });

  // Variant-specific styles for either end of the selected fade
  const getVariantStyles = (selected: boolean) =>
    chipColors(theme, variant, selected, onSecondary);

  const variantStyles = getVariantStyles(selected);
  const off = getVariantStyles(false);
  const on = getVariantStyles(true);

  // Starts at the current state so a chip never fades in on mount.
  const selectProgress = useSharedValue(selected ? 1 : 0);
  const prevSelectedRef = useRef(selected);
  useEffect(() => {
    if (prevSelectedRef.current === selected) return;
    prevSelectedRef.current = selected;
    selectProgress.value = withTiming(selected ? 1 : 0, {
      ...chipSelectTimingConfig,
      duration: reducedMotion ? 0 : chipSelectTimingConfig.duration,
    });
  }, [selected, reducedMotion, selectProgress]);

  const animatedChipStyle = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(
      selectProgress.value,
      [0, 1],
      [off.backgroundColor, on.backgroundColor],
    ),
    borderColor: interpolateColor(
      selectProgress.value,
      [0, 1],
      [off.borderColor, on.borderColor],
    ),
  }));
  // Text fades with the background — the tab variant swaps to white text on
  // the accent fill, which would flash white-on-pale if it snapped.
  const animatedTextStyle = useAnimatedStyle(() => ({
    color: interpolateColor(
      selectProgress.value,
      [0, 1],
      [off.textColor, on.textColor],
    ),
  }));

  const handlePress = () => {
    if (selectable) haptics.selection();
    onPress?.();
  };

  const getChipSizeStyle = () => {
    if (variant === "filled") return styles.chipFilled;
    if (variant === "tab") return styles.chipTab;
    if (variant === "filter") return styles.chipFilter;
    return styles.chipOutline;
  };

  const getTextSizeStyle = () => {
    if (variant === "filled") return styles.textFilled;
    if (variant === "tab") return styles.textTab;
    if (variant === "filter") return styles.textFilter;
    return styles.textOutline;
  };

  const chipStyles = [
    styles.chip,
    getChipSizeStyle(),
    leading ? styles.chipWithLeading : null,
    {
      backgroundColor: variantStyles.backgroundColor,
      borderWidth: variantStyles.borderWidth,
      borderColor: variantStyles.borderColor,
    },
    style,
  ];

  const textStyles = [getTextSizeStyle(), { color: variantStyles.textColor }];

  if (onPress) {
    return (
      <AnimatedPressable
        onPress={handlePress}
        disabled={disabled}
        onPressIn={handlePressIn}
        onPressOut={handlePressOut}
        accessibilityRole={
          accessibilityRole ?? (variant === "tab" ? "tab" : "button")
        }
        accessibilityLabel={accessibilityLabel || label}
        // A radio reports checked (a screen reader reads "selected" for
        // tabs/buttons and "checked" for radios).
        accessibilityState={{
          ...(accessibilityRole === "radio"
            ? { selected, checked: selected }
            : { selected }),
          ...(disabled ? { disabled: true } : null),
        }}
        // A 44pt touch target around the unchanged visual pill: the filter and
        // outline pills are ~28pt, and hitSlop cannot reach past a tight parent.
        style={styles.target}
      >
        <Animated.View style={[chipStyles, animatedChipStyle, animatedStyle]}>
          {leading}
          <AnimatedThemedText
            maxScale={MAX_FONT_SCALE_CONSTRAINED}
            style={[textStyles, animatedTextStyle]}
          >
            {label}
          </AnimatedThemedText>
        </Animated.View>
      </AnimatedPressable>
    );
  }

  // A selectable chip shown without `onPress` (e.g. an old, inert finder
  // card) still tells a screen reader which option was picked. No toggle
  // role: a role here would promise a gesture that does nothing.
  const staticA11y = selectable
    ? {
        accessible: true,
        accessibilityLabel: accessibilityLabel || label,
        accessibilityState: { selected, disabled: true },
      }
    : {};

  return (
    <Animated.View style={chipStyles} {...staticA11y}>
      {leading}
      <ThemedText maxScale={MAX_FONT_SCALE_CONSTRAINED} style={textStyles}>
        {label}
      </ThemedText>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  target: {
    minHeight: 44,
    minWidth: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  chip: {
    alignItems: "center",
    justifyContent: "center",
  },
  chipWithLeading: {
    flexDirection: "row",
    gap: Spacing.xs,
  },
  chipOutline: {
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.xs,
    borderRadius: BorderRadius.chip,
  },
  chipFilled: {
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    borderRadius: BorderRadius.chipFilled,
  },
  chipTab: {
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.sm,
    borderRadius: BorderRadius.chip,
  },
  chipFilter: {
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.xs,
    borderRadius: BorderRadius.chip,
  },
  textOutline: {
    fontFamily: FontFamily.medium,
    fontSize: 12,
    lineHeight: 20,
  },
  textFilled: {
    fontFamily: FontFamily.semiBold,
    fontSize: 11,
    textTransform: "uppercase",
    letterSpacing: 1,
  },
  textTab: {
    fontFamily: FontFamily.semiBold,
    fontSize: 13,
  },
  textFilter: {
    fontFamily: FontFamily.medium,
    fontSize: 12,
  },
});
