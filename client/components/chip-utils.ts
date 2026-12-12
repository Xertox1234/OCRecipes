/**
 * Pure colour values for Chip, at either end of its selected fade. Extracted
 * for testability: no React or RN dependencies.
 */
import { Colors, withOpacity } from "@/constants/theme";

type Theme = (typeof Colors)[keyof typeof Colors];
export type ChipVariant = "outline" | "filled" | "tab" | "filter";

export interface ChipColors {
  backgroundColor: string;
  borderWidth: number;
  borderColor: string;
  textColor: string;
}

/**
 * `onSecondary` is for a chip that sits on a backgroundSecondary card. A link
 * tint there drops link-coloured text under AA, so a selected outline or
 * filter chip lifts to the opaque page fill instead.
 */
export function chipColors(
  theme: Theme,
  variant: ChipVariant,
  selected: boolean,
  onSecondary: boolean,
): ChipColors {
  if (variant === "tab") {
    return {
      backgroundColor: selected
        ? theme.accentSolid
        : withOpacity(theme.text, 0.06),
      borderWidth: 0,
      borderColor: "transparent",
      textColor: selected ? theme.buttonText : theme.text,
    };
  }

  if (variant === "filter") {
    return {
      backgroundColor: selected
        ? onSecondary
          ? theme.backgroundDefault
          : withOpacity(theme.link, 0.15)
        : withOpacity(theme.text, 0.04),
      borderWidth: 1,
      borderColor: selected ? theme.link : withOpacity(theme.text, 0.1),
      textColor: selected ? theme.link : theme.textSecondary,
    };
  }

  if (variant === "filled") {
    return {
      backgroundColor: selected
        ? withOpacity(theme.link, 0.19) // ~19% opacity when selected
        : withOpacity(theme.link, 0.08), // ~8% opacity
      borderWidth: 0,
      borderColor: "transparent",
      textColor: theme.link,
    };
  }

  // Outline variant
  if (onSecondary) {
    return {
      // Alpha-0 page fill rather than "transparent" so the fade keeps its hue.
      backgroundColor: selected
        ? theme.backgroundDefault
        : withOpacity(theme.backgroundDefault, 0),
      borderWidth: 1,
      borderColor: theme.link,
      textColor: selected ? theme.link : theme.text,
    };
  }
  return {
    // Alpha-0 link rather than "transparent" so the fade keeps its hue.
    backgroundColor: withOpacity(theme.link, selected ? 0.06 : 0),
    borderWidth: 1,
    borderColor: theme.link,
    textColor: selected ? theme.link : theme.text,
  };
}
