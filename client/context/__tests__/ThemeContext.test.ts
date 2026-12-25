// @vitest-environment jsdom
import { renderHook, act, waitFor } from "@testing-library/react";
import React from "react";
import * as RN from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";

import { ThemeProvider, useThemePreference } from "../ThemeContext";

const { mockAsyncStorage } = vi.hoisted(() => ({
  mockAsyncStorage: {} as Record<string, string>,
}));

vi.mock("@react-native-async-storage/async-storage", () => ({
  default: {
    getItem: vi.fn((key: string) =>
      Promise.resolve(mockAsyncStorage[key] ?? null),
    ),
    setItem: vi.fn((key: string, value: string) => {
      mockAsyncStorage[key] = value;
      return Promise.resolve();
    }),
    removeItem: vi.fn((key: string) => {
      delete mockAsyncStorage[key];
      return Promise.resolve();
    }),
  },
}));

vi.mock("@/hooks/useTheme", () => ({
  registerThemeContext: vi.fn(),
}));

function createWrapper() {
  function Wrapper({ children }: { children: React.ReactNode }) {
    return React.createElement(ThemeProvider, null, children);
  }
  return Wrapper;
}

describe("ThemeContext", () => {
  beforeEach(() => {
    Object.keys(mockAsyncStorage).forEach((k) => delete mockAsyncStorage[k]);
    // Default useColorScheme to "light"; tests override via spyOn as needed.
    vi.spyOn(RN, "useColorScheme").mockReturnValue("light");
  });

  afterEach(() => {
    // restoreAllMocks() undoes the useColorScheme spy. vi.clearAllMocks() in
    // test/setup.ts only clears call history.
    vi.restoreAllMocks();
  });

  describe("useThemePreference", () => {
    it("throws when used outside ThemeProvider", () => {
      expect(() => {
        renderHook(() => useThemePreference());
      }).toThrow("useThemePreference must be used within a ThemeProvider");
    });
  });

  describe("ThemeProvider", () => {
    it("defaults to system preference (light)", async () => {
      const wrapper = createWrapper();
      const { result } = renderHook(() => useThemePreference(), { wrapper });

      await waitFor(() => {
        expect(result.current.preference).toBe("system");
      });

      expect(result.current.colorScheme).toBe("light");
      expect(result.current.isDark).toBe(false);
    });

    it("resolves system preference to dark when system is dark", async () => {
      vi.spyOn(RN, "useColorScheme").mockReturnValue("dark");

      const wrapper = createWrapper();
      const { result } = renderHook(() => useThemePreference(), { wrapper });

      await waitFor(() => {
        expect(result.current.colorScheme).toBe("dark");
      });

      expect(result.current.isDark).toBe(true);
    });

    it("loads saved preference from AsyncStorage", async () => {
      mockAsyncStorage["@ocrecipes/theme-preference"] = "dark";

      const wrapper = createWrapper();
      const { result } = renderHook(() => useThemePreference(), { wrapper });

      await waitFor(() => {
        expect(result.current.preference).toBe("dark");
      });

      expect(result.current.colorScheme).toBe("dark");
      expect(result.current.isDark).toBe(true);
    });

    it("ignores invalid stored preference", async () => {
      mockAsyncStorage["@ocrecipes/theme-preference"] = "invalid-value";

      const wrapper = createWrapper();
      const { result } = renderHook(() => useThemePreference(), { wrapper });

      await waitFor(() => {
        expect(result.current.preference).toBe("system");
      });
    });

    it("setPreference updates state and persists to AsyncStorage", async () => {
      const wrapper = createWrapper();
      const { result } = renderHook(() => useThemePreference(), { wrapper });

      await waitFor(() => {
        expect(result.current.preference).toBe("system");
      });

      await act(async () => {
        await result.current.setPreference("dark");
      });

      expect(result.current.preference).toBe("dark");
      expect(result.current.colorScheme).toBe("dark");
      expect(result.current.isDark).toBe(true);
      expect(mockAsyncStorage["@ocrecipes/theme-preference"]).toBe("dark");
    });

    it("explicit light preference overrides dark system scheme", async () => {
      vi.spyOn(RN, "useColorScheme").mockReturnValue("dark");

      const wrapper = createWrapper();
      const { result } = renderHook(() => useThemePreference(), { wrapper });

      await waitFor(() => {
        expect(result.current.preference).toBe("system");
      });

      await act(async () => {
        await result.current.setPreference("light");
      });

      expect(result.current.colorScheme).toBe("light");
      expect(result.current.isDark).toBe(false);
    });

    it("falls back to light when the system has no color scheme", async () => {
      vi.spyOn(RN, "useColorScheme").mockReturnValue(null);

      const wrapper = createWrapper();
      const { result } = renderHook(() => useThemePreference(), { wrapper });

      await waitFor(() => {
        expect(result.current.colorScheme).toBe("light");
      });
    });
  });

  describe("accent", () => {
    const ACCENT_KEY = "@ocrecipes/accent";
    const THEME_KEY = "@ocrecipes/theme-preference";

    /** Every accent the children were rendered with, first to last. */
    async function renderAccent() {
      const seen: string[] = [];
      const view = renderHook(
        () => {
          const value = useThemePreference();
          seen.push(value.accent);
          return value;
        },
        { wrapper: createWrapper() },
      );
      await waitFor(() => expect(view.result.current).not.toBeNull());
      return { ...view, seen };
    }

    const failReadOf = (key: string) =>
      vi
        .mocked(AsyncStorage.getItem)
        .mockImplementation((k: string) =>
          k === key
            ? Promise.reject(new Error("storage"))
            : Promise.resolve(mockAsyncStorage[k] ?? null),
        );

    beforeEach(() => {
      failReadOf("no such key");
      vi.mocked(AsyncStorage.setItem).mockImplementation(
        (key: string, value: string) => {
          mockAsyncStorage[key] = value;
          return Promise.resolve();
        },
      );
    });

    it("is orange when nothing is saved", async () => {
      const { result } = await renderAccent();
      expect(result.current.accent).toBe("orange");
    });

    it("has the saved colour on the first render, with no flash of orange", async () => {
      mockAsyncStorage[ACCENT_KEY] = "herb";
      const { seen } = await renderAccent();
      expect(new Set(seen)).toEqual(new Set(["herb"]));
    });

    it("ignores a saved colour that isn't one of the sets", async () => {
      mockAsyncStorage[ACCENT_KEY] = "pink";
      const { result } = await renderAccent();
      expect(result.current.accent).toBe("orange");
    });

    it("still opens, in the saved light or dark, when the colour can't be read", async () => {
      mockAsyncStorage[THEME_KEY] = "dark";
      failReadOf(ACCENT_KEY);
      const { result } = await renderAccent();
      expect(result.current.accent).toBe("orange");
      expect(result.current.preference).toBe("dark");
    });

    it("still has the saved colour when light or dark can't be read", async () => {
      mockAsyncStorage[ACCENT_KEY] = "herb";
      failReadOf(THEME_KEY);
      const { result } = await renderAccent();
      expect(result.current.accent).toBe("herb");
      expect(result.current.preference).toBe("system");
    });

    it("changes at once and saves the choice", async () => {
      const { result } = await renderAccent();
      act(() => {
        void result.current.setAccent("lemon");
      });
      expect(result.current.accent).toBe("lemon");
      expect(mockAsyncStorage[ACCENT_KEY]).toBe("lemon");
    });

    it("keeps the new colour on screen when it can't be saved", async () => {
      const { result } = await renderAccent();
      vi.mocked(AsyncStorage.setItem).mockRejectedValue(new Error("full"));
      await act(async () => {
        await result.current.setAccent("lemon");
      });
      expect(result.current.accent).toBe("lemon");
    });
  });
});
