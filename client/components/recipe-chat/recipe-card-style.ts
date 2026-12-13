/**
 * Colours for the generated recipe card, which sits on the shared Coach
 * card surface. Pure values, no React or RN dependencies.
 */
import { Colors } from "@/constants/theme";
import { coachCardSurface } from "@/components/coach/blocks/coach-card-style";

type Theme = (typeof Colors)[keyof typeof Colors];

export function recipeCardColors(theme: Theme) {
  return {
    surface: coachCardSurface(theme),
    /** Link-coloured text and outlines on the card. */
    link: theme.linkOnSecondary,
    /** Fill for the diet tags and the allergen banner. */
    lift: theme.backgroundDefault,
  };
}
