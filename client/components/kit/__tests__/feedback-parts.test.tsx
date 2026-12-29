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

const device = vi.hoisted(() => ({ fontScale: 1 }));
vi.mock("react-native", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-native")>()),
  useWindowDimensions: () => ({
    width: 390,
    height: 844,
    scale: 3,
    fontScale: device.fontScale,
  }),
}));

describe("Receipt", () => {
  afterEach(() => {
    device.fontScale = 1;
  });

  it.each([
    [1, "row"],
    [2.4, "column"],
  ])("at text size %s puts Undo in a %s with the words", (scale, direction) => {
    device.fontScale = scale;
    renderComponent(<Receipt action="Logged lunch" onUndo={vi.fn()} />);
    const line = screen.getByLabelText("Undo Logged lunch").parentElement!;
    expect(getComputedStyle(line).flexDirection).toBe(direction);
  });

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

  it("has a card's outline, but not inside a card", () => {
    const { rerender } = renderComponent(<SkeletonCard label="Coming" />);
    const card = () => screen.getByLabelText("Coming").style;
    expect(card().borderWidth).toBe("1px");
    expect(card().backgroundColor).toBe("");
    rerender(<SkeletonCard label="Coming" within />);
    expect(card().borderWidth).toBe("");
    expect(card().padding).toBe("");
  });
});
