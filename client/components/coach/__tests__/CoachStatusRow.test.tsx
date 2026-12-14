// @vitest-environment jsdom
import React from "react";
import { screen } from "@testing-library/react";
import { renderComponent } from "../../../../test/utils/render-component";
import { CoachStatusRow } from "../CoachStatusRow";

vi.mock("@/hooks/useAccessibility", () => ({
  useAccessibility: () => ({ reducedMotion: true }),
}));

vi.mock("@/components/TypingDots", () => ({
  PulsingDot: ({
    testID,
    children,
  }: {
    testID?: string;
    children?: React.ReactNode;
  }) => (
    <div data-testid={testID} data-pulsing="true">
      {children}
    </div>
  ),
}));

// The thinking row draws the same coach mark as the reply that replaces it,
// pulsing, so the reply takes over in the same place without a jump.
describe("CoachStatusRow", () => {
  it("shows the status beside a pulsing coach mark", () => {
    renderComponent(<CoachStatusRow statusText="Thinking..." />);
    expect(screen.getByText("Thinking...")).toBeTruthy();
    const mark = screen.getByTestId("coach-mark");
    expect(mark.getAttribute("data-pulsing")).toBe("true");
    expect(mark.contains(screen.getByTestId("coach-mark-glyph"))).toBe(true);
  });
});
