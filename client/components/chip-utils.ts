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

export interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

function parseColor(color: string): Rgba {
  "worklet";
  if (color === "transparent") return { r: 0, g: 0, b: 0, a: 0 };
  return {
    r: parseInt(color.slice(1, 3), 16),
    g: parseInt(color.slice(3, 5), 16),
    b: parseInt(color.slice(5, 7), 16),
    a: color.length === 9 ? parseInt(color.slice(7, 9), 16) / 255 : 1,
  };
}

/**
 * Blend two `#RRGGBB` / `#RRGGBBAA` / "transparent" colours with each one
 * weighted by its alpha (premultiplied), as a cross-fade of two layers would.
 * Reanimated's interpolateColor mixes each channel on its own, so a fade from
 * a faint tint to an opaque fill (unselected `text@0.04` → `linkTintSolid`)
 * shows half the faint tint's colour at half alpha mid-way: a dark flash.
 * This never leaves the range between the two ends.
 */
export function mixPremultiplied(
  progress: number,
  from: string,
  to: string,
): Rgba {
  "worklet";
  const f = parseColor(from);
  const t = parseColor(to);
  if (progress <= 0) return f;
  if (progress >= 1) return t;
  const a = f.a + (t.a - f.a) * progress;
  if (a === 0) return { r: t.r, g: t.g, b: t.b, a: 0 };
  const mix = (x: number, y: number) =>
    (x * f.a * (1 - progress) + y * t.a * progress) / a;
  return { r: mix(f.r, t.r), g: mix(f.g, t.g), b: mix(f.b, t.b), a };
}

/**
 * `mixPremultiplied` as a style colour string. Alpha is rounded, as
 * Reanimated's own `rgbaColor` does: a fade ends on alphas like 6.6e-13, and
 * its colour parser throws on exponent form, which crashes the app.
 */
export function mixPremultipliedColor(
  progress: number,
  from: string,
  to: string,
): string {
  "worklet";
  const c = mixPremultiplied(progress, from, to);
  const alpha = Math.round(c.a * 1000) / 1000;
  return `rgba(${Math.round(c.r)}, ${Math.round(c.g)}, ${Math.round(c.b)}, ${alpha})`;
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
    // Unselected is see-through; Chip fades it with mixPremultiplied, so the
    // alpha-0 end's RGB never shows.
    backgroundColor: selected
      ? theme.linkTintSolid
      : withOpacity(theme.link, 0),
    borderWidth: 1,
    borderColor: theme.link,
    textColor: selected ? theme.link : theme.text,
  };
}
