/**
 * Pure style values for Button. Extracted for testability — no React or RN
 * dependencies.
 */
import type { AppTheme } from "@/constants/accents";
import { Spacing, Typography } from "@/constants/theme";

export type ButtonVariant = "primary" | "secondary" | "outline" | "ghost";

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

/** Opacity of a button that is disabled or busy. */
export const DISABLED_OPACITY = 0.4;

/**
 * How a button shows that it cannot be pressed: the same colours, at
 * DISABLED_OPACITY. Not a grey fill, which looks like a secondary button.
 */
export function disabledLook(state: {
  disabled: boolean;
  loading: boolean;
}): "dim" | "none" {
  return state.disabled || state.loading ? "dim" : "none";
}

/**
 * A button's colours. The main button is the text colour, not the accent: the
 * accent marks what is chosen or live, and a light one can't carry white words.
 */
export function buttonVariantColors(
  variant: ButtonVariant,
  theme: AppTheme,
  onSecondary: boolean,
): {
  backgroundColor: string;
  textColor: string;
  borderColor?: string;
  borderWidth?: number;
} {
  const linkText = onSecondary ? theme.linkOnSecondary : theme.link;
  switch (variant) {
    case "primary":
      return { backgroundColor: theme.text, textColor: theme.backgroundRoot };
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
      return { backgroundColor: "transparent", textColor: linkText };
  }
}
