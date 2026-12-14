import { Platform } from "react-native";

export const Colors = {
  light: {
    // Text
    text: "#1C1410",
    textSecondary: "#626262", // WCAG AA: 5.67:1 on #FAF6F0, 4.93:1 on backgroundSecondary (#6B6B6B was 4.31:1 there)
    buttonText: "#FFFFFF",
    // Navigation
    tabIconDefault: "#6B6B6B",
    tabIconSelected: "#B5451C",
    // Links - terracotta accent (WCAG AA: 5.1:1 on #FAF6F0, 5.5:1 on #FFFFFF)
    link: "#B5451C",
    linkPressed: "#8A3415",
    // Link-coloured TEXT on backgroundSecondary cards: `link` is 4.43:1 there
    // (AA needs 4.5); this is 3% darker, 4.63:1.
    linkOnSecondary: "#B0431B",
    // Success TEXT on backgroundSecondary cards (the Coach write card's
    // receipt): `success` is 4.43:1 there; this is 4.86:1.
    successOnSecondary: "#00732D",
    // Opaque fill behind `link` TEXT on a chip or badge that can sit on any
    // surface: link at LINK_TEXT_TINT_OPACITY laid over backgroundRoot, baked
    // in. A translucent tint picks up the surface below and fails on
    // backgroundSecondary or a tinted panel; this does not. link on it: 4.82:1.
    linkTintSolid: "#F7EFE8",
    // Text-field focus look (FocusField): a 1.5px ring in the link colour plus
    // a light warm fill = withOpacity(link, 0.06) over the field's rest fill
    // (lighter app-wide, owner 2026-12-14; was 2px and 0.12).
    // Text over it: 13.64:1 on backgroundSecondary, 15.59:1 on backgroundDefault.
    focusRing: "#B5451C",
    focusFill: "#B5451C0f",
    // Solid accent FILL for interactive surfaces (buttons, FAB, chips, badges)
    // that carry white content. Decoupled from `link`: in dark mode `link` must
    // stay light enough to read as TEXT on a dark surface, which makes it too
    // light to sit under white text as a fill. #B5451C = 5.48:1 vs white in BOTH
    // modes (AA pass). Use `link` for text/icons/tints, `accentSolid` for fills.
    accentSolid: "#B5451C",
    // Solid success/error FILLS under white content (buttons, confirm). Same
    // split as accentSolid: `success`/`error` are text colours, too light in
    // dark mode to carry white text (2.71:1 / 3.14:1). 5.49:1 and 4.98:1 vs
    // #FFFFFF in BOTH modes, and over 3:1 against the dark background.
    successSolid: "#007A30",
    errorSolid: "#D32F2F",
    // Backgrounds - warm parchment/cream tones
    backgroundRoot: "#FAF6F0",
    backgroundDefault: "#FAF6F0",
    backgroundSecondary: "#EEE6DA",
    backgroundTertiary: "#E2D7CA",
    // Elevated card surface — pure white pops off the parchment root
    // (2026-07 Nutrition & Scan redesign; dark mode reuses backgroundSecondary)
    surface: "#FFFFFF",
    // Border
    border: "#D9CFC3",
    // Status colors
    error: "#D32F2F",
    warning: "#F57C00",
    success: "#007A30", // WCAG AA: 5.1:1 on #FAF6F0 (#008A38 fails at 4.2:1 on cream)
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
    badgeErrorText: "#BD2828", // WCAG AA: 4.62:1 on backgroundRoot, 4.94:1 on surface @ 0.12 fill (worst case)
    badgeWarningText: "#9D5000", // WCAG AA: 4.60:1 on backgroundRoot, 4.93:1 on surface @ 0.12 fill
    badgeInfoText: "#0A66B0", // WCAG AA: 4.65:1 on backgroundRoot, 4.99:1 on surface @ 0.12 fill
    badgeSuccessText: "#00742E", // WCAG AA: 4.63:1 on backgroundRoot, 4.96:1 on surface @ 0.12 fill
    badgeNeutralText: "#626262", // same as `textSecondary` (was #656565, lighter than the text it stands in for) — 4.82:1 on backgroundRoot, 5.16:1 on surface @ 0.12 fill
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
    text: "#F5EFE6", // warm off-white (vs cold #FFFFFF)
    textSecondary: "#B8A898", // warm taupe
    buttonText: "#FFFFFF",
    // Navigation
    tabIconDefault: "#907A6E",
    tabIconSelected: "#E07050",
    // Links - warm coral (WCAG AA: 5.5:1 on #1E1814)
    link: "#E07050",
    linkPressed: "#C4521A",
    // Same as link: 4.78:1 on dark backgroundSecondary already passes.
    linkOnSecondary: "#E07050",
    // Same as success: 5.6:1 on dark backgroundSecondary already passes.
    successOnSecondary: "#4CAF7D",
    // Opaque link tint — see light mode. link on it: 5.24:1.
    linkTintSolid: "#261C16",
    // Focus look — see light mode. Text over the fill: 12.33:1 on
    // backgroundSecondary, 14.32:1 on backgroundDefault.
    focusRing: "#E07050",
    focusFill: "#E070500f",
    // Solid accent FILL (white content) — kept dark for AA with white text:
    // 5.48:1 vs #FFFFFF. Distinct from `link` (#E07050), which is the on-dark
    // TEXT color and only 3.18:1 as a fill under white. Same hex as light mode.
    accentSolid: "#B5451C",
    // Solid fills under white content — see light mode.
    successSolid: "#007A30",
    errorSolid: "#D32F2F",
    // Backgrounds - deep charcoal-brown (cast iron, slate)
    backgroundRoot: "#1E1814",
    backgroundDefault: "#1E1814",
    backgroundSecondary: "#2C2420",
    backgroundTertiary: "#3C302A",
    // Elevated card surface — same tier as backgroundSecondary in dark
    surface: "#2C2420",
    // Border
    border: "#4D3C34",
    // Status colors
    error: "#F16360", // WCAG AA: 5.8:1 on #1E1814
    warning: "#FFB74D",
    success: "#4CAF7D", // herb green, WCAG AA: 6.5:1 on #1E1814
    info: "#64B5F6",
    // Badge text/icon tokens — see the light-mode block above for the
    // pattern. `error` was verified only against backgroundRoot (5.8:1); the
    // lighter `surface` pairing drops to 4.24:1 (fails), so badgeErrorText is
    // lightened. warning/info/success/textSecondary already clear 4.5:1
    // against both backgroundRoot and surface at 0.10-0.12 fill opacity, so
    // their badge tokens are unchanged (same hex, distinct name for the
    // dedicated badge-fill role).
    badgeErrorText: "#F37774", // WCAG AA: 5.39:1 on backgroundRoot, 4.61:1 on surface @ 0.12 fill (worst case)
    badgeWarningText: "#FFB74D", // same as `warning` — already compliant (8.25:1 / 7.03:1)
    badgeInfoText: "#64B5F6", // same as `info` — already compliant (6.69:1 / 5.71:1)
    badgeSuccessText: "#4CAF7D", // same as `success` — already compliant (5.42:1 / 4.63:1)
    badgeNeutralText: "#B8A898", // same as `textSecondary` — already compliant (6.19:1 / 5.26:1)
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

/** Height of the bottom tab bar (must match MainTabNavigator screenOptions) */
export const TAB_BAR_HEIGHT = Platform.select({ ios: 88, android: 72 }) ?? 88;

/**
 * Laid-out height of the bottom tab bar. React Navigation pads the bar by the
 * bottom safe-area inset INSIDE the height it is given; on Android (edge-to-edge)
 * that inset is the system navigation bar, so the bar grows by it or its labels
 * sit under the navigation buttons. iOS's fixed height already allows for it.
 */
export function tabBarHeight(
  insetBottom: number,
  os: typeof Platform.OS = Platform.OS,
): number {
  return TAB_BAR_HEIGHT + (os === "android" ? insetBottom : 0);
}

/** Size of the floating action button */
export const FAB_SIZE = 56;

/** Extra bottom padding for screens with the FAB (FAB height + margin) */
export const FAB_CLEARANCE = FAB_SIZE + 16; // FAB size + gap

/** Max Dynamic Type scale for text in fixed-height containers (badges, chips, tab bar, toasts). */
export const MAX_FONT_SCALE_CONSTRAINED = 1.5;

/**
 * Widest a screen's content grows on a tablet or unfolded phone; it is centred, and the
 * screen background fills the sides. Above the widest phone (440pt), so phones never
 * change, and near a 72-character line of body text. Applied by every stack navigator's
 * `screenLayout` (client/navigation/ContentWidthLayout.tsx); size content from
 * `useContentWidth()`, never from the window width.
 */
export const MAX_CONTENT_WIDTH = 680;

/**
 * Pins an element to all four edges of its parent. Spread it into a style
 * (`{ ...AbsoluteFill, zIndex: 1 }`) or pass it as `style`. Replaces
 * `StyleSheet.absoluteFillObject`, removed in React Native 0.85;
 * `StyleSheet.absoluteFill` is typed as a registered style and can't be spread.
 */
export const AbsoluteFill = {
  position: "absolute",
  top: 0,
  right: 0,
  bottom: 0,
  left: 0,
} as const;

export const Spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  "2xl": 24,
  "3xl": 32,
  "4xl": 40,
  "5xl": 48,
  inputHeight: 48,
  buttonHeight: 52,
  shutterButtonSize: 72,
};

export const BorderRadius = {
  // Scale (keep existing for backward compatibility)
  xs: 8,
  sm: 12,
  md: 18,
  lg: 24,
  xl: 30,
  "2xl": 40,
  "3xl": 50,
  full: 9999,
  // Semantic names (from Figma design - use these for new components)
  input: 8,
  button: 8,
  card: 15,
  chip: 28,
  chipFilled: 19,
  tag: 28,
  thumbnail: 10,
  avatar: 9999,
};

// Poppins font family names (loaded in App.tsx)
export const FontFamily = {
  regular: "Poppins_400Regular",
  medium: "Poppins_500Medium",
  semiBold: "Poppins_600SemiBold",
  bold: "Poppins_700Bold",
};

export const Typography = {
  h1: {
    fontFamily: FontFamily.bold,
    fontSize: 32,
    lineHeight: 40,
    fontWeight: "700" as const,
  },
  h2: {
    fontFamily: FontFamily.bold,
    fontSize: 28,
    lineHeight: 36,
    fontWeight: "700" as const,
  },
  h3: {
    fontFamily: FontFamily.semiBold,
    fontSize: 24,
    lineHeight: 32,
    fontWeight: "600" as const,
  },
  h4: {
    fontFamily: FontFamily.semiBold,
    fontSize: 20,
    lineHeight: 28,
    fontWeight: "600" as const,
  },
  body: {
    fontFamily: FontFamily.regular,
    fontSize: 16,
    lineHeight: 24,
    fontWeight: "400" as const,
  },
  small: {
    fontFamily: FontFamily.regular,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: "400" as const,
  },
  caption: {
    fontFamily: FontFamily.regular,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "400" as const,
  },
  link: {
    fontFamily: FontFamily.regular,
    fontSize: 16,
    lineHeight: 24,
    fontWeight: "400" as const,
  },
};

export const Fonts = Platform.select({
  ios: {
    sans: "system-ui",
    serif: "ui-serif",
    rounded: "ui-rounded",
    mono: "ui-monospace",
  },
  default: {
    sans: "normal",
    serif: "serif",
    rounded: "normal",
    mono: "monospace",
  },
});

/**
 * Creates a hex color with alpha/opacity value.
 * @param hexColor - A hex color string (e.g., "#FF6B35")
 * @param opacity - Opacity value from 0 to 1
 * @returns Hex color with alpha suffix (e.g., "#FF6B3533")
 */
export function withOpacity(hexColor: string, opacity: number): string {
  const alpha = Math.round(opacity * 255)
    .toString(16)
    .padStart(2, "0");
  return `${hexColor}${alpha}`;
}

/**
 * Opacity of a `withOpacity(theme.link, …)` tint that carries `theme.link`
 * TEXT (a chip or button label). The tint darkens toward `link`, so the label
 * loses contrast as the opacity rises: 0.1 gives 4.42:1 on light
 * backgroundRoot and 4.15:1 on a dark `surface` card. 0.04 keeps 4.5:1 on
 * backgroundRoot and `surface` in both themes (tightest: dark surface,
 * 4.54:1). A tint behind only an icon may stay stronger (icons need 3:1). On
 * light backgroundSecondary even untinted `link` text fails: use
 * `linkOnSecondary` there. A chip or badge on backgroundSecondary, on a
 * `text @ 0.04` panel, or in a component placed on any surface takes the
 * opaque `linkTintSolid` instead: no translucent link tint passes on those.
 */
export const LINK_TEXT_TINT_OPACITY = 0.04;

/** Camera UI colors — always dark regardless of theme (overlaying camera feed) */
export const CameraColors = {
  /** Black background behind camera viewfinder */
  background: "#000000",
  /** White text/icons visible over dark camera feed */
  text: "#FFFFFF",
  /** White icons on camera controls */
  icon: "#FFFFFF",
  /** Dimmed icon for disabled controls */
  iconDisabled: "#666666",
  /** Dark icon for use on light/white surfaces (e.g. shutter button) */
  iconOnLight: "#000000",
  /** Light semi-transparent overlay (control backgrounds) */
  overlayLight: "rgba(0,0,0,0.4)",
  /** Medium semi-transparent overlay */
  overlayMedium: "rgba(0,0,0,0.5)",
  /** Heavy semi-transparent overlay (modals over camera) */
  overlayDark: "rgba(0,0,0,0.7)",
  /** Medium-dark overlay variant */
  overlayMediumDark: "rgba(0,0,0,0.6)",
  /** White shutter/capture button */
  shutterButton: "#FFFFFF",
  /** Text shadow for readability over camera feed */
  textShadow: "rgba(0,0,0,0.5)",
  /** Light text shadow variant */
  textShadowLight: "rgba(0,0,0,0.3)",
  /** Muted warm text for upcoming step tabs over the dark camera overlay */
  textMuted: "#B8A898",
  /** Scrim over the camera feed behind a scan example card (warm, near-opaque so the art reads) */
  exampleScrim: "rgba(30,24,20,0.94)",
  /** Dim over the camera feed while a barcode is locked (the feed holds; the green frame stays bright above it) */
  feedHold: "rgba(30,24,20,0.55)",
  /** Example art: kraft package front, the warm amber of a cereal box */
  exampleArtPackage: "#D9A441",
  /** Example art: shaded side of the package front */
  exampleArtPackageShade: "#8A5A2B",
  /** Example art: dark brown print on the package front */
  exampleArtPackageInk: "#3A2410",
  /** Example art: the cream bowl drawn on the package front */
  exampleArtBowl: "#FFF3DC",
  /** White border for camera UI elements */
  border: "#FFFFFF",
  /** Surface of the "?" help sheet over the camera (warm dark, a step above the scrim) */
  helpSheetSurface: "#2C2420",
  /** Hairline between the step help and the general tips in the "?" sheet */
  helpSheetDivider: "#3C302A",
  /** Drag handle of the "?" help sheet */
  helpSheetHandle: "#5A4A40",
};

export const Shadows = {
  small: {
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 1,
  },
  medium: {
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 2,
  },
  large: {
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 8,
    elevation: 4,
  },
};
