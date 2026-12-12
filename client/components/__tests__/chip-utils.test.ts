import { describe, it, expect } from "vitest";

import { Colors, withOpacity } from "@/constants/theme";
import {
  compositeOver,
  contrastRatio,
} from "../../../test/utils/wcag-contrast";
import { getChipVariantColors, type ChipVariant } from "../chip-utils";

/** Lay a `#RRGGBB` or `#RRGGBBAA` fill over an opaque `#RRGGBB` base. */
function flatten(fill: string, base: string): string {
  if (fill.length === 7) return fill;
  const alpha = parseInt(fill.slice(7, 9), 16) / 255;
  return compositeOver(fill.slice(0, 7), alpha, base);
}

const VARIANTS: ChipVariant[] = ["outline", "filled", "tab", "filter"];

// Every surface a Chip is placed on: the page, a card, a secondary card, and
// the `text @ 0.04` panels Coach blocks draw (RecipeQuestions, RecipeAdjust)
// over the page or over a card.
function surfaces(t: (typeof Colors)["light"]): Record<string, string> {
  return {
    backgroundRoot: t.backgroundRoot,
    surface: t.surface,
    backgroundSecondary: t.backgroundSecondary,
    "text@0.04 panel over root": flatten(
      withOpacity(t.text, 0.04),
      t.backgroundRoot,
    ),
    "text@0.04 panel over surface": flatten(
      withOpacity(t.text, 0.04),
      t.surface,
    ),
  };
}

describe("getChipVariantColors", () => {
  describe.each(["light", "dark"] as const)("%s theme", (mode) => {
    const t = Colors[mode];
    for (const variant of VARIANTS) {
      for (const selected of [false, true]) {
        for (const [name, base] of Object.entries(surfaces(t))) {
          it(`${variant} ${selected ? "selected" : "unselected"} label is 4.5:1 on ${name}`, () => {
            const c = getChipVariantColors(variant, selected, t);
            const ratio = contrastRatio(
              c.textColor,
              flatten(c.backgroundColor, base),
            );
            expect(ratio).toBeGreaterThanOrEqual(4.5);
          });
        }
      }
    }
  });

  it("keeps a selection cue other than the fill on every selectable variant", () => {
    const t = Colors.light;
    for (const variant of VARIANTS) {
      const on = getChipVariantColors(variant, true, t);
      const off = getChipVariantColors(variant, false, t);
      const cue =
        on.textColor !== off.textColor || on.borderColor !== off.borderColor;
      expect(cue, variant).toBe(true);
    }
  });
});
