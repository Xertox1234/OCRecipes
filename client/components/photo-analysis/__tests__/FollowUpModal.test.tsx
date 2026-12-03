// @vitest-environment jsdom
import React from "react";
import { describe, it, expect, vi } from "vitest";
import { screen, within } from "@testing-library/react";

import { renderComponent } from "../../../../test/utils/render-component";
import { FollowUpModal, getFollowUpSheetMaxHeight } from "../FollowUpModal";

// Accessibility audit 2026-11-21 M8: at accessibility text sizes the sheet's
// question, input and buttons ran off-screen. jsdom has no layout, so these pin
// the structure (content inside a scroll container, cap from the window); the
// largest-text check on a device is a person's.
describe("getFollowUpSheetMaxHeight", () => {
  it("caps the sheet at a share of the window, not a fixed height", () => {
    expect(getFollowUpSheetMaxHeight(874)).toBe(743);
    expect(getFollowUpSheetMaxHeight(667)).toBe(567);
  });
});

describe("FollowUpModal", () => {
  it("keeps the question, input and both buttons inside the scroll container", () => {
    renderComponent(
      <FollowUpModal
        questions={["How much oil?"]}
        currentIndex={0}
        onAnswer={vi.fn()}
        onSkip={vi.fn()}
      />,
    );
    const scroll = screen.getByTestId("follow-up-scroll");
    expect(within(scroll).getByText("How much oil?")).toBeTruthy();
    expect(
      within(scroll).getByLabelText("Your answer to: How much oil?"),
    ).toBeTruthy();
    expect(
      within(scroll).getByRole("button", { name: "Skip question" }),
    ).toBeTruthy();
    expect(
      within(scroll).getByRole("button", { name: "Continue" }),
    ).toBeTruthy();
  });
});
