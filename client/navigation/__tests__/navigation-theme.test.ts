// @vitest-environment jsdom
import { DefaultTheme } from "@react-navigation/native";

import { navigationThemeFor } from "../navigation-theme";

describe("navigationThemeFor", () => {
  // native-stack forces every iOS header to this flag's light or dark look, so
  // a light flag in dark mode draws the back button black on a dark header.
  it("tells the navigator the app is dark in dark mode", () => {
    expect(navigationThemeFor(true).dark).toBe(true);
  });

  it("tells the navigator the app is light in light mode", () => {
    expect(navigationThemeFor(false)).toBe(DefaultTheme);
  });

  it("keeps the same object per mode, so navigators don't re-render", () => {
    expect(navigationThemeFor(true)).toBe(navigationThemeFor(true));
  });

  it("changes only the dark flag, never a colour", () => {
    expect(navigationThemeFor(true)).toEqual({ ...DefaultTheme, dark: true });
  });
});
