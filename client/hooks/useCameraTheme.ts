import { DEFAULT_ACCENT, themeFor, type AppTheme } from "@/constants/accents";
import { useTheme } from "@/hooks/useTheme";

/**
 * Colours for controls drawn over the live camera: always the dark theme, in
 * the user's chosen accent. A camera part that follows light and dark (the
 * first-scan tips) uses `useTheme()` instead.
 */
export function useCameraTheme(): AppTheme {
  // `accent` is missing only where a test mocks `useTheme` without it.
  return themeFor("dark", useTheme().accent ?? DEFAULT_ACCENT);
}
