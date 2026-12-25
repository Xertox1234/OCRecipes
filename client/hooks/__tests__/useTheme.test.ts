// @vitest-environment jsdom
import React from "react";
import { renderHook, waitFor } from "@testing-library/react";
import * as RN from "react-native";

import AsyncStorage from "@react-native-async-storage/async-storage";

import { themeFor } from "@/constants/accents";
import { ThemeProvider } from "@/context/ThemeContext";
import { useTheme } from "../useTheme";

vi.mock("@react-native-async-storage/async-storage", () => ({
  default: { getItem: vi.fn(), setItem: vi.fn() },
}));

describe("useTheme", () => {
  afterEach(() => {
    // restoreAllMocks() undoes the spy installation. vi.clearAllMocks() in
    // test/setup.ts only clears call history, which would leave the spy
    // returning undefined for the next test.
    vi.restoreAllMocks();
  });

  it("returns light theme when system reports light", () => {
    vi.spyOn(RN, "useColorScheme").mockReturnValue("light");

    const { result } = renderHook(() => useTheme());

    expect(result.current.isDark).toBe(false);
    expect(result.current.colorScheme).toBe("light");
    expect(result.current.theme).toBeDefined();
    expect(result.current.theme.backgroundRoot).toBeDefined();
  });

  it("returns dark theme when system reports dark", () => {
    vi.spyOn(RN, "useColorScheme").mockReturnValue("dark");

    const { result } = renderHook(() => useTheme());

    expect(result.current.isDark).toBe(true);
    expect(result.current.colorScheme).toBe("dark");
  });

  it("defaults to light when the system has no color scheme", () => {
    vi.spyOn(RN, "useColorScheme").mockReturnValue(null);

    const { result } = renderHook(() => useTheme());

    expect(result.current.isDark).toBe(false);
    expect(result.current.colorScheme).toBe("light");
  });

  it("returns different color values for light vs dark", () => {
    const spy = vi.spyOn(RN, "useColorScheme").mockReturnValue("light");
    const { result: lightResult } = renderHook(() => useTheme());

    spy.mockReturnValue("dark");
    const { result: darkResult } = renderHook(() => useTheme());

    expect(lightResult.current.theme.backgroundRoot).not.toBe(
      darkResult.current.theme.backgroundRoot,
    );
    expect(lightResult.current.theme.text).not.toBe(
      darkResult.current.theme.text,
    );
  });

  it("is orange without a provider", () => {
    vi.spyOn(RN, "useColorScheme").mockReturnValue("light");
    const { result } = renderHook(() => useTheme());
    expect(result.current.accent).toBe("orange");
    expect(result.current.theme).toBe(themeFor("light", "orange"));
  });

  it("uses the saved colour in the saved light or dark", async () => {
    vi.spyOn(RN, "useColorScheme").mockReturnValue("light");
    vi.mocked(AsyncStorage.getItem).mockImplementation((key: string) =>
      Promise.resolve(key === "@ocrecipes/accent" ? "herb" : "dark"),
    );
    const { result } = renderHook(() => useTheme(), {
      wrapper: ({ children }: { children: React.ReactNode }) =>
        React.createElement(ThemeProvider, null, children),
    });
    await waitFor(() => expect(result.current).not.toBeNull());
    expect(result.current.accent).toBe("herb");
    expect(result.current.theme).toBe(themeFor("dark", "herb"));
  });
});
