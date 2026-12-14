/**
 * Pure style values for Button. Extracted for testability — no React or RN
 * dependencies.
 */
import { Spacing, Typography } from "@/constants/theme";

/**
 * The button's box. 52pt is a minimum, not a fixed height: the label has no
 * font-scale cap, so at the iOS accessibility text sizes it is taller than
 * 52pt and a fixed height cut it off top and bottom.
 *
 * The vertical padding is what is left of the 52pt once two lines of body
 * text are in it. It keeps a grown label off the edges, and at the default
 * text size a one-line label and a label that wraps to two lines both still
 * make a 52pt button, so no layout moves.
 */
export const buttonBoxStyle = {
  minHeight: Spacing.buttonHeight,
  paddingVertical: (Spacing.buttonHeight - 2 * Typography.body.lineHeight) / 2,
} as const;

/**
 * The smaller box Coach cards use, so every button in a card is one height.
 * 44pt is the minimum touch target; like the full box it can grow.
 */
export const compactButtonBoxStyle = {
  minHeight: 44,
  paddingVertical: Spacing.sm,
} as const;

/**
 * How a button shows that it cannot be pressed. A disabled filled (primary)
 * button turns `neutral`: a grey fill with secondary text. At half opacity
 * the brand fill read as broken rather than unavailable (pale salmon in light
 * mode, muddy brown in dark). Every other disabled button, and any busy
 * button, keeps its colours and `dim`s to half opacity.
 */
export function disabledLook(
  variant: string,
  state: { disabled: boolean; loading: boolean },
): "neutral" | "dim" | "none" {
  if (state.loading) return "dim";
  if (!state.disabled) return "none";
  return variant === "primary" ? "neutral" : "dim";
}
