/**
 * The colours that are the same for everyone, whatever accent they pick.
 * `accents.ts` lays one of the seven accent sets over these. Read colours
 * through `useTheme()`, not from here.
 */
export const BaseColors = {
  light: {
    // Text
    text: "#101113",
    textSecondary: "#626469", // 5.92:1 on the page, 5.39:1 on backgroundSecondary, 4.89:1 on backgroundTertiary
    buttonText: "#FFFFFF",
    // Navigation
    tabIconDefault: "#626469", // same as `textSecondary`
    // Success TEXT on backgroundSecondary cards (the Coach write card's
    // receipt): 5.47:1 there.
    successOnSecondary: "#00732D",
    // Solid success/error FILLS under white content (buttons, confirm).
    // `success`/`error` are text colours, too light in dark mode to carry white
    // text (2.71:1 / 3.14:1). 5.49:1 and 4.98:1 vs #FFFFFF in BOTH modes, and
    // over 3:1 against the dark background.
    successSolid: "#007A30",
    errorSolid: "#D32F2F",
    // Backgrounds: white, then two cool greys
    backgroundRoot: "#FFFFFF",
    backgroundDefault: "#FFFFFF",
    backgroundSecondary: "#F4F4F5",
    backgroundTertiary: "#E9E9EC",
    // Card surface. White on a white page, so a card needs its `border` line.
    surface: "#FFFFFF",
    // Border
    border: "#DCDDE0",
    // A switch that is off, and the outline of a text field: `border` is too
    // faint to be the only sign of a control. 3.59:1 on the page, 3.27:1 on
    // backgroundSecondary. Not for backgroundTertiary (2.96:1).
    controlOff: "#85878D",
    // Status colors
    error: "#D32F2F",
    warning: "#F57C00",
    success: "#007A30", // 5.49:1 on the page, 4.99:1 on backgroundSecondary
    info: "#2196F3",
    // Badge text/icon tokens — darker, same-hue variants of the status colors
    // above, tuned for the low-opacity "pill" fill pattern used by
    // AllergenBadge/ScanFlagBadge/VerificationBadge (color drives BOTH the
    // withOpacity() fill and the full-strength text/icon). The plain error/
    // warning/info/success values above fail WCAG AA at that
    // fill opacity (as low as 2.3:1) because the effective background stays
    // close to the page color; these pass >=4.5:1 against backgroundRoot AND
    // surface at both 0.10 and 0.12 fill opacity. The per-token ratios below
    // are quoted at the conservative 0.12 worst case — a lower fill opacity
    // (AllergenBadge/ScanFlagBadge use 0.10) is lighter and renders even
    // higher-contrast. See
    // docs/solutions/conventions/wcag-color-contrast-2026-05-13.md.
    badgeErrorText: "#BD2828", // 4.94:1 on the page and surface @ 0.12 fill (worst case)
    badgeWarningText: "#9D5000", // 4.93:1 @ 0.12 fill
    badgeInfoText: "#0A66B0", // 4.99:1 @ 0.12 fill
    badgeSuccessText: "#00742E", // 4.96:1 @ 0.12 fill
    badgeNeutralText: "#626469", // same as `textSecondary`: 5.02:1 @ 0.12 fill
    // Nutrition accents
    calorieAccent: "#C94E1A",
    proteinAccent: "#007A30",
    carbsAccent: "#C94E1A",
    fatAccent: "#8C6800",
    // Feature-hub brand accents — intentional per-card differentiation on
    // the Recipe Entry Hub. These are decorative backgrounds for icons whose
    // meaning is conveyed by adjacent text labels, so they're exempt from
    // WCAG 1.4.11 (non-text contrast). Do NOT use these as the sole carrier
    // of meaning.
    // White icons sit on these fills, so each is >= 3:1 against #FFFFFF (WCAG 1.4.11).
    accentPurple: "#C4521A", // terracotta (property name kept for compat)
    accentAmber: "#B45309", // 5.0:1
    accentGreen: "#15803D", // 5.0:1
    accentBlue: "#2563EB", // 5.2:1
    accentPink: "#E07050", // warm salmon (property name kept for compat), 3.2:1

    // Cover-studio style swatches — a dot of each style's palette beside its
    // label on the New Cookbook Cover step. Decorative: the label carries the
    // meaning (exempt from WCAG 1.4.11), and the dot always has a border so
    // the light and dark swatches still read on either background. The same
    // in both modes: they show what the generated cover will look like.
    coverStyleRustic: "#A8431F",
    coverStyleBotanical: "#DCCFB8",
    coverStyleGolden: "#E0892F",
    coverStyleMidnight: "#24202B",
  },
  dark: {
    // Text
    text: "#F4F4F5",
    textSecondary: "#A0A2A9", // 7.76:1 on the page, 6.95:1 on a card
    buttonText: "#FFFFFF",
    // Navigation
    tabIconDefault: "#A0A2A9", // same as `textSecondary`
    // Same as success: 6.53:1 on dark backgroundSecondary already passes.
    successOnSecondary: "#4CAF7D",
    // Solid fills under white content — see light mode.
    successSolid: "#007A30",
    errorSolid: "#D32F2F",
    // Backgrounds: near-black, then two greys
    backgroundRoot: "#0A0A0B",
    backgroundDefault: "#0A0A0B",
    backgroundSecondary: "#18181A",
    backgroundTertiary: "#242427",
    // Elevated card surface — same tier as backgroundSecondary in dark
    surface: "#18181A",
    // Border
    border: "#303034",
    // See light mode. 4.75:1 on the page, 4.25:1 on a card.
    controlOff: "#7A7C83",
    // Status colors
    error: "#F16360", // 6.31:1 on the page, 5.65:1 on a card
    warning: "#FFB74D",
    success: "#4CAF7D", // 7.29:1 on the page, 6.53:1 on a card
    info: "#64B5F6",
    // Badge text/icon tokens — see the light-mode block above for the
    // pattern. badgeErrorText is a little lighter than `error`; the others are
    // the same hex as their status colour under the badge role's own name.
    // Ratios: on the page / on a card, at 0.12 fill (worst case).
    badgeErrorText: "#F37774", // 6.32:1 / 5.49:1
    badgeWarningText: "#FFB74D", // same as `warning`: 9.39:1 / 8.02:1
    badgeInfoText: "#64B5F6", // same as `info`: 7.54:1 / 6.50:1
    badgeSuccessText: "#4CAF7D", // same as `success`: 6.31:1 / 5.47:1
    badgeNeutralText: "#A0A2A9", // same as `textSecondary`: 6.67:1 / 5.71:1
    // Nutrition accents
    calorieAccent: "#FF8A65",
    proteinAccent: "#4CAF7D",
    carbsAccent: "#FF8A65",
    fatAccent: "#FFD54F",
    // Feature-hub brand accents — same hex as light mode. These appear on
    // icon-container backgrounds (not text or meaning-bearing surfaces), so
    // dark-mode contrast to the background does not impair usability.
    // Same white-icon-on-fill rule as light mode: every value >= 3:1 vs #FFFFFF.
    accentPurple: "#E07050", // warm coral (property name kept for compat), 3.2:1
    accentAmber: "#B45309", // 5.0:1
    accentGreen: "#15803D", // 5.0:1
    accentBlue: "#2563EB", // 5.2:1
    accentPink: "#D9683F", // warm peach (property name kept for compat), 3.5:1

    // Cover-studio style swatches — a dot of each style's palette beside its
    // label on the New Cookbook Cover step. Decorative: the label carries the
    // meaning (exempt from WCAG 1.4.11), and the dot always has a border so
    // the light and dark swatches still read on either background. The same
    // in both modes: they show what the generated cover will look like.
    coverStyleRustic: "#A8431F",
    coverStyleBotanical: "#DCCFB8",
    coverStyleGolden: "#E0892F",
    coverStyleMidnight: "#24202B",
  },
};
