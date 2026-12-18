// @vitest-environment jsdom
import React, { useState } from "react";
import { screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import { renderComponent } from "../../../../../../test/utils/render-component";
import WriteCard from "../WriteCard";
import type {
  WriteCardBlock,
  WriteCardEdits,
} from "@shared/schemas/coach-write-cards";

vi.mock("@/lib/query-client", () => ({ apiRequest: vi.fn() }));
vi.mock("@/hooks/useHaptics", () => ({
  useHaptics: () => ({
    selection: vi.fn(),
    impact: vi.fn(),
    notification: vi.fn(),
  }),
}));

const photoCard = (cardId: string): WriteCardBlock => ({
  type: "write_card",
  cardId,
  kind: "food",
  status: "live",
  payload: {
    items: [
      {
        name: "Burger",
        unitLabel: "1 burger",
        perUnit: { calories: 500, protein: 25, carbs: 40, fat: 25 },
        count: 1,
        source: "lookup",
        confidence: 1,
      },
      {
        name: "Fries",
        unitLabel: "1 portion",
        perUnit: { calories: 300, protein: 4, carbs: 40, fat: 15 },
        count: 1,
        source: "lookup",
        confidence: 0.5,
      },
    ],
    mealType: "lunch",
    day: "today",
    fromPhoto: true,
  },
});

function Harness({
  block,
  mealEstimate = true,
}: {
  block: WriteCardBlock;
  mealEstimate?: boolean;
}) {
  const [edits, setEdits] = useState<WriteCardEdits>({});
  return (
    <WriteCard
      block={block}
      edits={edits}
      onEdit={setEdits}
      mealEstimate={mealEstimate}
    />
  );
}

describe("WriteCard as a meal estimate", () => {
  it("shows the calories as a range, with the foods as chips", () => {
    renderComponent(<Harness block={photoCard("a1")} />);
    expect(screen.getByText("About 680–930 kcal")).toBeTruthy();
    expect(screen.getByText("Burger")).toBeTruthy();
    expect(screen.getByText("Fries")).toBeTruthy();
  });

  it("takes a food out of the range when its chip is tapped", () => {
    renderComponent(<Harness block={photoCard("a2")} />);
    fireEvent.click(screen.getByLabelText("Fries"));
    expect(screen.getByText("About 450–550 kcal")).toBeTruthy();
    expect(screen.getByLabelText("Fries, left out")).toBeTruthy();
  });

  it("says nothing is selected when every food is out", () => {
    renderComponent(<Harness block={photoCard("a6")} />);
    fireEvent.click(screen.getByLabelText("Fries"));
    fireEvent.click(screen.getByLabelText("Burger"));
    expect(screen.getByText("Nothing selected")).toBeTruthy();
  });

  it("adds cooking oil to the range", () => {
    renderComponent(<Harness block={photoCard("a3")} />);
    fireEvent.click(screen.getByText("A lot"));
    expect(screen.getByText("About 800–1050 kcal")).toBeTruthy();
  });

  it("folds to a receipt on Just curious, and can still be logged", () => {
    renderComponent(<Harness block={photoCard("a4")} />);
    fireEvent.click(screen.getByText("Just curious"));
    expect(screen.queryByText("Burger")).toBeNull();
    expect(
      screen.getByText("Estimated, not logged · 680–930 kcal"),
    ).toBeTruthy();
    fireEvent.click(screen.getByText("Log it after all"));
    expect(screen.getByText("Burger")).toBeTruthy();
  });

  it("stays today's food card where the estimate is off", () => {
    renderComponent(<Harness block={photoCard("a5")} mealEstimate={false} />);
    expect(screen.queryByText(/About .* kcal/)).toBeNull();
    expect(screen.queryByText("Just curious")).toBeNull();
  });
});
