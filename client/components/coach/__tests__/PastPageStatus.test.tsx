// @vitest-environment jsdom
import React from "react";
import { fireEvent, screen } from "@testing-library/react";
import { AccessibilityInfo } from "react-native";
import { renderComponent } from "../../../../test/utils/render-component";
import { PastPageStatus } from "../PastPageStatus";

describe("PastPageStatus", () => {
  it("says a page is loading, or failed with a way to try again", () => {
    const say = vi.spyOn(AccessibilityInfo, "announceForAccessibility");
    const retry = vi.fn();
    const at = (end: "idle" | "loading" | "failed") => (
      <PastPageStatus end={end} which="Earlier" onRetry={retry} />
    );
    const view = renderComponent(at("idle"));
    expect(view.container.textContent).toBe("");
    view.rerender(at("loading"));
    expect(screen.getByText("Loading earlier messages…")).toBeTruthy();
    expect(say).not.toHaveBeenCalled();
    view.rerender(at("failed"));
    expect(say).toHaveBeenCalledWith("Earlier messages didn't load.");
    fireEvent.click(
      screen.getByLabelText("Earlier messages didn't load. Try again"),
    );
    expect(retry).toHaveBeenCalledTimes(1);
  });
});
