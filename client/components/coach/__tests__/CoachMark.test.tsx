// @vitest-environment jsdom
import React from "react";
import { screen } from "@testing-library/react";
import { renderComponent } from "../../../../test/utils/render-component";
import CoachMark from "../CoachMark";

vi.mock("@/hooks/useAccessibility", () => ({
  useAccessibility: () => ({ reducedMotion: true }),
}));

// The coach's mark beside its messages (owner 2026-12-14): a small tinted
// badge with a glyph, in place of the plain orange dot. It is decoration —
// the row around it already says "NutriCoach" — so assistive tech skips it.
describe("CoachMark", () => {
  it("draws a glyph inside the mark", () => {
    renderComponent(<CoachMark />);
    const mark = screen.getByTestId("coach-mark");
    expect(mark.contains(screen.getByTestId("coach-mark-glyph"))).toBe(true);
  });

  it("is hidden from assistive tech", () => {
    renderComponent(<CoachMark />);
    expect(screen.getByTestId("coach-mark").getAttribute("aria-hidden")).toBe(
      "true",
    );
  });

  it("can pulse while the coach is thinking", () => {
    renderComponent(<CoachMark pulsing />);
    expect(screen.getByTestId("coach-mark-glyph")).toBeTruthy();
  });
});
