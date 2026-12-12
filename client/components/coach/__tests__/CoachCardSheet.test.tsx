// @vitest-environment jsdom
import React from "react";
import { fireEvent, screen } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import type { BottomSheetModal } from "@gorhom/bottom-sheet";
import { renderComponent } from "../../../../test/utils/render-component";
import CoachCardSheet from "../CoachCardSheet";
import type { CoachBlock } from "@shared/schemas/coach-blocks";

vi.mock("@/hooks/useLocalToday", () => ({
  useLocalToday: () => "2026-12-11",
}));
vi.mock("@/hooks/useSheetBackHandler", () => ({
  useSheetBackHandler: () => ({
    onSheetChange: vi.fn(),
    onSheetAnimate: vi.fn(),
  }),
}));
// The card itself is covered by its own tests; this double shows what the
// sheet hands it and lets a test press its action.
vi.mock("@/components/coach/blocks", () => ({
  default: ({
    presentation,
    onAction,
    messageId,
    blockIndex,
  }: {
    presentation?: string;
    onAction?: (a: Record<string, unknown>) => void;
    messageId?: number;
    blockIndex?: number;
  }) => (
    <button
      data-presentation={presentation}
      data-message={String(messageId)}
      data-index={String(blockIndex)}
      onClick={() => onAction?.({ type: "add_meal_plan" })}
    >
      card
    </button>
  ),
}));

const plan: CoachBlock = { type: "meal_plan_card", title: "Week", days: [] };

function renderSheet(
  target: React.ComponentProps<typeof CoachCardSheet>["target"],
) {
  const sheetRef = React.createRef<BottomSheetModal>();
  const onAction = vi.fn();
  renderComponent(
    <CoachCardSheet sheetRef={sheetRef} target={target} onAction={onAction} />,
  );
  const dismiss = vi.spyOn(sheetRef.current!, "dismiss");
  return { dismiss, onAction };
}

describe("CoachCardSheet", () => {
  it("draws the card for the sheet, under the card's name", () => {
    renderSheet({ block: plan, messageId: 4, blockIndex: 1 });
    expect(screen.getByText("Meal plan: Week")).toBeTruthy();
    const card = screen.getByText("card");
    expect(card.dataset.presentation).toBe("sheet");
    // Taps report as from the card in the chat (C2).
    expect(card.dataset.message).toBe("4");
    expect(card.dataset.index).toBe("1");
  });

  it("closes before a card action runs", () => {
    const { dismiss, onAction } = renderSheet({ block: plan });
    fireEvent.click(screen.getByText("card"));
    expect(dismiss).toHaveBeenCalledTimes(1);
    expect(onAction).toHaveBeenCalledWith({ type: "add_meal_plan" });
    expect(dismiss.mock.invocationCallOrder[0]).toBeLessThan(
      onAction.mock.invocationCallOrder[0],
    );
  });

  it("closes on Done", () => {
    const { dismiss } = renderSheet({ block: plan });
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(dismiss).toHaveBeenCalledTimes(1);
  });

  it("draws nothing inside while no card is chosen", () => {
    renderSheet(null);
    expect(screen.queryByText("card")).toBeNull();
  });
});
