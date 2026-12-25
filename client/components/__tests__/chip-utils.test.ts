import { describe, it, expect } from "vitest";

import { ACCENT_IDS, themeFor, type AppTheme } from "@/constants/accents";
import { Colors, withOpacity } from "@/constants/theme";
import {
  compositeOver,
  contrastRatio,
} from "../../../test/utils/wcag-contrast";
import {
  getChipVariantColors,
  mixPremultiplied,
  mixPremultipliedColor,
  type ChipVariant,
  type Rgba,
} from "../chip-utils";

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
function surfaces(t: AppTheme): Record<string, string> {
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
  describe.each(
    ACCENT_IDS.flatMap((accent) => [
      ["light", accent] as const,
      ["dark", accent] as const,
    ]),
  )("%s theme, %s", (mode, accent) => {
    const t = themeFor(mode, accent);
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

  it.each(ACCENT_IDS)("%s: every selected chip is filled", (accent) => {
    for (const mode of ["light", "dark"] as const) {
      const t = themeFor(mode, accent);
      for (const variant of VARIANTS) {
        const c = getChipVariantColors(variant, true, t);
        expect(c.backgroundColor, variant).toBe(t.accentSolid);
        expect(c.textColor, variant).toBe(t.onAccent);
      }
    }
  });

  // A chip whose words are plain text colour looks like a label, so it gets
  // an outline; elsewhere the coloured words say it can be tapped.
  it.each(ACCENT_IDS)("%s: an unselected filled chip looks tappable", (id) => {
    for (const mode of ["light", "dark"] as const) {
      const t = themeFor(mode, id);
      const c = getChipVariantColors("filled", false, t);
      if (t.linkLooksLikeText) {
        expect(c.borderWidth).toBe(1);
        expect(contrastRatio(c.borderColor, t.surface)).toBeGreaterThanOrEqual(
          3,
        );
      } else {
        expect(c.borderWidth).toBe(0);
      }
    }
  });

  // Reanimated can't read "6.6e-13" in a colour and takes the app down with
  // it: a chip fading out in dark mode crashed the owner's phone (2026-12-23).
  it("never writes an alpha in exponent form", () => {
    const { linkTintSolid, link } = Colors.dark;
    const from = withOpacity(link, 0);
    const seen = new Set<string>();
    for (let e = 0; e <= 20; e++) {
      for (const p of [10 ** -e, 1 - 10 ** -e, 6.593614543248805 * 10 ** -e]) {
        seen.add(mixPremultipliedColor(p, from, linkTintSolid));
        seen.add(mixPremultipliedColor(p, linkTintSolid, from));
      }
    }
    for (const color of seen) {
      expect(color).toMatch(/^rgba\(\d+, \d+, \d+, \d(\.\d{1,3})?\)$/);
    }
  });

  describe("selected fade", () => {
    const toHex = (n: number) =>
      Math.round(Math.min(255, Math.max(0, n)))
        .toString(16)
        .padStart(2, "0");
    /** Lay an rgba over an opaque base and return its relative luminance. */
    const lum = (c: Rgba, base: string) => {
      const flat = compositeOver(
        `#${toHex(c.r)}${toHex(c.g)}${toHex(c.b)}`,
        c.a,
        base,
      );
      // contrast against black = (L + 0.05) / 0.05, so this ranks luminance.
      return contrastRatio(flat, "#000000");
    };
    const parse = (hex: string): Rgba => ({
      r: parseInt(hex.slice(1, 3), 16),
      g: parseInt(hex.slice(3, 5), 16),
      b: parseInt(hex.slice(5, 7), 16),
      a: hex.length === 9 ? parseInt(hex.slice(7, 9), 16) / 255 : 1,
    });
    // What Reanimated's interpolateColor does: each channel on its own.
    const naive = (p: number, from: string, to: string): Rgba => {
      const a = parse(from);
      const b = parse(to);
      return {
        r: a.r + (b.r - a.r) * p,
        g: a.g + (b.g - a.g) * p,
        b: a.b + (b.b - a.b) * p,
        a: a.a + (b.a - a.a) * p,
      };
    };
    const steps = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9];
    /** Does any mid-fade frame leave the range between the two end frames? */
    const flashes = (
      mix: (p: number, f: string, t: string) => Rgba,
      from: string,
      to: string,
      base: string,
    ) => {
      const ends = [lum(mix(0, from, to), base), lum(mix(1, from, to), base)];
      const lo = Math.min(...ends) - 0.01;
      const hi = Math.max(...ends) + 0.01;
      return steps.some((p) => {
        const l = lum(mix(p, from, to), base);
        return l < lo || l > hi;
      });
    };

    it("fades from see-through to a pale tint without the flash a per-channel blend gives", () => {
      const { link, linkTintSolid, backgroundRoot } = Colors.light;
      expect(
        flashes(naive, withOpacity(link, 0), linkTintSolid, backgroundRoot),
      ).toBe(true);
      expect(
        flashes(
          mixPremultiplied,
          withOpacity(link, 0),
          linkTintSolid,
          backgroundRoot,
        ),
      ).toBe(false);
    });

    describe.each(["light", "dark"] as const)("%s theme", (mode) => {
      const t = Colors[mode];
      for (const variant of VARIANTS) {
        for (const [name, base] of Object.entries(surfaces(t))) {
          it(`${variant} fill and border stay between their ends on ${name}`, () => {
            const off = getChipVariantColors(variant, false, t);
            const on = getChipVariantColors(variant, true, t);
            expect(
              flashes(
                mixPremultiplied,
                off.backgroundColor,
                on.backgroundColor,
                base,
              ),
            ).toBe(false);
            expect(
              flashes(mixPremultiplied, off.borderColor, on.borderColor, base),
            ).toBe(false);
          });
        }
      }
    });

    it("returns the exact end colours at 0 and 1", () => {
      expect(mixPremultiplied(0, "#B5451C00", "#F7EFE8")).toEqual({
        r: 0xb5,
        g: 0x45,
        b: 0x1c,
        a: 0,
      });
      expect(mixPremultiplied(1, "#B5451C00", "#F7EFE8")).toEqual({
        r: 0xf7,
        g: 0xef,
        b: 0xe8,
        a: 1,
      });
      expect(mixPremultiplied(0.5, "transparent", "transparent").a).toBe(0);
    });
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
