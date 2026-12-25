import { Platform } from "react-native";

import { DEFAULT_ACCENT, LINK_TEXT_TINT_OPACITY, themeFor } from "./accents";

/**
 * The app's colours in the default accent (orange). Components read
 * `useTheme().theme`, which follows the accent the user picked; a direct
 * import of `Colors` does not. Plain values live in `base-colors.ts`, the
 * accent sets in `accents.ts`.
 */
export const Colors = {
  light: themeFor("light", DEFAULT_ACCENT),
  dark: themeFor("dark", DEFAULT_ACCENT),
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
 * change, and near an 80-character line of body text. Applied by every stack navigator's
 * `screenLayout` (client/navigation/ContentWidthLayout.tsx); size content from
 * `useContentWidth()`, never from the window width.
 */
export const MAX_CONTENT_WIDTH = 560;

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

// Familjen Grotesk font family names (loaded in App.tsx)
export const FontFamily = {
  regular: "FamiljenGrotesk_400Regular",
  medium: "FamiljenGrotesk_500Medium",
  semiBold: "FamiljenGrotesk_600SemiBold",
  bold: "FamiljenGrotesk_700Bold",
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

export { LINK_TEXT_TINT_OPACITY };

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
  /** Muted text for upcoming step tabs over the dark camera overlay */
  textMuted: "#A0A2A9",
  /** Scrim over the camera feed behind a scan example card (near-opaque so the art reads) */
  exampleScrim: "rgba(10,10,11,0.94)",
  /** Dim over the camera feed while a barcode is locked (the feed holds; the green frame stays bright above it) */
  feedHold: "rgba(10,10,11,0.55)",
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
  /** Surface of the "?" help sheet over the camera (a step above the scrim) */
  helpSheetSurface: "#18181A",
  /** Hairline between the step help and the general tips in the "?" sheet */
  helpSheetDivider: "#303034",
  /** Drag handle of the "?" help sheet */
  helpSheetHandle: "#55565C",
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
