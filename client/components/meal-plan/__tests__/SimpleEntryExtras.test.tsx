// @vitest-environment jsdom
import React from "react";
import { screen, fireEvent, act } from "@testing-library/react";
import { AccessibilityInfo } from "react-native";
import { renderComponent } from "../../../../test/utils/render-component";
import { SimpleEntryExtras } from "../SimpleEntryExtras";

function extrasElement(
  props: Partial<React.ComponentProps<typeof SimpleEntryExtras>> = {},
) {
  return (
    <SimpleEntryExtras
      suggestions={["Coffee", "Toast"]}
      pendingName={null}
      error={null}
      onAdd={vi.fn(async () => true)}
      {...props}
    />
  );
}

function renderExtras(
  props: Partial<React.ComponentProps<typeof SimpleEntryExtras>> = {},
) {
  const onAdd = vi.fn(async () => true);
  const utils = renderComponent(extrasElement({ onAdd, ...props }));
  return { onAdd, rerender: utils.rerender };
}

describe("SimpleEntryExtras", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(AccessibilityInfo, "announceForAccessibility").mockImplementation(
      () => {},
    );
  });
  afterEach(() => {
    // announceTogether batches in module state; flush it so it cannot leak.
    act(() => {
      vi.runAllTimers();
    });
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("keeps suggestion chips as buttons and adds on press when idle", () => {
    const { onAdd } = renderExtras();
    const chip = screen.getByRole("button", { name: "Add Coffee" });
    expect(chip.getAttribute("aria-disabled")).not.toBe("true");
    fireEvent.click(chip);
    expect(onAdd).toHaveBeenCalledWith("Coffee");
  });

  it("keeps chips as disabled buttons, with their label, while estimating", () => {
    const { onAdd } = renderExtras({ pendingName: "Coffee" });
    for (const name of ["Add Coffee", "Add Toast"]) {
      const chip = screen.getByRole("button", { name });
      expect(chip.getAttribute("aria-disabled")).toBe("true");
    }
    fireEvent.click(screen.getByRole("button", { name: "Add Toast" }));
    expect(onAdd).not.toHaveBeenCalled();
  });

  it("announces the estimating status when a food starts estimating", () => {
    const { rerender } = renderExtras();
    act(() => {
      vi.runAllTimers();
    });
    expect(AccessibilityInfo.announceForAccessibility).not.toHaveBeenCalled();
    rerender(extrasElement({ pendingName: "Coffee" }));
    act(() => {
      vi.runAllTimers();
    });
    expect(AccessibilityInfo.announceForAccessibility).toHaveBeenCalledTimes(1);
    expect(AccessibilityInfo.announceForAccessibility).toHaveBeenCalledWith(
      "Estimating Coffee",
    );
  });

  it("stays silent on mount, and when estimating clears", () => {
    const { rerender } = renderExtras({ pendingName: "Coffee" });
    act(() => {
      vi.runAllTimers();
    });
    rerender(extrasElement({ pendingName: null }));
    act(() => {
      vi.runAllTimers();
    });
    expect(AccessibilityInfo.announceForAccessibility).not.toHaveBeenCalled();
  });

  it("marks the extras input invalid while an error is shown", () => {
    renderExtras({ error: "Couldn't estimate nutrition." });
    fireEvent.click(screen.getByRole("button", { name: "Add something else" }));
    expect(
      screen.getByLabelText("Drink or side").getAttribute("aria-invalid"),
    ).toBe("true");
  });

  it("does not mark the input invalid without an error", () => {
    renderExtras();
    fireEvent.click(screen.getByRole("button", { name: "Add something else" }));
    expect(
      screen.getByLabelText("Drink or side").getAttribute("aria-invalid"),
    ).not.toBe("true");
  });
});
