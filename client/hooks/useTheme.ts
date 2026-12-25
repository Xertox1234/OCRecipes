import { useContext, createContext } from "react";
import { useColorScheme } from "react-native";
import { DEFAULT_ACCENT, themeFor, type AccentId } from "@/constants/accents";

type ThemePreference = "light" | "dark" | "system";

interface ThemeContextType {
  preference: ThemePreference;
  colorScheme: "light" | "dark";
  isDark: boolean;
  setPreference: (pref: ThemePreference) => Promise<void>;
  accent: AccentId;
  setAccent: (next: AccentId) => Promise<void>;
}

// Default context with undefined value - always exists so hooks can be called unconditionally
const DefaultThemeContext = createContext<ThemeContextType | undefined>(
  undefined,
);

// Reference to actual ThemeContext - set by ThemeProvider
let _themeContext: React.Context<ThemeContextType | undefined> =
  DefaultThemeContext;

export function registerThemeContext(
  ctx: React.Context<ThemeContextType | undefined>,
) {
  _themeContext = ctx;
}

export function useTheme() {
  const systemColorScheme = useColorScheme();

  // Always call useContext unconditionally (rules of hooks)
  const themeCtx = useContext(_themeContext);

  // Use context value if available, otherwise fall back to system
  const resolvedColorScheme: "light" | "dark" =
    themeCtx?.colorScheme ?? (systemColorScheme === "dark" ? "dark" : "light");

  const isDark = resolvedColorScheme === "dark";
  const accent: AccentId = themeCtx?.accent ?? DEFAULT_ACCENT;
  const theme = themeFor(resolvedColorScheme, accent);

  return {
    theme,
    isDark,
    colorScheme: resolvedColorScheme,
    accent,
  };
}
