// Pure logic for FocusField — the shared look of every text field (an outline
// at rest; a thicker ring and a light fill while typing). Extracted so Vitest can cover it
// (see the client/components/*-utils.ts pattern).
import type { TextStyle, ViewStyle } from "react-native";

import { LABELLED_INPUT_GEOMETRY } from "./text-input-utils";

/** Width of the focus ring drawn over the visible field's edge. */
// Line redesign (approved 2026-12-25); it was 1.5 from 2026-12-14.
export const FOCUS_RING_WIDTH = 2.5;

/** Width of the outline a field has at rest. */
export const FIELD_OUTLINE_WIDTH = 1.5;

/**
 * Where the overlays go so they cover the caller's own border, and the style
 * that hides that border. It keeps its width, so nothing inside moves. Takes
 * an already-flattened style. Absolute children start inside the border,
 * hence the negative inset.
 */
export function fieldEdge(style: ViewStyle): {
  inset: number;
  hidden: { borderColor: string } | null;
} {
  const width = style.borderWidth;
  return typeof width === "number" && width > 0
    ? { inset: -width, hidden: { borderColor: "transparent" } }
    : { inset: 0, hidden: null };
}

/**
 * Corner radius of the visible field, so the overlays follow its shape.
 * Takes an already-flattened style (`StyleSheet.flatten(style)`); a missing or
 * non-numeric radius (a percentage) draws square overlays.
 */
export function resolveFieldRadius(style: object): number {
  const radius = (style as { borderRadius?: unknown } | null)?.borderRadius;
  return typeof radius === "number" ? radius : 0;
}

/** Ring colour: an error keeps precedence over the focus colour. */
export function resolveFieldColors(opts: {
  hasError: boolean;
  errorColor: string;
  ringColor: string;
}): { ring: string } {
  return { ring: opts.hasError ? opts.errorColor : opts.ringColor };
}

const BOX_KEYS = new Set([
  "backgroundColor",
  "width",
  "height",
  "minHeight",
  "maxHeight",
  "alignSelf",
  "position",
  "top",
  "left",
  "right",
  "bottom",
]);
const BOX_PREFIXES = ["border", "margin", "flex"];

/**
 * Minimum height of a labelled field: the floated label needs the two-row
 * height (56px), but a caller's taller `minHeight` (a multi-line box) wins.
 */
export function labelledMinHeight(callerMinHeight: unknown): number {
  const min = LABELLED_INPUT_GEOMETRY.containerMinHeight;
  return typeof callerMinHeight === "number"
    ? Math.max(min, callerMinHeight)
    : min;
}

/**
 * Split one input style into the part that draws the visible box (fill, edge,
 * size, placement — goes on the FocusField container) and the part that styles
 * the text (font, colour, padding — stays on the input).
 */
export function splitFieldStyle(style: object): {
  box: ViewStyle;
  text: TextStyle;
} {
  const box: Record<string, unknown> = {};
  const text: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(style ?? {})) {
    const isBox =
      BOX_KEYS.has(key) || BOX_PREFIXES.some((p) => key.startsWith(p));
    (isBox ? box : text)[key] = value;
  }
  return { box: box as ViewStyle, text: text as TextStyle };
}

/**
 * Added to an input's text style once `splitFieldStyle` has moved its box keys
 * to the FocusField: the input grows into a box with a set height and shrinks
 * under a `maxHeight` cap (so a multiline composer still scrolls inside it).
 * The basis stays auto, so an auto-height box still sizes to the text.
 */
export const FIELD_INPUT_FILL: TextStyle = { flexGrow: 1, flexShrink: 1 };

/** The type size `LABELLED_INPUT_GEOMETRY`'s 18pt value line was drawn for. */
const LABELLED_BASE_FONT_SIZE = 14;

/**
 * The value text's vertical padding and line height under a floated label, for
 * a value drawn at `fontSize`. Larger type gets a line in the same proportion
 * (18pt cut the top off 16pt type); the space below gives that up, so the
 * field keeps its height.
 */
export function labelledInputText(fontSize: number): {
  paddingTop: number;
  paddingBottom: number;
  lineHeight: number;
} {
  const g = LABELLED_INPUT_GEOMETRY;
  const lineHeight = Math.max(
    g.inputLineHeight,
    Math.round((fontSize * g.inputLineHeight) / LABELLED_BASE_FONT_SIZE),
  );
  return {
    paddingTop: g.inputPaddingTop,
    paddingBottom: g.inputPaddingBottom - (lineHeight - g.inputLineHeight),
    lineHeight,
  };
}

/**
 * `labelledInputText` at the usual 14pt — spread into a labelled input's own
 * text style (a wrapper field whose inner input has `focusRing={false}`), so
 * the value sits under the label's row.
 */
export const LABELLED_INPUT_TEXT = labelledInputText(LABELLED_BASE_FONT_SIZE);

/**
 * The input's text style once a floating label sits in its field: the value
 * drops below the floated label's row (these beat the caller's own vertical
 * padding and line height), and the label lines up with the text's left edge —
 * the input carries the padding after `splitFieldStyle`, not the field.
 */
export function labelFieldText(text: TextStyle): {
  text: TextStyle;
  labelLeft: number;
} {
  const left = text.paddingLeft ?? text.paddingHorizontal ?? text.padding;
  return {
    text: {
      ...text,
      ...labelledInputText(text.fontSize ?? LABELLED_BASE_FONT_SIZE),
    },
    labelLeft: typeof left === "number" ? left : 0,
  };
}
