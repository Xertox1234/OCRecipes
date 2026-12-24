import { DefaultTheme, type Theme } from "@react-navigation/native";

// Only the `dark` flag differs: every colour a screen shows comes from the
// app's own theme (useScreenOptions, the tab bar), not from the navigator's.
const DARK_NAVIGATION_THEME: Theme = { ...DefaultTheme, dark: true };

/**
 * The theme NavigationContainer needs to match the app's light or dark mode.
 * On iOS native-stack forces each header to this flag's look
 * (`overrideUserInterfaceStyle`), and without a theme it is always light: the
 * back button then drew black on the dark header, whatever `headerTintColor`
 * said.
 */
export function navigationThemeFor(isDark: boolean): Theme {
  return isDark ? DARK_NAVIGATION_THEME : DefaultTheme;
}
