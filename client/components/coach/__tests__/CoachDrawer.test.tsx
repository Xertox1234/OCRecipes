// @vitest-environment jsdom
import React from "react";
import { fireEvent, screen } from "@testing-library/react";
import { renderComponent } from "../../../../test/utils/render-component";
import { CoachDrawer } from "../CoachDrawer";

vi.mock("@/hooks/useHaptics", () => ({
  useHaptics: () => ({
    selection: vi.fn(),
    impact: vi.fn(),
    notification: vi.fn(),
  }),
}));

describe("CoachDrawer", () => {
  it("draws nothing while shut", () => {
    renderComponent(
      <CoachDrawer open={false} onClose={vi.fn()} onSelect={vi.fn()} />,
    );
    expect(screen.queryByLabelText("Today")).toBeNull();
  });

  it("lists every area as a labelled button and reports the pick", () => {
    const onSelect = vi.fn();
    renderComponent(<CoachDrawer open onClose={vi.fn()} onSelect={onSelect} />);
    for (const label of ["Today", "Recipes", "Plan", "Grocery", "Settings"]) {
      expect(screen.getByLabelText(label)).toBeTruthy();
    }
    fireEvent.click(screen.getByLabelText("Grocery"));
    expect(onSelect).toHaveBeenCalledWith(
      expect.objectContaining({ key: "grocery" }),
    );
  });

  it("closes from the dimmed backdrop", () => {
    const onClose = vi.fn();
    renderComponent(<CoachDrawer open onClose={onClose} onSelect={vi.fn()} />);
    fireEvent.click(screen.getByLabelText("Close the menu"));
    expect(onClose).toHaveBeenCalled();
  });
});
