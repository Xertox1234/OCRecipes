import { describe, it, expect } from "vitest";

import { Colors } from "@/constants/theme";
import {
  contrastRatio,
  compositeOver,
} from "../../../test/utils/wcag-contrast";
import {
  getAllergenBadgeVisuals,
  getSeveritySolidBadgeColors,
  ALLERGEN_BADGE_FILL_OPACITY,
} from "../allergen-badge-utils";
import {
  getScanFlagBadgeVisuals,
  SCAN_FLAG_BADGE_FILL_OPACITY,
} from "../scan-flag-badge-utils";
import {
  getBadgeConfig,
  VERIFICATION_BADGE_FILL_OPACITY,
} from "../verification-badge-utils";
import {
  CONCERN_LOW_VISUALS,
  BENEFIT_VISUALS,
  BENEFIT_NONE_VISUALS,
  BADGE_SEVERITY_FILL_OPACITY,
  HIGH_SEVERITY_VISUALS,
  MEDIUM_SEVERITY_VISUALS,
} from "../badge-severity-visuals";
import {
  NOTICE_FILL_OPACITY,
  NOTICE_TEXT_COLOR_KEY,
  type NoticeSeverity,
} from "../nutrition/NoticeStack-utils";
import {
  ATTRIBUTE_CHIP_FILL_OPACITY,
  CONTAINS_COLOR_KEY,
  RECIPE_ATTRIBUTE_VISUALS,
} from "../recipe-attribute-visuals";
import { allergySeverities } from "@shared/constants/allergens";
import { verificationLevels } from "@shared/types/verification";
import type { ScanFlagSeverity } from "@shared/types/scan-flags";

/**
 * WCAG AA requires >= 4.5:1 contrast for normal (non-large) text. All three
 * badge components render their `color` at full strength as BOTH the
 * icon/text color AND (via `withOpacity(color, opacity)`) the pill fill —
 * so the "background" the text actually sits against is the fill color
 * alpha-composited over whichever page surface is behind the badge.
 */
const AA_NORMAL_TEXT_THRESHOLD = 4.5;

const scanFlagSeverities: readonly ScanFlagSeverity[] = [
  "danger",
  "warn",
  "info",
];

const themeNames = ["light", "dark"] as const;
const surfaceNames = ["backgroundRoot", "surface"] as const;

interface Case {
  label: string;
  colorKey: Exclude<keyof (typeof Colors)["light"], "linkLooksLikeText">;
  opacity: number;
}

function allergenCases(): Case[] {
  return allergySeverities.map((severity) => {
    const { colorKey } = getAllergenBadgeVisuals(severity);
    return {
      label: `AllergenBadge severity=${severity}`,
      colorKey,
      opacity: ALLERGEN_BADGE_FILL_OPACITY,
    };
  });
}

function scanFlagCases(): Case[] {
  return scanFlagSeverities.map((severity) => {
    const { colorKey } = getScanFlagBadgeVisuals(severity);
    return {
      label: `ScanFlagBadge severity=${severity}`,
      colorKey,
      opacity: SCAN_FLAG_BADGE_FILL_OPACITY,
    };
  });
}

function verificationCases(): Case[] {
  return verificationLevels.map((level) => {
    const { colorKey } = getBadgeConfig(level);
    return {
      label: `VerificationBadge level=${level}`,
      colorKey,
      opacity: VERIFICATION_BADGE_FILL_OPACITY,
    };
  });
}

/**
 * NutritionPanel's band tag renders as a pill at the shared severity fill
 * opacity, exactly like ScanFlagBadge — so its text sits against the same
 * composited background and takes the same 4.5:1 bar.
 */
function panelTagCases(): Case[] {
  return [
    { label: "NutritionPanel concern LOW tag", visuals: CONCERN_LOW_VISUALS },
    { label: "NutritionPanel benefit tag", visuals: BENEFIT_VISUALS },
    { label: "NutritionPanel benefit NONE tag", visuals: BENEFIT_NONE_VISUALS },
  ].map(({ label, visuals }) => ({
    label,
    colorKey: visuals.colorKey,
    opacity: BADGE_SEVERITY_FILL_OPACITY,
  }));
}

/**
 * `NoticeStack` is not a pill, but it is the same construction: body copy at
 * full token strength on a `withOpacity(color, …)` fill of the same token's
 * family, so its text takes the identical 4.5:1 bar. It was excluded when this
 * suite was written and was shipping light-mode notice text at 2.30:1
 * (`theme.warning`) and 2.67:1 (`theme.info`).
 *
 * Derived from the component's OWN maps rather than restating the tokens here.
 * A hard-coded `{colorKey: "badgeWarningText"}` case would only prove the
 * token is AA — it would stay green if `NoticeStack` rendered its text at
 * `theme.warning` again. Deriving is what makes this suite observe the
 * component, and matches how `allergenCases()` / `scanFlagCases()` derive from
 * their own visuals functions.
 */
function noticeCases(): Case[] {
  const severities = Object.keys(NOTICE_TEXT_COLOR_KEY) as NoticeSeverity[];
  return severities.map((severity) => ({
    label: `NoticeStack ${severity} notice text`,
    colorKey: NOTICE_TEXT_COLOR_KEY[severity],
    opacity: NOTICE_FILL_OPACITY[severity],
  }));
}

/**
 * The recipe attribute chips (diet, quick, and the "Contains:" allergen chips)
 * are the same pill construction. Derived from the chips' own maps, like the
 * cases above, so a token change in `recipe-attribute-visuals` is observed.
 */
function attributeCases(): Case[] {
  return [
    ...Object.entries(RECIPE_ATTRIBUTE_VISUALS).map(([id, { colorKey }]) => ({
      label: `AttributeChip ${id}`,
      colorKey,
      opacity: ATTRIBUTE_CHIP_FILL_OPACITY,
    })),
    {
      label: "AttributeChip contains (allergen)",
      colorKey: CONTAINS_COLOR_KEY,
      opacity: ATTRIBUTE_CHIP_FILL_OPACITY,
    },
  ];
}

describe("badge family WCAG AA contrast", () => {
  const allCases = [
    ...allergenCases(),
    ...scanFlagCases(),
    ...verificationCases(),
    ...panelTagCases(),
    ...noticeCases(),
    ...attributeCases(),
  ];

  for (const themeName of themeNames) {
    const theme = Colors[themeName];

    for (const surfaceName of surfaceNames) {
      const surfaceHex = theme[surfaceName];

      for (const { label, colorKey, opacity } of allCases) {
        it(`${label} passes ${AA_NORMAL_TEXT_THRESHOLD}:1 on ${themeName}/${surfaceName}`, () => {
          const textHex = theme[colorKey];
          const effectiveBackground = compositeOver(
            textHex,
            opacity,
            surfaceHex,
          );
          const ratio = contrastRatio(textHex, effectiveBackground);

          expect(ratio).toBeGreaterThanOrEqual(AA_NORMAL_TEXT_THRESHOLD);
        });
      }
    }
  }
});

/**
 * WCAG 1.4.11 — the indicator dot is a GRAPHICAL OBJECT, not text, so its bar
 * is 3:1 rather than 4.5:1, and it renders at FULL token strength (opacity 1)
 * directly on the surface rather than as a low-opacity fill. Naming only the
 * text criterion is what invites picking a lighter green that passes the wrong
 * test.
 */
const AA_GRAPHICAL_OBJECT_THRESHOLD = 3.0;

describe("NutritionPanel band indicator (WCAG 1.4.11 graphical object)", () => {
  const indicatorVisuals = [
    { label: "concern HIGH", visuals: HIGH_SEVERITY_VISUALS },
    { label: "concern MEDIUM", visuals: MEDIUM_SEVERITY_VISUALS },
    { label: "concern LOW", visuals: CONCERN_LOW_VISUALS },
    { label: "benefit GOOD/EXCELLENT", visuals: BENEFIT_VISUALS },
    { label: "benefit NONE", visuals: BENEFIT_NONE_VISUALS },
  ];

  for (const theme of themeNames) {
    for (const surface of surfaceNames) {
      for (const { label, visuals } of indicatorVisuals) {
        it(`${label} dot >= 3:1 on ${theme}/${surface}`, () => {
          const fg = Colors[theme][visuals.colorKey];
          const bg = Colors[theme][surface];
          expect(contrastRatio(fg, bg)).toBeGreaterThanOrEqual(
            AA_GRAPHICAL_OBJECT_THRESHOLD,
          );
        });
      }
    }
  }
});

/**
 * The solid severity badges (onboarding Allergies, AllergenPicker): a filled
 * pill with its label on top. Owner 2026-12-15: Mild and Severe use the solid
 * green and red under white text; Moderate keeps the amber fill under dark
 * text. Each label must pass 4.5:1 in both themes.
 */
describe("solid severity badges", () => {
  for (const scheme of ["light", "dark"] as const) {
    for (const severity of allergySeverities) {
      it(`${severity} label passes AA on its fill in ${scheme} mode`, () => {
        const { fill, text } = getSeveritySolidBadgeColors(
          severity,
          Colors[scheme],
        );
        expect(contrastRatio(text, fill)).toBeGreaterThanOrEqual(4.5);
      });
    }
  }

  // The severity question's option tiles: a light tint of each colour
  // (withOpacity 0.08) on the page, with the label in `text` and the
  // description in `textSecondary`.
  for (const scheme of ["light", "dark"] as const) {
    const t = Colors[scheme];
    for (const tint of [t.success, t.warning, t.error]) {
      it(`option tile text passes AA on a ${tint} tint in ${scheme} mode`, () => {
        const bg = compositeOver(tint, 0.08, t.backgroundRoot);
        expect(contrastRatio(t.text, bg)).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(t.textSecondary, bg)).toBeGreaterThanOrEqual(4.5);
      });
    }
  }

  it("keeps three distinct fills, green / amber / red", () => {
    const fills = allergySeverities.map(
      (s) => getSeveritySolidBadgeColors(s, Colors.dark).fill,
    );
    expect(new Set(fills).size).toBe(3);
    expect(getSeveritySolidBadgeColors("moderate", Colors.dark).fill).toBe(
      Colors.dark.warning,
    );
  });
});
