// Pure logic for TextInput's resting border and floating label,
// extracted so Vitest can cover it (see client/components/*-utils.ts pattern).
import { withOpacity } from "@/constants/theme";

/** Label floats when the field has focus or content. */
export function shouldFloatLabel(
  isFocused: boolean,
  value: string | undefined,
): boolean {
  return isFocused || (value?.length ?? 0) > 0;
}

/**
 * Rest-state border color of the boxed TextInput (focus draws FocusField's
 * ring over it). Light mode keeps the subtle theme border; dark mode rests on
 * a fully transparent link tint, so no edge shows at rest.
 */
export function getRestBorderColor(
  isDark: boolean,
  themeBorder: string,
  themeLink: string,
): string {
  return isDark ? withOpacity(themeLink, 0) : themeBorder;
}

/**
 * With a floating label the placeholder only appears once the label has
 * floated out of its way; without a label it passes through untouched.
 */
export function resolvePlaceholder(
  label: string | undefined,
  placeholder: string | undefined,
  floated: boolean,
): string | undefined {
  if (!label) return placeholder;
  return floated ? placeholder : undefined;
}

/** The visible label doubles as the input's accessible name unless overridden. */
export function resolveInputAccessibilityLabel(
  explicit: string | undefined,
  label: string | undefined,
): string | undefined {
  return explicit ?? label;
}

/**
 * Vertical geometry for a field carrying a floating label.
 *
 * A labelled field stacks two rows — the floated label and the value — so it
 * needs more height than the plain `Spacing.inputHeight` field and an explicit
 * `lineHeight` for the value text. Without the explicit line height the
 * arithmetic below depends on whatever the platform picks, which is what let
 * the label and the value overlap.
 *
 * All values are in container CONTENT coordinates (inside the border box).
 */
export interface LabelledInputGeometry {
  /** Minimum outer height of the bordered container, borders included. */
  containerMinHeight: number;
  /** Border width — inside the box, so it costs content height twice. */
  borderWidth: number;
  /** Space above the value text, reserved for the floated label. */
  inputPaddingTop: number;
  /** Space below the value text. */
  inputPaddingBottom: number;
  /** Explicit line height of the value text. */
  inputLineHeight: number;
  /** Line height of the label at rest (before it scales down). */
  labelLineHeight: number;
  /** Resting `top` of the absolutely-positioned label. */
  labelRestTop: number;
  /** `translateY` applied once the label floats. */
  labelFloatTranslateY: number;
  /** Scale applied once the label floats. */
  labelFloatScale: number;
}

export const LABELLED_INPUT_GEOMETRY: LabelledInputGeometry = {
  containerMinHeight: 56,
  borderWidth: 1,
  inputPaddingTop: 26,
  inputPaddingBottom: 10,
  inputLineHeight: 18,
  labelLineHeight: 18,
  labelRestTop: 26,
  labelFloatTranslateY: -19,
  labelFloatScale: 0.85,
};

/** Height inside the container's borders at its minimum size. */
export function getContainerContentHeight(g: LabelledInputGeometry): number {
  return g.containerMinHeight - g.borderWidth * 2;
}

/** Vertical bounds of the value text's first line. */
export function getInputFirstLineBounds(g: LabelledInputGeometry): {
  top: number;
  bottom: number;
} {
  return {
    top: g.inputPaddingTop,
    bottom: g.inputPaddingTop + g.inputLineHeight,
  };
}

/**
 * Visible bounds of the floated label.
 *
 * `transformOrigin: "left"` pins only the HORIZONTAL axis — the vertical origin
 * stays at the center, so a scaled label shrinks toward its own middle and its
 * visible top lands below the transformed box top. Ignoring that inset is what
 * makes a hand-computed travel distance land short.
 */
export function getFloatedLabelBounds(g: LabelledInputGeometry): {
  top: number;
  bottom: number;
} {
  const boxTop = g.labelRestTop + g.labelFloatTranslateY;
  const scaledHeight = g.labelLineHeight * g.labelFloatScale;
  const centerInset = (g.labelLineHeight - scaledHeight) / 2;
  return {
    top: boxTop + centerInset,
    bottom: boxTop + centerInset + scaledHeight,
  };
}

/**
 * How far a floating label follows the system text size: 2x is the 200% that
 * WCAG 1.4.4 asks for. Past that a name such as "Confirm password" no longer
 * fits its field; the value itself keeps growing.
 */
export const LABEL_MAX_FONT_SCALE = 2;

/**
 * The label's vertical numbers at a system text size.
 *
 * The label grows with the text but its row above the value (`inputPaddingTop`)
 * is a fixed 26pt, so from about 1.15x the floated label printed over the
 * value. `extraTop` is the room the field adds above the value; the label
 * rests that much lower and floats up to the same top edge as at 1x.
 */
export function scaledLabelGeometry(fontScale: number): {
  extraTop: number;
  labelRestTop: number;
  labelFloatTranslateY: number;
} {
  const g = LABELLED_INPUT_GEOMETRY;
  const growth = Math.min(Math.max(fontScale, 1), LABEL_MAX_FONT_SCALE) - 1;
  const extraTop = growth * g.labelLineHeight * g.labelFloatScale;
  // A taller label also shrinks further toward its own middle as it floats.
  const extraInset = (growth * g.labelLineHeight * (1 - g.labelFloatScale)) / 2;
  return {
    extraTop,
    labelRestTop: g.labelRestTop + extraTop,
    labelFloatTranslateY: g.labelFloatTranslateY - extraTop - extraInset,
  };
}
