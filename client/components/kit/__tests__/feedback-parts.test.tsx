// @vitest-environment jsdom
import React from "react";
import { fireEvent, screen } from "@testing-library/react";
import { renderComponent } from "../../../../test/utils/render-component";
import { Receipt } from "../Receipt";
import { SkeletonCard } from "../Skeleton";

const { impact } = vi.hoisted(() => ({ impact: vi.fn() }));
vi.mock("@/hooks/useHaptics", () => ({
  useHaptics: () => ({ selection: vi.fn(), impact, notification: vi.fn() }),
}));

describe("Receipt", () => {
  it("shows one line and reads it as a sentence", () => {
    renderComponent(
      <Receipt
        action="Logged lunch"
        subject="Chicken wrap"
        detail="540 kcal"
        spokenDetail="540 calories"
      />,
    );
    expect(
      screen.getByText("Logged lunch · Chicken wrap · 540 kcal"),
    ).toBeDefined();
    expect(
      screen.getByLabelText("Logged lunch, Chicken wrap, 540 calories"),
    ).toBeDefined();
    expect(screen.queryByText("Undo")).toBeNull();
  });

  it("offers a named Undo that taps a haptic", () => {
    const onUndo = vi.fn();
    renderComponent(
      <Receipt action="Logged lunch" subject="Chicken wrap" onUndo={onUndo} />,
    );
    fireEvent.click(screen.getByLabelText("Undo Logged lunch"));
    expect(onUndo).toHaveBeenCalledTimes(1);
    expect(impact).toHaveBeenCalled();
  });

  it("drops Undo and says so once undone", () => {
    renderComponent(
      <Receipt
        action="Logged lunch"
        subject="Chicken wrap"
        onUndo={vi.fn()}
        undone
      />,
    );
    expect(screen.queryByText("Undo")).toBeNull();
    expect(
      screen.getByLabelText("Undone: Logged lunch, Chicken wrap"),
    ).toBeDefined();
  });
});

describe("SkeletonCard", () => {
  it("is one busy element named for what is coming", () => {
    renderComponent(<SkeletonCard label="Working out your lunch" tiles />);
    expect(screen.getByLabelText("Working out your lunch")).toBeDefined();
  });
});
