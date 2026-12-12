/**
 * Chip colours per variant and selected state. Extracted from Chip so a test
 * can check every label's contrast — no React or RN dependencies.
 */
import { Colors, withOpacity } from "@/constants/theme";

export type ChipVariant = "outline" | "filled" | "tab" | "filter";

type Theme = (typeof Colors)["light"];

export interface ChipVariantColors {
  backgroundColor: string;
  borderWidth: number;
  borderColor: string;
  textColor: string;
}

export function getChipVariantColors(
  variant: ChipVariant,
  selected: boolean,
  theme: Theme,
): ChipVariantColors {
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

  // A chip can sit on any surface — page, card, secondary card, a Coach
  // block's tinted panel — so wherever it carries `link` text its fill is the
  // opaque `linkTintSolid`, never a translucent link tint (that picks up the
  // surface below and fails 4.5:1 on backgroundSecondary and tinted panels).
  if (variant === "filter") {
    return {
      backgroundColor: selected
        ? theme.linkTintSolid
        : withOpacity(theme.text, 0.04),
      borderWidth: 1,
      borderColor: selected ? theme.link : withOpacity(theme.text, 0.1),
      textColor: selected ? theme.link : theme.textSecondary,
    };
  }

  if (variant === "filled") {
    // No border, so selected needs more than a fill change: it takes the
    // tab variant's selected look.
    return {
      backgroundColor: selected ? theme.accentSolid : theme.linkTintSolid,
      borderWidth: 0,
      borderColor: "transparent",
      textColor: selected ? theme.buttonText : theme.link,
    };
  }

  // Outline variant
  return {
    // Alpha-0 link rather than "transparent" so the fade keeps its hue.
    backgroundColor: selected
      ? theme.linkTintSolid
      : withOpacity(theme.link, 0),
    borderWidth: 1,
    borderColor: theme.link,
    textColor: selected ? theme.link : theme.text,
  };
}
