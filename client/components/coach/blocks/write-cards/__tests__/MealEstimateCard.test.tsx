// @vitest-environment jsdom
import React, { useState } from "react";
import { act, screen, fireEvent } from "@testing-library/react";
import { beforeEach, describe, it, expect, vi } from "vitest";
import { renderComponent } from "../../../../../../test/utils/render-component";
import { reactProps } from "../../../../../../test/utils/react-props";
import { clearCardMemory } from "@/components/kit/card-memory";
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
  home = true,
}: {
  block: WriteCardBlock;
  home?: boolean;
}) {
  const [edits, setEdits] = useState<WriteCardEdits>({});
  return (
    <WriteCard block={block} edits={edits} onEdit={setEdits} home={home} />
  );
}

const row = (name: string | RegExp) => screen.queryByRole("button", { name });
const open = (part: RegExp) =>
  fireEvent.click(screen.getByRole("button", { name: part }));
const said = (range: string, what = "Burger, Fries") =>
  `${what}, ${range} · Lunch · Today, Estimated from your photo`;

describe("WriteCard as a meal estimate", () => {
  beforeEach(() => clearCardMemory());

  it("arrives as a row: its foods, a range, and that it is from a photo", () => {
    renderComponent(<Harness block={photoCard("a1")} />);
    const all = row(said("About 680 to 930 cal"));
    expect(all?.getAttribute("aria-expanded")).toBe("false");
    // Always in view: the number is a guess.
    expect(screen.getByText(/Estimated from your photo/)).toBeTruthy();
    // The number that goes in the log, which the range doesn't say.
    expect(screen.getByText("Slide to log 800 cal")).toBeTruthy();
    expect(row("Log Burger, Fries, 800 calories")).not.toBeNull();
  });

  it("takes a food out of the range when its chip is tapped", () => {
    renderComponent(<Harness block={photoCard("a2")} />);
    open(/^Burger, Fries/);
    open(/^Foods, 2/);
    expect(screen.getByText("Tap anything that isn't there")).toBeTruthy();
    fireEvent.click(screen.getByLabelText("Fries"));
    expect(row(said("About 450 to 550 cal", "Burger"))).not.toBeNull();
    expect(screen.getByLabelText("Fries, left out")).toBeTruthy();
    expect(screen.getByText("Slide to log 500 cal")).toBeTruthy();
  });

  it("says nothing is selected, and can't log, when every food is out", () => {
    renderComponent(<Harness block={photoCard("a6")} />);
    open(/^Burger, Fries/);
    open(/^Foods/);
    fireEvent.click(screen.getByLabelText("Fries"));
    fireEvent.click(screen.getByLabelText("Burger"));
    expect(screen.getByText("Nothing selected")).toBeTruthy();
    expect(screen.queryByText(/^About/)).toBeNull();
    expect(row("Log Nothing selected, 0 calories")).toBeNull();
    expect(row("Nothing selected to log")?.getAttribute("aria-disabled")).toBe(
      "true",
    );
  });

  it("adds cooking oil to the range", () => {
    renderComponent(<Harness block={photoCard("a3")} />);
    open(/^Burger, Fries/);
    open(/^Oil or butter/);
    fireEvent.click(screen.getByText("A lot"));
    expect(row(said("About 800 to 1,050 cal"))).not.toBeNull();
  });

  it("says how much was eaten in words, and logs that much", () => {
    renderComponent(<Harness block={photoCard("a7")} />);
    open(/^Burger, Fries/);
    open(/^How much, As shown/);
    const slider = screen.getByLabelText("How much you ate");
    for (let i = 0; i < 2; i++) {
      act(() =>
        (reactProps(slider).onAccessibilityAction as (e: object) => void)({
          nativeEvent: { actionName: "increment" },
        }),
      );
    }
    expect(
      (reactProps(slider).accessibilityValue as { text: string }).text,
    ).toBe("One and a half servings");
    expect(screen.getByText("Slide to log 1,200 cal")).toBeTruthy();
  });

  it("can go to another meal", () => {
    renderComponent(<Harness block={photoCard("a8")} />);
    open(/^Burger, Fries/);
    open(/^Meal, Lunch/);
    fireEvent.click(screen.getByText("Dinner"));
    expect(row(/· Dinner · Today/)).not.toBeNull();
  });

  it("folds to a receipt on Just curious, and can still be logged", () => {
    renderComponent(<Harness block={photoCard("a4")} />);
    fireEvent.click(screen.getByText("Just curious"));
    expect(screen.queryByText("Burger, Fries")).toBeNull();
    expect(
      screen.getByText("Estimated, not logged · 680 to 930 cal"),
    ).toBeTruthy();
    fireEvent.click(screen.getByText("Log it after all"));
    expect(screen.getByText("Burger, Fries")).toBeTruthy();
  });

  it("stays today's food card where the estimate is off", () => {
    renderComponent(<Harness block={photoCard("a5")} home={false} />);
    expect(screen.queryByText(/About .* cal/)).toBeNull();
    expect(screen.queryByText("Just curious")).toBeNull();
  });
});
