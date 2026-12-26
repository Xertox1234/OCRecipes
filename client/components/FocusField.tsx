import React, { useEffect } from "react";
import {
  StyleSheet,
  View,
  useWindowDimensions,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import Animated, {
  interpolate,
  interpolateColor,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";

import { useTheme } from "@/hooks/useTheme";
import { useAccessibility } from "@/hooks/useAccessibility";
import { AbsoluteFill, FontFamily, Spacing } from "@/constants/theme";
import { focusTimingConfig } from "@/constants/animations";
import {
  LABEL_MAX_FONT_SCALE,
  LABELLED_INPUT_GEOMETRY,
  scaledLabelGeometry,
  shouldFloatLabel,
} from "./text-input-utils";
import {
  FIELD_OUTLINE_WIDTH,
  FOCUS_RING_WIDTH,
  fieldEdge,
  labelledMinHeight,
  resolveFieldColors,
  resolveFieldRadius,
} from "./field-focus-utils";
import type { FieldFocus } from "./useFieldFocus";

interface FocusFieldProps {
  /** From `useFieldFocus()` — the same object whose handlers the input uses. */
  focus: FieldFocus;
  /** The visible field's look (fill, edge, radius, size). Overlays follow its radius. */
  style?: StyleProp<ViewStyle>;
  /**
   * Floating label: rests in the value position and floats up on focus or
   * content. Hidden from screen readers — the input carries the accessible
   * name. A labelled field is at least 56px tall (a taller `minHeight` in
   * `style` wins).
   */
  label?: string;
  /** Whether the input has text — keeps the label floated after blur. */
  hasValue?: boolean;
  /** Error state: the ring shows in the error colour at full strength. */
  error?: boolean;
  /**
   * The label's x inside the field's edge, for a field whose text starts past
   * its own left padding (an inner input inset, a left icon). Defaults to the
   * field's numeric left padding.
   */
  labelLeft?: number;
  /**
   * Space the label leaves at the field's right edge, for a field with a
   * control there (a mic, a right icon). Defaults to the field's numeric right
   * padding.
   */
  labelRight?: number;
  /** Ring width; defaults to the shared FOCUS_RING_WIDTH. */
  ringWidth?: number;
  /**
   * "focus" leaves the edge at rest to the caller's own style: a chat
   * composer, a small inline number, a field over the camera.
   */
  outline?: "always" | "focus";
  /** Test id for the field container (the element that draws the field). */
  testID?: string;
  children: React.ReactNode;
}

/**
 * The look shared by every text field: an outline at rest
 * (`theme.controlOff`); on focus a light fill (`theme.focusFill`) fades in
 * under the input and a thicker ring (`theme.control`) over it, all following
 * the visible field's corner radius and covering its own border. Wrap the
 * element that draws the field — never put a ring on the inner input as well.
 */
export function FocusField({
  focus,
  style,
  label,
  hasValue,
  error,
  labelLeft,
  labelRight,
  ringWidth = FOCUS_RING_WIDTH,
  outline = "always",
  testID,
  children,
}: FocusFieldProps) {
  const { theme } = useTheme();
  const { reducedMotion } = useAccessibility();
  const { fontScale } = useWindowDimensions();

  const flat: ViewStyle = StyleSheet.flatten(style) ?? {};
  const radius = resolveFieldRadius(flat);
  const edge = fieldEdge(flat);
  const outlined = outline === "always";
  const overlay = {
    ...AbsoluteFill,
    top: edge.inset,
    left: edge.inset,
    right: edge.inset,
    bottom: edge.inset,
    borderRadius: radius,
  };
  const hasError = !!error;
  // Plain values captured OUTSIDE the worklets below — never call an imported
  // function or reach through an imported object inside a worklet body.
  const ringColor = resolveFieldColors({
    hasError,
    errorColor: theme.error,
    ringColor: theme.control,
  }).ring;
  const errorColor = theme.error;
  const labelRestColor = theme.textSecondary;
  const labelFocusColor = theme.focusRing;
  const { extraTop, labelRestTop, labelFloatTranslateY } =
    scaledLabelGeometry(fontScale);
  const labelFloatScale = LABELLED_INPUT_GEOMETRY.labelFloatScale;
  const progress = focus.progress;

  // shouldFloatLabel takes the text itself; FocusField only knows whether
  // there is any, so a non-empty stand-in carries that fact.
  const floated = shouldFloatLabel(focus.focused, hasValue ? "x" : undefined);
  const labelProgress = useSharedValue(floated ? 1 : 0);

  useEffect(() => {
    labelProgress.set(
      withTiming(floated ? 1 : 0, {
        ...focusTimingConfig,
        duration: reducedMotion ? 0 : focusTimingConfig.duration,
      }),
    );
  }, [floated, reducedMotion, labelProgress]);

  const fillStyle = useAnimatedStyle(() => ({ opacity: progress.get() }));

  const ringStyle = useAnimatedStyle(() => ({
    opacity: hasError ? 1 : progress.get(),
    borderColor: ringColor,
  }));

  const labelStyle = useAnimatedStyle(() => ({
    transform: [
      {
        translateY: interpolate(
          labelProgress.get(),
          [0, 1],
          [0, labelFloatTranslateY],
        ),
      },
      {
        scale: interpolate(labelProgress.get(), [0, 1], [1, labelFloatScale]),
      },
    ],
    color: hasError
      ? errorColor
      : interpolateColor(
          progress.get(),
          [0, 1],
          [labelRestColor, labelFocusColor],
        ),
  }));

  // The label lines up with the field's own left padding unless the caller
  // says where its text starts; a field that pads its inner input instead and
  // passes neither gets the boxed TextInput's text inset.
  const paddingLeft =
    flat.paddingLeft ?? flat.paddingHorizontal ?? flat.padding;
  const resolvedLabelLeft =
    labelLeft ?? (typeof paddingLeft === "number" ? paddingLeft : Spacing.lg);
  const paddingRight =
    flat.paddingRight ?? flat.paddingHorizontal ?? flat.padding;
  const resolvedLabelRight =
    labelRight ??
    (typeof paddingRight === "number" ? paddingRight : Spacing.lg);
  // At large text the label's row needs more height than the input reserves.
  const paddingTop = flat.paddingTop ?? flat.paddingVertical ?? flat.padding;
  const largeTextRoom =
    label && extraTop > 0
      ? {
          paddingTop:
            (typeof paddingTop === "number" ? paddingTop : 0) + extraTop,
          // A fixed height would take that room from the value instead.
          ...(typeof flat.height === "number" && {
            height: "auto" as const,
            minHeight: Math.max(labelledMinHeight(flat.minHeight), flat.height),
          }),
        }
      : null;

  return (
    <Animated.View
      testID={testID}
      style={[
        style,
        label ? { minHeight: labelledMinHeight(flat.minHeight) } : null,
        largeTextRoom,
        outlined ? edge.hidden : null,
      ]}
    >
      <Animated.View
        testID="focus-field-fill"
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={[overlay, { backgroundColor: theme.focusFill }, fillStyle]}
      />
      {label ? (
        // Before the children so the input stays on top and takes the tap.
        <Animated.Text
          testID="focus-field-label"
          accessible={false}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          numberOfLines={1}
          maxFontSizeMultiplier={LABEL_MAX_FONT_SCALE}
          style={[
            styles.label,
            {
              top: labelRestTop,
              left: resolvedLabelLeft,
              right: resolvedLabelRight,
            },
            labelStyle,
          ]}
        >
          {label}
        </Animated.Text>
      ) : null}
      {children}
      {outlined ? (
        <View
          testID="focus-field-outline"
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={[
            overlay,
            { borderWidth: FIELD_OUTLINE_WIDTH, borderColor: theme.controlOff },
          ]}
        />
      ) : null}
      <Animated.View
        testID="focus-field-ring"
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={[overlay, { borderWidth: ringWidth }, ringStyle]}
      />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  label: {
    position: "absolute",
    fontSize: 14,
    lineHeight: LABELLED_INPUT_GEOMETRY.labelLineHeight,
    fontFamily: FontFamily.regular,
    transformOrigin: "left",
  },
});
