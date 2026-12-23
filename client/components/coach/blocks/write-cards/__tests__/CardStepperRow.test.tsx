// @vitest-environment jsdom
import React from "react";
import { screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderComponent } from "../../../../../../test/utils/render-component";
import { FoodWriteCard } from "../FoodWriteCard";
import { GoalsWriteCard } from "../GoalsWriteCard";

const device = vi.hoisted(() => ({ fontScale: 1 }));
vi.mock("react-native", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-native")>()),
  useWindowDimensions: () => ({
    width: 393,
    height: 852,
    scale: 3,
    fontScale: device.fontScale,
  }),
}));
vi.mock("@/lib/query-client", () => ({ apiRequest: vi.fn() }));
vi.mock("@/hooks/useHaptics", () => ({
  useHaptics: () => ({ selection: vi.fn(), impact: vi.fn() }),
}));

const goals = (
  <GoalsWriteCard
    payload={{ rows: [{ key: "protein", current: null, proposed: 120 }] }}
    edits={{}}
    onEdit={vi.fn()}
  />
);
const food = (
  <FoodWriteCard
    payload={{
      items: [
        {
          name: "Large eggs",
          unitLabel: "egg",
          perUnit: { calories: 72, protein: 6, carbs: 0, fat: 5 },
          count: 2,
          source: "lookup",
        },
      ],
      mealType: "breakfast",
      day: "today",
    }}
    edits={{}}
    onEdit={vi.fn()}
  />
);

/** How the row lays out its words and its counter. */
const direction = (name: string) => {
  const row = screen.getByText(name).parentElement?.parentElement;
  if (!row) throw new Error("No row");
  return getComputedStyle(row).flexDirection;
};

describe("a card row with a counter", () => {
  beforeEach(() => {
    device.fontScale = 1;
  });

  it.each([
    ["Protein", goals],
    ["Large eggs", food],
  ])("puts the counter beside %s, and under it in large text", (name, card) => {
    const { unmount } = renderComponent(card);
    expect(direction(name)).toBe("row");
    unmount();
    device.fontScale = 2;
    renderComponent(card);
    expect(direction(name)).toBe("column");
  });
});
