// @vitest-environment jsdom
import { Text } from "react-native";
import { screen } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import { renderComponent } from "../../../../../../test/utils/render-component";
import { WriteCardShell } from "../WriteCardShell";
import type { CardUiState } from "../write-card-utils";

vi.mock("@/hooks/useHaptics", () => ({
  useHaptics: () => ({
    selection: vi.fn(),
    impact: vi.fn(),
    notification: vi.fn(),
  }),
}));

function shell(state: CardUiState, receipt?: string) {
  return (
    <WriteCardShell
      state={state}
      receipt={receipt}
      undoVisible={false}
      buttonLabel="Log it"
      canSave
      error={null}
      onSave={() => {}}
      onUndo={() => {}}
      lockedSummary="2 items"
    >
      <Text>controls</Text>
    </WriteCardShell>
  );
}

describe("WriteCardShell", () => {
  it("draws its own tick and shows the receipt without the tick character", () => {
    renderComponent(shell("saved", "✓ Logged to Breakfast · 226 cal"));
    expect(screen.getByText("Logged to Breakfast · 226 cal")).toBeDefined();
    expect(screen.queryByText(/✓/)).toBeNull();
    expect(screen.getByTestId("receipt-tick")).toBeDefined();
  });

  it("draws no tick for a receipt that has none", () => {
    renderComponent(shell("saved", "Nothing to add"));
    expect(screen.getByText("Nothing to add")).toBeDefined();
    expect(screen.queryByTestId("receipt-tick")).toBeNull();
  });

  it("a saved card with no receipt reads Saved, with the tick", () => {
    renderComponent(shell("saved"));
    expect(screen.getByText("Saved")).toBeDefined();
    expect(screen.getByTestId("receipt-tick")).toBeDefined();
  });

  it("keeps the controls and the button while the card is live", () => {
    renderComponent(shell("live"));
    expect(screen.getByText("controls")).toBeDefined();
    expect(screen.getByRole("button", { name: "Log it" })).toBeDefined();
    expect(screen.queryByTestId("receipt-tick")).toBeNull();
  });

  it("goes from the controls to the receipt and back on one mounted card", () => {
    const view = renderComponent(shell("saving"));
    view.rerender(shell("saved", "✓ Pantry updated"));
    expect(screen.getByText("Pantry updated")).toBeDefined();
    expect(screen.queryByText("controls")).toBeNull();
    view.rerender(shell("live"));
    expect(screen.getByText("controls")).toBeDefined();
    expect(screen.queryByText("Pantry updated")).toBeNull();
  });
});
