import { describe, it, expect } from "vitest";
import {
  buttonBoxStyle,
  compactButtonBoxStyle,
  disabledLook,
} from "../button-utils";
import { Spacing, Typography } from "@/constants/theme";

// A fixed 52pt height clipped the label at the iOS accessibility text sizes
// ("Update pantry" showed only the middle of its letters, sim check
// 2026-11-22). The box now grows with its label and 52 is the minimum.
describe("buttonBoxStyle", () => {
  it("has no fixed height, so the box can grow with its label", () => {
    expect("height" in buttonBoxStyle).toBe(false);
  });

  it("keeps 52pt as the minimum", () => {
    expect(buttonBoxStyle.minHeight).toBe(Spacing.buttonHeight);
  });

  it("has vertical padding, so a grown label does not touch the edges", () => {
    expect(buttonBoxStyle.paddingVertical).toBeGreaterThan(0);
  });

  // No layout change at the default text size: a one-line label and a label
  // that wraps to two lines both still fit inside the 52pt minimum.
  it.each([1, 2])(
    "a %i-line label at the default size fits inside the 52pt minimum",
    (lines) => {
      const content =
        lines * Typography.body.lineHeight + 2 * buttonBoxStyle.paddingVertical;
      expect(content).toBeLessThanOrEqual(Spacing.buttonHeight);
    },
  );

  it("a label at the largest accessibility size makes a taller button", () => {
    const largest = 3.1; // iOS accessibility-extra-extra-extra-large
    const content =
      Typography.body.lineHeight * largest + 2 * buttonBoxStyle.paddingVertical;
    expect(content).toBeGreaterThan(Spacing.buttonHeight);
  });
});

// Coach cards use one button height (owner choice "Option A", 2026-12-12).
describe("compactButtonBoxStyle", () => {
  it("is a 44pt minimum with no fixed height", () => {
    expect(compactButtonBoxStyle.minHeight).toBe(44);
    expect("height" in compactButtonBoxStyle).toBe(false);
  });

  it("fits a one-line small label inside the 44pt minimum", () => {
    const content =
      Typography.small.lineHeight + 2 * compactButtonBoxStyle.paddingVertical;
    expect(content).toBeLessThanOrEqual(44);
    expect(compactButtonBoxStyle.paddingVertical).toBeGreaterThan(0);
  });
});

describe("disabledLook", () => {
  // A filled button greyed to half opacity read as broken, not unavailable
  // (pale salmon in light mode, muddy brown in dark), so a disabled filled
  // button turns neutral. A busy one keeps its colour: it is working.
  it("turns a disabled filled button neutral", () => {
    expect(disabledLook("primary", { disabled: true, loading: false })).toBe(
      "neutral",
    );
  });

  it("dims a disabled outline or ghost button", () => {
    expect(disabledLook("outline", { disabled: true, loading: false })).toBe(
      "dim",
    );
    expect(disabledLook("ghost", { disabled: true, loading: false })).toBe(
      "dim",
    );
  });

  it("dims a loading button, whatever its variant", () => {
    expect(disabledLook("primary", { disabled: false, loading: true })).toBe(
      "dim",
    );
  });

  it("leaves an enabled button alone", () => {
    expect(disabledLook("primary", { disabled: false, loading: false })).toBe(
      "none",
    );
  });
});
