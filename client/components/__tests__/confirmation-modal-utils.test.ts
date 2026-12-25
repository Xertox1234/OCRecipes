import { describe, it, expect } from "vitest";
import {
  getConfirmButtonStyle,
  getCancelButtonStyle,
  getDefaultLabels,
} from "../confirmation-modal-utils";
import { themeFor } from "@/constants/accents";

const lightTheme = themeFor("light", "orange");
const darkTheme = themeFor("dark", "orange");

describe("getConfirmButtonStyle", () => {
  it("returns error color for destructive", () => {
    const result = getConfirmButtonStyle(true, lightTheme);
    expect(result.backgroundColor).toBe("#D32F2F");
    expect(result.textColor).toBe("#FFFFFF");
  });

  // Accessibility audit 2026-11-21 H1: dark `error` is a text colour
  // (3.14:1 under white) — the destructive fill must be errorSolid.
  it("returns errorSolid (not error) for destructive in dark mode", () => {
    const result = getConfirmButtonStyle(true, darkTheme);
    expect(result.backgroundColor).toBe(darkTheme.errorSolid);
    expect(result.backgroundColor).not.toBe(darkTheme.error);
  });

  it.each([lightTheme, darkTheme])(
    "gives a plain confirm the main button's colours, not the accent",
    (theme) => {
      expect(getConfirmButtonStyle(false, theme)).toEqual({
        backgroundColor: theme.text,
        textColor: theme.backgroundRoot,
      });
    },
  );
});

describe("getCancelButtonStyle", () => {
  it("returns secondary background with text color", () => {
    const result = getCancelButtonStyle(lightTheme);
    expect(result.backgroundColor).toBe(lightTheme.backgroundSecondary);
    expect(result.textColor).toBe(lightTheme.text);
  });

  it("uses dark theme colors", () => {
    const result = getCancelButtonStyle(darkTheme);
    expect(result.backgroundColor).toBe(darkTheme.backgroundSecondary);
    expect(result.textColor).toBe(darkTheme.text);
  });
});

describe("getDefaultLabels", () => {
  it("returns Delete/Cancel for destructive", () => {
    const result = getDefaultLabels(true);
    expect(result.confirmLabel).toBe("Delete");
    expect(result.cancelLabel).toBe("Cancel");
  });

  it("returns Confirm/Cancel for non-destructive", () => {
    const result = getDefaultLabels(false);
    expect(result.confirmLabel).toBe("Confirm");
    expect(result.cancelLabel).toBe("Cancel");
  });
});
