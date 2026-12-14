// @vitest-environment jsdom
import React from "react";
import { renderComponent } from "../../../test/utils/render-component";
import {
  OnboardingFooterFade,
  onboardingSelectedFill,
} from "../OnboardingChrome";
import { withOpacity } from "@/constants/theme";

// Spy at the mock boundary: React drops the camelCase `pointerEvents` prop
// from the DOM, so the test reads the props the component hands the gradient.
const gradientProps = vi.hoisted(() => [] as Record<string, unknown>[]);

vi.mock("expo-linear-gradient", async (importOriginal) => {
  const actual = await importOriginal<{
    LinearGradient: (props: Record<string, unknown>) => React.ReactElement;
  }>();
  return {
    LinearGradient: (props: Record<string, unknown>) => {
      gradientProps.push(props);
      return actual.LinearGradient(props);
    },
  };
});

describe("OnboardingFooterFade", () => {
  it("draws a fade that ignores touches", () => {
    gradientProps.length = 0;
    renderComponent(<OnboardingFooterFade />);
    const fade = gradientProps.find(
      (p) => p.testID === "onboarding-footer-fade",
    );
    expect(fade).toBeDefined();
    // The fade overlaps the list's last row: it must never take a tap.
    expect(fade?.pointerEvents).toBe("none");
  });
});

describe("onboardingSelectedFill", () => {
  it("tints a selected row twice as strongly in dark mode", () => {
    expect(onboardingSelectedFill("#E07050", true)).toBe(
      withOpacity("#E07050", 0.16),
    );
    expect(onboardingSelectedFill("#B5451C", false)).toBe(
      withOpacity("#B5451C", 0.08),
    );
  });
});
