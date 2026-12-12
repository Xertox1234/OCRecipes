// @vitest-environment jsdom
import React from "react";
import { fireEvent, screen } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import { renderComponent } from "../../../../test/utils/render-component";
import CardSurfaceControls from "../CardSurfaceControls";
import type { CoachBlock } from "@shared/schemas/coach-blocks";

vi.mock("@/hooks/useLocalToday", () => ({
  useLocalToday: () => "2026-12-11",
}));

const day: CoachBlock = {
  type: "day_progress",
  date: "2026-12-11",
  snapshot: {
    totals: { calories: 900, protein: 40, carbs: 100, fat: 30 },
    goals: { calories: 2000, protein: 150, carbs: 250, fat: 67 },
  },
};
const week: CoachBlock = {
  type: "week_progress",
  endDate: "2026-12-11",
  snapshot: { calories: [0, 0, 0, 0, 0, 0, 0], calorieGoal: 2000 },
};
const plan: CoachBlock = { type: "meal_plan_card", title: "Week", days: [] };

describe("CardSurfaceControls", () => {
  it("offers Open and Pin for a living card, named after the card", () => {
    const onOpen = vi.fn();
    const onTogglePin = vi.fn();
    renderComponent(
      <CardSurfaceControls
        block={day}
        messageId={5}
        blockIndex={2}
        pinned={false}
        onOpen={onOpen}
        onTogglePin={onTogglePin}
      />,
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Open Day totals, Today so far" }),
    );
    expect(onOpen).toHaveBeenCalledWith(5, 2, day);
    fireEvent.click(
      screen.getByRole("button", {
        name: "Pin Day totals, Today so far above the message box",
      }),
    );
    expect(onTogglePin).toHaveBeenCalledWith(5, 2, day);
  });

  it("says Pinned, and offers Unpin, for the pinned card", () => {
    renderComponent(
      <CardSurfaceControls
        block={week}
        messageId={5}
        blockIndex={0}
        pinned
        onOpen={vi.fn()}
        onTogglePin={vi.fn()}
      />,
    );
    expect(
      screen.getByRole("button", { name: "Unpin Calories, Last 7 days" }),
    ).toBeTruthy();
    expect(screen.getByText("Pinned")).toBeTruthy();
  });

  it("has no Pin for a card that can only open", () => {
    renderComponent(
      <CardSurfaceControls
        block={plan}
        messageId={5}
        blockIndex={0}
        pinned={false}
        onOpen={vi.fn()}
        onTogglePin={vi.fn()}
      />,
    );
    expect(
      screen.getByRole("button", { name: "Open Meal plan: Week" }),
    ).toBeTruthy();
    expect(screen.queryByText("Pin")).toBeNull();
  });
});
