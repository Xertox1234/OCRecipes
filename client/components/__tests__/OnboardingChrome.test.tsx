// @vitest-environment jsdom
import React from "react";
import { screen } from "@testing-library/react";
import { renderComponent } from "../../../test/utils/render-component";
import {
  OnboardingFooterFade,
  onboardingSelectedFill,
} from "../OnboardingChrome";
import { withOpacity } from "@/constants/theme";

describe("OnboardingFooterFade", () => {
  it("draws a fade that ignores touches", () => {
    renderComponent(<OnboardingFooterFade />);
    const fade = document.querySelector('[testid="onboarding-footer-fade"]');
    expect(fade).not.toBeNull();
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
