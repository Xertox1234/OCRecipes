import { describe, it, expect } from "vitest";
import {
  ACCENT_IDS,
  ACCENT_NAMES,
  DEFAULT_ACCENT,
  isAccentId,
  themeFor,
} from "../accents";
import { Colors, LINK_TEXT_TINT_OPACITY } from "../theme";
import {
  contrastRatio as contrast,
  compositeOver,
} from "../../../test/utils/wcag-contrast";

const SCHEMES = ["light", "dark"] as const;
const ALL = SCHEMES.flatMap((scheme) =>
  ACCENT_IDS.map((accent) => ({ scheme, accent })),
);

describe("the fourteen themes", () => {
  it("covers seven sets in light and dark", () => {
    expect(ALL).toHaveLength(14);
  });

  it.each(ALL)("$scheme $accent: words are readable", ({ scheme, accent }) => {
    const t = themeFor(scheme, accent);
    expect(contrast(t.onAccent, t.accentSolid)).toBeGreaterThanOrEqual(4.5);
    for (const bg of [
      t.backgroundRoot,
      t.surface,
      t.backgroundSecondary,
      t.backgroundTertiary,
      t.accentWash,
      t.linkTintSolid,
    ]) {
      expect(contrast(t.link, bg)).toBeGreaterThanOrEqual(4.5);
    }
    for (const bg of [
      t.backgroundRoot,
      t.surface,
      t.backgroundSecondary,
      t.backgroundTertiary,
    ]) {
      expect(contrast(t.text, bg)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(t.textSecondary, bg)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(t.linkPressed, bg)).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrast(t.text, t.accentWash)).toBeGreaterThanOrEqual(4.5);
  });

  it.each(ALL)("$scheme $accent: marks can be seen", ({ scheme, accent }) => {
    const t = themeFor(scheme, accent);
    for (const bg of [
      t.backgroundRoot,
      t.surface,
      t.backgroundSecondary,
      t.backgroundTertiary,
    ]) {
      expect(contrast(t.control, bg)).toBeGreaterThanOrEqual(3);
    }
    for (const bg of [t.backgroundRoot, t.surface, t.backgroundSecondary]) {
      expect(contrast(t.controlOff, bg)).toBeGreaterThanOrEqual(3);
    }
    expect(contrast(t.onControl, t.control)).toBeGreaterThanOrEqual(3);
  });

  it.each(ALL)(
    "$scheme $accent: tokens that follow another one do",
    ({ scheme, accent }) => {
      const t = themeFor(scheme, accent);
      expect(t.linkOnSecondary).toBe(t.link);
      expect(t.tabIconSelected).toBe(t.link);
      expect(t.focusRing).toBe(t.control);
      expect(t.focusFill).toBe(`${t.link}0f`);
      expect(t.onControl).toBe(t.backgroundRoot);
      expect(t.linkPressed).not.toBe(t.link);
      expect(t.linkTintSolid.toLowerCase()).toBe(
        compositeOver(t.link, LINK_TEXT_TINT_OPACITY, t.backgroundRoot),
      );
    },
  );

  it.each(ALL)(
    "$scheme $accent: safety and food colours never follow the set",
    ({ scheme, accent }) => {
      const t = themeFor(scheme, accent);
      const orange = themeFor(scheme, "orange");
      for (const token of [
        "error",
        "errorSolid",
        "warning",
        "success",
        "successSolid",
        "badgeErrorText",
        "badgeWarningText",
        "calorieAccent",
        "proteinAccent",
        "carbsAccent",
        "fatAccent",
      ] as const) {
        expect(t[token]).toBe(orange[token]);
      }
    },
  );
});

describe("themeFor", () => {
  it("returns the same object every call, so memoised rows don't redraw", () => {
    expect(themeFor("light", "herb")).toBe(themeFor("light", "herb"));
  });

  it("gives Colors as the orange pair", () => {
    expect(DEFAULT_ACCENT).toBe("orange");
    expect(themeFor("light", "orange")).toBe(Colors.light);
    expect(themeFor("dark", "orange")).toBe(Colors.dark);
  });

  it("marks the sets whose links are plain text colour", () => {
    const plain = ALL.filter(
      ({ scheme, accent }) => themeFor(scheme, accent).linkLooksLikeText,
    ).map(({ scheme, accent }) => `${scheme} ${accent}`);
    // Dark lemon's words are the text colour too; only its controls are yellow.
    expect(plain).toEqual([
      "light lemon",
      "light black",
      "dark lemon",
      "dark black",
    ]);
  });
});

describe("accent ids and names", () => {
  it("knows its own ids and nothing else", () => {
    for (const id of ACCENT_IDS) expect(isAccentId(id)).toBe(true);
    for (const other of ["pink", "", "toString", null, undefined, 3]) {
      expect(isAccentId(other)).toBe(false);
    }
  });

  it("names every set, orange first", () => {
    expect(ACCENT_IDS.map((id) => ACCENT_NAMES[id])).toEqual([
      "Original orange",
      "Lemon and black",
      "Pistachio and forest",
      "Blueberry",
      "Aubergine and lilac",
      "Herb green",
      "All black",
    ]);
  });
});
