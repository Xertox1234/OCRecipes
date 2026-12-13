import { describe, it, expect } from "vitest";
import {
  AbsoluteFill,
  LINK_TEXT_TINT_OPACITY,
  TAB_BAR_HEIGHT,
  tabBarHeight,
  withOpacity,
  Colors,
} from "../theme";
import {
  contrastRatio as contrast,
  compositeOver,
} from "../../../test/utils/wcag-contrast";

describe("withOpacity", () => {
  it("appends correct alpha for full opacity", () => {
    expect(withOpacity("#FF6B35", 1)).toBe("#FF6B35ff");
  });

  it("appends correct alpha for zero opacity", () => {
    expect(withOpacity("#FF6B35", 0)).toBe("#FF6B3500");
  });

  it("appends correct alpha for 50% opacity", () => {
    // 0.5 * 255 = 127.5, rounded to 128 = 0x80
    expect(withOpacity("#FF6B35", 0.5)).toBe("#FF6B3580");
  });

  it("appends correct alpha for ~12% opacity", () => {
    // 0.12 * 255 = 30.6, rounded to 31 = 0x1f
    expect(withOpacity("#FFFFFF", 0.12)).toBe("#FFFFFF1f");
  });

  it("pads single-digit hex values with zero", () => {
    // 0.02 * 255 = 5.1, rounded to 5 = 0x05
    expect(withOpacity("#000000", 0.02)).toBe("#00000005");
  });

  it("works with short hex colors", () => {
    expect(withOpacity("#FFF", 1)).toBe("#FFFff");
  });
});

describe("AbsoluteFill", () => {
  it("AbsoluteFill pins the element to all four edges", () => {
    expect(AbsoluteFill).toEqual({
      position: "absolute",
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
    });
  });
});

// Android is edge-to-edge, and React Navigation puts the bottom inset INSIDE
// the bar's fixed height as padding — the bar must grow by it or the labels
// sit under the 3-button navigation bar. iOS's 88 already includes it.
describe("tabBarHeight", () => {
  it("adds the bottom inset on Android", () => {
    expect(tabBarHeight(48, "android")).toBe(TAB_BAR_HEIGHT + 48);
  });

  it("keeps the fixed height on iOS", () => {
    expect(tabBarHeight(34, "ios")).toBe(TAB_BAR_HEIGHT);
  });
});

// Accessibility audit 2026-11-21 H1: dark-mode `success` (#4CAF7D) and
// `error` (#F16360) are TEXT colours (light enough to read on dark); as fills
// under white content they measure 2.71:1 and 3.14:1. Fills use *Solid.
describe("solid fill tokens under white content", () => {
  it.each(["light", "dark"] as const)(
    "%s successSolid and errorSolid reach 4.5:1 under buttonText",
    (mode) => {
      const t = Colors[mode];
      expect(contrast(t.successSolid, t.buttonText)).toBeGreaterThanOrEqual(
        4.5,
      );
      expect(contrast(t.errorSolid, t.buttonText)).toBeGreaterThanOrEqual(4.5);
    },
  );
});

// Accessibility audit 2026-11-21 M11: secondary text sits on
// backgroundSecondary cards (weekly-report settings, notebook, opening brief);
// #6B6B6B measured 4.31:1 there.
describe("secondary text on secondary surfaces", () => {
  it.each(["light", "dark"] as const)(
    "%s textSecondary reaches 4.5:1 on backgroundSecondary",
    (mode) => {
      const t = Colors[mode];
      expect(
        contrast(t.textSecondary, t.backgroundSecondary),
      ).toBeGreaterThanOrEqual(4.5);
    },
  );
});

// Coach chat audit 2026-12-11: `link` on light backgroundSecondary is 4.43:1,
// under AA for the 14pt "Read your week" link on the weekly report card.
describe("link text on secondary surfaces", () => {
  it.each(["light", "dark"] as const)(
    "%s linkOnSecondary reaches 4.5:1 on backgroundSecondary",
    (mode) => {
      const t = Colors[mode];
      expect(
        contrast(t.linkOnSecondary, t.backgroundSecondary),
      ).toBeGreaterThanOrEqual(4.5);
    },
  );
});

// Meal plan audit 2026-12-12: a link tint darkens toward `link`, so link text
// on it loses contrast. At 0.1 over light backgroundRoot it measured 4.42:1
// (Plan tab chips, then 8 more chips and buttons), and on a dark `surface`
// card 4.15:1 (Substitution ratio chip). The text tint opacity is named so
// every link-on-link-tint label uses one value that passes on both.
describe("link text on its own tint", () => {
  it.each(["light", "dark"] as const)(
    "%s link reaches 4.5:1 on LINK_TEXT_TINT_OPACITY over backgroundRoot and surface",
    (mode) => {
      const t = Colors[mode];
      for (const base of [t.backgroundRoot, t.surface]) {
        const bg = compositeOver(t.link, LINK_TEXT_TINT_OPACITY, base);
        expect(contrast(t.link, bg)).toBeGreaterThanOrEqual(4.5);
      }
    },
  );

  it("is needed: the old 0.1 tint fails on light backgroundRoot and dark surface", () => {
    const light = Colors.light;
    const dark = Colors.dark;
    expect(
      contrast(
        light.link,
        compositeOver(light.link, 0.1, light.backgroundRoot),
      ),
    ).toBeLessThan(4.5);
    expect(
      contrast(dark.link, compositeOver(dark.link, 0.1, dark.surface)),
    ).toBeLessThan(4.5);
  });

  it.each(["light", "dark"] as const)(
    "%s linkTintSolid is the link tint baked over backgroundRoot, and link reads 4.5:1 on it",
    (mode) => {
      const t = Colors[mode];
      expect(t.linkTintSolid.toLowerCase()).toBe(
        compositeOver(t.link, LINK_TEXT_TINT_OPACITY, t.backgroundRoot),
      );
      expect(contrast(t.link, t.linkTintSolid)).toBeGreaterThanOrEqual(4.5);
    },
  );
});

// Status-colour follow-ups: the CookSessionCapture "allergen check failed"
// banner draws badgeWarningText on withOpacity(warning, 0.08) over backgroundRoot.
describe("allergen-check-failed banner", () => {
  it.each(["light", "dark"] as const)(
    "%s badgeWarningText reaches 4.5:1 on its 0.08 warning tint over backgroundRoot",
    (mode) => {
      const t = Colors[mode];
      const bg = compositeOver(t.warning, 0.08, t.backgroundRoot);
      expect(contrast(t.badgeWarningText, bg)).toBeGreaterThanOrEqual(4.5);
    },
  );
});

describe("badgeNeutralText", () => {
  it.each(["light", "dark"] as const)(
    "%s equals textSecondary and clears 4.5:1 on its own 0.12 tint",
    (mode) => {
      const t = Colors[mode];
      expect(t.badgeNeutralText).toBe(t.textSecondary);
      for (const base of [t.backgroundRoot, t.surface]) {
        const bg = compositeOver(t.badgeNeutralText, 0.12, base);
        expect(contrast(t.badgeNeutralText, bg)).toBeGreaterThanOrEqual(4.5);
      }
    },
  );
});

// Coach cards, one look (2026-12-12): write cards moved onto the sand fill.
// `success` is 4.43:1 there in light mode, under AA for the small receipt
// line. `error` (4.02:1) never sits on the sand: InlineError's `onSecondary`
// puts it on the page fill instead.
describe("status text on secondary surfaces", () => {
  it.each(["light", "dark"] as const)(
    "%s successOnSecondary reaches 4.5:1 on backgroundSecondary",
    (mode) => {
      const t = Colors[mode];
      expect(
        contrast(t.successOnSecondary, t.backgroundSecondary),
      ).toBeGreaterThanOrEqual(4.5);
    },
  );

  it.each(["light", "dark"] as const)(
    "%s error text reaches 4.5:1 on the page fill InlineError uses on a card",
    (mode) => {
      const t = Colors[mode];
      expect(contrast(t.error, t.backgroundDefault)).toBeGreaterThanOrEqual(
        4.5,
      );
    },
  );
});
