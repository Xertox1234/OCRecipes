// @vitest-environment jsdom
import React from "react";
import { fireEvent, screen } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderComponent } from "../../../../test/utils/render-component";
import PinnedCardStrip from "../PinnedCardStrip";
import { useDailySummary } from "@/hooks/useDailySummary";
import type {
  DayProgressBlock,
  WeekProgressBlock,
} from "@shared/schemas/coach-blocks";

vi.mock("@/hooks/useDailySummary", () => ({ useDailySummary: vi.fn() }));
vi.mock("@/hooks/useWeekCalories", () => ({
  useWeekCalories: () => ({ data: undefined, isError: false }),
}));
vi.mock("@/hooks/useLocalToday", () => ({
  useLocalToday: () => "2026-12-11",
}));
vi.mock("@tanstack/react-query", async (orig) => ({
  ...(await orig<typeof import("@tanstack/react-query")>()),
  useQuery: () => ({ data: undefined, isError: false }),
}));

const day: DayProgressBlock = {
  type: "day_progress",
  date: "2026-12-11",
  snapshot: {
    totals: { calories: 900, protein: 40, carbs: 100, fat: 30 },
    goals: { calories: 2000, protein: 150, carbs: 250, fat: 67 },
  },
};
const week: WeekProgressBlock = {
  type: "week_progress",
  endDate: "2026-12-11",
  snapshot: {
    calories: [1800, 2100, 0, 1900, 2000, 1700, 900],
    calorieGoal: 2000,
  },
};

describe("PinnedCardStrip", () => {
  beforeEach(() => {
    vi.mocked(useDailySummary).mockReturnValue({
      data: undefined,
      isError: false,
    } as unknown as ReturnType<typeof useDailySummary>);
  });

  it("shows the day card as one line, from the same reads as the card", () => {
    renderComponent(
      <PinnedCardStrip block={day} onOpen={vi.fn()} onUnpin={vi.fn()} />,
    );
    expect(useDailySummary).toHaveBeenCalledWith("2026-12-11");
    expect(
      screen.getByText("Today so far · 900 / 2,000 cal · Protein 40 / 150 g"),
    ).toBeTruthy();
    // The reads have not come back: the strip says the numbers are old.
    expect(screen.getByText("As of the Coach's reply")).toBeTruthy();
  });

  it("shows the week card's average line", () => {
    renderComponent(
      <PinnedCardStrip block={week} onOpen={vi.fn()} onUnpin={vi.fn()} />,
    );
    expect(screen.getByText(/^Last 7 days · Average /)).toBeTruthy();
  });

  it("opens the full card, and unpins", () => {
    const onOpen = vi.fn();
    const onUnpin = vi.fn();
    renderComponent(
      <PinnedCardStrip block={day} onOpen={onOpen} onUnpin={onUnpin} />,
    );
    fireEvent.click(
      screen.getByRole("button", { name: /^Pinned: Today so far/ }),
    );
    expect(onOpen).toHaveBeenCalledTimes(1);
    fireEvent.click(
      screen.getByRole("button", { name: "Unpin Day totals, Today so far" }),
    );
    expect(onUnpin).toHaveBeenCalledTimes(1);
  });
});
