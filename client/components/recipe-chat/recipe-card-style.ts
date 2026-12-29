/**
 * Colours for the generated recipe card, which sits on the shared Coach
 * card surface. Pure values, no React or RN dependencies.
 */
import { type Colors, withOpacity } from "@/constants/theme";
import { coachCardSurface } from "@/components/coach/blocks/coach-card-style";

type Theme = (typeof Colors)[keyof typeof Colors];

export function recipeCardColors(theme: Theme) {
  return {
    surface: coachCardSurface(theme),
    /** Link-coloured text and outlines on the card. */
    link: theme.link,
    /** The allergen banner. */
    warning: {
      fill: withOpacity(theme.error, 0.12),
      text: theme.badgeErrorText,
    },
  };
}
