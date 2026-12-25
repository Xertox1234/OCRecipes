import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useMemo,
} from "react";
import { useColorScheme as useSystemColorScheme } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { DEFAULT_ACCENT, isAccentId, type AccentId } from "@/constants/accents";
import { registerThemeContext } from "@/hooks/useTheme";

export type ThemePreference = "light" | "dark" | "system";

interface ThemeContextType {
  /** User's theme preference */
  preference: ThemePreference;
  /** Resolved color scheme (light or dark) */
  colorScheme: "light" | "dark";
  /** Whether the resolved theme is dark */
  isDark: boolean;
  /** Set the theme preference */
  setPreference: (pref: ThemePreference) => Promise<void>;
  /** The user's colour set */
  accent: AccentId;
  /** Set the colour: on screen at once, then saved on this phone */
  setAccent: (next: AccentId) => Promise<void>;
}

const THEME_STORAGE_KEY = "@ocrecipes/theme-preference";
const ACCENT_STORAGE_KEY = "@ocrecipes/accent";

/** A setting that can't be read is the same as one never saved. */
async function readSetting(key: string): Promise<string | null> {
  try {
    return await AsyncStorage.getItem(key);
  } catch {
    return null;
  }
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

// Register context with useTheme hook for backward compatibility
registerThemeContext(ThemeContext);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const systemColorScheme = useSystemColorScheme();
  const [preference, setPreferenceState] = useState<ThemePreference>("system");
  const [accent, setAccentState] = useState<AccentId>(DEFAULT_ACCENT);
  const [isLoaded, setIsLoaded] = useState(false);

  // Load both settings from storage on mount
  useEffect(() => {
    async function loadSettings() {
      const [storedPreference, storedAccent] = await Promise.all([
        readSetting(THEME_STORAGE_KEY),
        readSetting(ACCENT_STORAGE_KEY),
      ]);
      if (
        storedPreference === "light" ||
        storedPreference === "dark" ||
        storedPreference === "system"
      ) {
        setPreferenceState(storedPreference);
      }
      if (isAccentId(storedAccent)) setAccentState(storedAccent);
      setIsLoaded(true);
    }
    void loadSettings();
  }, []);

  const setPreference = useCallback(async (pref: ThemePreference) => {
    setPreferenceState(pref);
    try {
      await AsyncStorage.setItem(THEME_STORAGE_KEY, pref);
    } catch {
      // Ignore storage errors
    }
  }, []);

  const setAccent = useCallback(async (next: AccentId) => {
    setAccentState(next);
    try {
      await AsyncStorage.setItem(ACCENT_STORAGE_KEY, next);
    } catch {
      // Ignore storage errors
    }
  }, []);

  // Resolve the actual color scheme
  const colorScheme = useMemo(() => {
    if (preference === "system") {
      // No system preference arrives as null (RN 0.88; 0.83-0.86 sent
      // "unspecified"), so anything but "dark" resolves to light.
      return systemColorScheme === "dark" ? "dark" : "light";
    }
    return preference;
  }, [preference, systemColorScheme]);

  const isDark = colorScheme === "dark";

  const value = useMemo(
    () => ({
      preference,
      colorScheme,
      isDark,
      setPreference,
      accent,
      setAccent,
    }),
    [preference, colorScheme, isDark, setPreference, accent, setAccent],
  );

  // Don't render until both settings are loaded to avoid a flash
  if (!isLoaded) {
    return null;
  }

  return (
    <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
  );
}

export function useThemePreference() {
  const context = useContext(ThemeContext);
  if (context === undefined) {
    throw new Error("useThemePreference must be used within a ThemeProvider");
  }
  return context;
}
