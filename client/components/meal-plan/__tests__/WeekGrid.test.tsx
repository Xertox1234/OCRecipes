// @vitest-environment jsdom
import React, { useState } from "react";
import { screen, fireEvent, cleanup } from "@testing-library/react";

import type { FamilyProfile } from "@shared/schema";
import type { MealPlanItemWithRelations } from "@shared/types/meal-plan";

import { renderComponent } from "../../../../test/utils/render-component";
import { WeekGrid } from "../WeekGrid";
import {
  CELL_HEIGHT,
  DAY_HEADER_HEIGHT,
  GRID_MAX_FONT_SCALE,
  getCellContentHeight,
  isGridTextCapped,
} from "../WeekGridCell";
import {
  GRID_COLUMN_GAP,
  buildWeekGrid,
  getGridColumnWidth,
  getWeekDates,
} from "../week-grid-utils";

// Counts cell renders through a function every cell calls exactly once per
// render. The real implementation still runs: this is a spy, not a stand-in.
const labelSpy = vi.hoisted(() => ({ calls: 0 }));
vi.mock("../week-grid-utils", async (importActual) => {
  const actual = await importActual<typeof import("../week-grid-utils")>();
  return {
    ...actual,
    getCellAccessibilityLabel: (
      ...args: Parameters<typeof actual.getCellAccessibilityLabel>
    ) => {
      labelSpy.calls += 1;
      return actual.getCellAccessibilityLabel(...args);
    },
  };
});

// The system text size the grid sees; `useWindowDimensions` reports it.
const systemText = vi.hoisted(() => ({ fontScale: 1 }));
vi.mock("react-native", async (importActual) => {
  const actual = await importActual<typeof import("react-native")>();
  return {
    ...actual,
    useWindowDimensions: () => ({
      width: 375,
      height: 812,
      scale: 2,
      fontScale: systemText.fontScale,
    }),
  };
});

vi.mock("@/lib/query-client", () => ({
  resolveImageUrl: (url: string | null | undefined) => url ?? null,
}));

vi.mock("@/components/FallbackImage", () => ({
  FallbackImage: ({ source }: { source?: { uri?: string | null } | null }) => (
    <div data-testid="cell-image" data-uri={source?.uri ?? ""} />
  ),
}));

let nextId = 1;
function makeItem(
  overrides: Record<string, unknown> = {},
): MealPlanItemWithRelations {
  return {
    id: nextId++,
    userId: "user-1",
    recipeId: null,
    scannedItemId: null,
    plannedDate: "2026-11-17",
    mealType: "dinner",
    servings: "1",
    sortOrder: 0,
    createdAt: new Date(),
    recipe: null,
    scannedItem: null,
    ...overrides,
  } as MealPlanItemWithRelations;
}

const today = new Date(2026, 10, 16);
const week = getWeekDates(today);
const items = [
  makeItem({
    sortOrder: 0,
    recipeId: 1,
    recipe: {
      id: 1,
      title: "Tacos",
      caloriesPerServing: "610",
      imageUrl: "https://img/tacos.jpg",
    },
  }),
  makeItem({
    sortOrder: 1,
    recipeId: 2,
    recipe: {
      id: 2,
      title: "Stir fry",
      caloriesPerServing: "540",
      imageUrl: null,
    },
  }),
  makeItem({
    plannedDate: "2026-11-18",
    mealType: "snack",
    scannedItemId: 5,
    scannedItem: { id: 5, productName: "Greek yogurt", calories: "120" },
  }),
];
const days = buildWeekGrid(items, week, today);

describe("WeekGrid family markers", () => {
  const scrollTo = vi.fn();
  beforeAll(() => {
    Element.prototype.scrollTo = scrollTo as typeof Element.prototype.scrollTo;
  });
  afterEach(() => cleanup());

  const ivy = {
    id: 7,
    name: "Ivy",
    allergies: [{ name: "peanuts", severity: "severe" }],
  } as unknown as FamilyProfile;
  const recipeWith = (title: string, allergens: unknown[]) => ({
    id: 1,
    title,
    caloriesPerServing: "300",
    imageUrl: null,
    allergens,
  });
  const familyItems = [
    makeItem({
      audience: "shared",
      recipeId: 1,
      recipe: recipeWith("Tacos", []),
    }),
    makeItem({
      plannedDate: "2026-11-18",
      mealType: "lunch",
      audience: "profile",
      familyProfileId: 7,
      recipeId: 2,
      recipe: recipeWith("Satay", [
        { id: "peanuts", viaDerived: false, possible: false },
      ]),
    }),
    makeItem({
      plannedDate: "2026-11-19",
      mealType: "lunch",
      audience: "self",
      recipeId: 3,
      recipe: recipeWith("Soup", []),
    }),
  ];

  function renderFamilyGrid(withFamily: boolean) {
    const familyDays = buildWeekGrid(
      familyItems,
      week,
      today,
      withFamily ? { profiles: [ivy], userAllergies: [] } : undefined,
    );
    return renderComponent(
      <WeekGrid days={familyDays} onAddPress={vi.fn()} onDayPress={vi.fn()} />,
    );
  }

  it("shows a group badge for a shared meal and the initial for a profile's", () => {
    renderFamilyGrid(true);
    const badges = screen.getAllByTestId("cell-audience-badge");
    expect(badges).toHaveLength(2);
    expect(screen.getByText("I")).toBeDefined();
  });

  it("hides the badge from the accessibility tree", () => {
    renderFamilyGrid(true);
    for (const el of screen.getAllByTestId("cell-audience-badge")) {
      expect(el.getAttribute("aria-hidden")).toBe("true");
    }
  });

  it("draws no badge without a family", () => {
    renderFamilyGrid(false);
    expect(screen.queryAllByTestId("cell-audience-badge")).toHaveLength(0);
  });

  it("draws no allergen warning mark on a cell, family or not", () => {
    for (const withFamily of [true, false]) {
      const { container } = renderFamilyGrid(withFamily);
      expect(screen.queryAllByTestId("cell-allergen-warning")).toHaveLength(0);
      expect(
        container.querySelectorAll('[data-icon="alert-triangle"]'),
      ).toHaveLength(0);
      cleanup();
    }
  });

  it("carries the audience and the warning in the cell's own label", () => {
    renderFamilyGrid(true);
    expect(
      screen.getByLabelText(
        "Tuesday dinner, Tacos, 300 calories, for everyone",
      ),
    ).toBeDefined();
    expect(
      screen.getByLabelText(
        "Wednesday lunch, Satay, 300 calories, for Ivy, allergen warning",
      ),
    ).toBeDefined();
    expect(
      screen.getByLabelText("Thursday lunch, Soup, 300 calories"),
    ).toBeDefined();
  });

  // 92 (was 100) and a 48 header (was 52), so the per-day kcal row clears the
  // tab bar on a phone without scrolling (critique F4, 2026-12-13). The text
  // still fits at the cap: see "still fits a cell's text" below.
  it("pins the cell's height and text allowance", () => {
    expect(CELL_HEIGHT).toBe(92);
    expect(DAY_HEADER_HEIGHT).toBe(48);
    expect(GRID_MAX_FONT_SCALE).toBe(1.2);
    // Three 14pt title lines, then the "+1" line at 11pt (the iOS floor) on 14.
    expect(getCellContentHeight(1, false)).toBe(5 + (3 * 14 + 14) + 6);
  });
});

describe("WeekGrid", () => {
  const onAddPress = vi.fn();
  const onDayPress = vi.fn();

  // The ScrollView double is a plain div, which jsdom gives no scrollTo.
  const scrollTo = vi.fn();
  beforeAll(() => {
    Element.prototype.scrollTo = scrollTo as typeof Element.prototype.scrollTo;
  });

  beforeEach(() => {
    vi.clearAllMocks();
    labelSpy.calls = 0;
    systemText.fontScale = 1;
  });

  afterEach(() => cleanup());

  function renderGrid() {
    return renderComponent(
      <WeekGrid days={days} onAddPress={onAddPress} onDayPress={onDayPress} />,
    );
  }

  it("an empty cell asks to add a meal for its own day and meal", () => {
    renderGrid();
    fireEvent.click(screen.getByLabelText("Tuesday lunch, empty, add a meal"));
    expect(onAddPress).toHaveBeenCalledTimes(1);
    expect(onAddPress).toHaveBeenCalledWith("2026-11-17", "lunch");
    expect(onDayPress).not.toHaveBeenCalled();
  });

  it("a filled cell opens its day", () => {
    renderGrid();
    fireEvent.click(
      screen.getByLabelText("Tuesday dinner, Tacos and 1 more, 1,150 calories"),
    );
    expect(onDayPress).toHaveBeenCalledTimes(1);
    expect(onDayPress).toHaveBeenCalledWith("2026-11-17");
    expect(onAddPress).not.toHaveBeenCalled();
  });

  it("a day header opens its day", () => {
    renderGrid();
    fireEvent.click(
      screen.getByLabelText("Tuesday November 17, 1,150 calories planned"),
    );
    expect(onDayPress).toHaveBeenCalledWith("2026-11-17");
  });

  it("marks each day header with a chevron after the date, as a tap cue", () => {
    renderGrid();
    const header = screen.getByLabelText(
      "Tuesday November 17, 1,150 calories planned",
    );
    expect(header.textContent).toBe("TUE17chevron-right");
  });

  it("opens scrolled to today's column", () => {
    renderGrid();
    // Today is the second column (Monday); one column plus its gap.
    const stride = getGridColumnWidth(375) + GRID_COLUMN_GAP;
    expect(scrollTo).toHaveBeenCalledWith({ x: stride, animated: false });
  });

  it("names today in its header", () => {
    renderGrid();
    expect(
      screen.getByLabelText("Today, Monday November 16, 0 calories planned"),
    ).toBeDefined();
  });

  it("renders 28 cells and 7 day headers, all buttons", () => {
    renderGrid();
    expect(screen.getAllByRole("button")).toHaveLength(35);
  });

  it("shows the extra count on a slot with several items, and nowhere else", () => {
    renderGrid();
    expect(screen.getByText("+1")).toBeDefined();
    expect(screen.queryAllByText(/^\+\d/)).toHaveLength(1);
  });

  it("shows no calorie number inside a cell; the day total keeps it", () => {
    renderGrid();
    expect(screen.queryByText(/1,150 ·/)).toBeNull();
    // Each number appears once: as that day's total under the column.
    expect(screen.getAllByText("1,150")).toHaveLength(1);
    expect(screen.getAllByText("120")).toHaveLength(1);
  });

  it("sets the title on an overlay over the picture, and only where there is a picture", () => {
    renderGrid();
    const overlays = screen.getAllByTestId("cell-title-overlay");
    expect(overlays).toHaveLength(1);
    expect(overlays[0].textContent).toContain("Tacos");
    // A slot without a picture keeps its title on the plain cell.
    expect(screen.getByText("Greek yogurt")).toBeDefined();
  });

  it("shows the first item's recipe image, and none for a slot without one", () => {
    renderGrid();
    const images = screen.getAllByTestId("cell-image");
    expect(images).toHaveLength(1);
    expect(images[0].getAttribute("data-uri")).toBe("https://img/tacos.jpg");
  });

  it("shows each day's planned calories under its column", () => {
    renderGrid();
    // Tuesday's total.
    expect(screen.getByText("1,150")).toBeDefined();
  });

  it("keeps every target at least 44pt on both axes, down to a 320pt screen", () => {
    expect(CELL_HEIGHT).toBeGreaterThanOrEqual(44);
    expect(DAY_HEADER_HEIGHT).toBeGreaterThanOrEqual(44);
    expect(getGridColumnWidth(320)).toBeGreaterThanOrEqual(44);
    expect(getGridColumnWidth(402)).toBeGreaterThan(getGridColumnWidth(320));
  });

  describe("with a larger system text size", () => {
    it("caps text scaling on every piece of grid text, since the cells cannot grow", () => {
      systemText.fontScale = 1.6;
      const { container } = renderGrid();
      // The icon double also renders a span (its glyph name); icons are a
      // fixed size and are not text.
      const texts = Array.from(container.querySelectorAll("span")).filter(
        (el) => el.textContent !== "plus" && el.textContent !== "chevron-right",
      );
      // Row labels, day headers, cell text and day totals (29 in this
      // fixture; the floor only proves the filter did not empty the list).
      expect(texts.length).toBeGreaterThanOrEqual(25);
      // The large-text hint sits outside the grid and scales in full.
      const uncapped = texts.filter(
        (el) =>
          !el.closest('[data-testid="week-grid-large-text-hint"]') &&
          el.getAttribute("maxfontsizemultiplier") !==
            String(GRID_MAX_FONT_SCALE),
      );
      expect(uncapped.map((el) => el.textContent)).toEqual([]);
    });

    it("says the grid text is capped only once the system size passes the cap", () => {
      expect(isGridTextCapped(undefined)).toBe(false);
      expect(isGridTextCapped(1)).toBe(false);
      expect(isGridTextCapped(GRID_MAX_FONT_SCALE)).toBe(false);
      expect(isGridTextCapped(GRID_MAX_FONT_SCALE + 0.1)).toBe(true);
    });

    it("tells a sighted large-text user that tapping a day shows the full text", () => {
      systemText.fontScale = 1.6;
      renderGrid();
      const hint = screen.getByTestId("week-grid-large-text-hint");
      expect(hint.textContent).toMatch(/tap a day/i);
      expect(hint.textContent).toMatch(/full/i);
    });

    it("shows no hint at a normal or exactly-capped text size", () => {
      systemText.fontScale = GRID_MAX_FONT_SCALE;
      renderGrid();
      expect(screen.queryByTestId("week-grid-large-text-hint")).toBeNull();
    });

    it("keeps the hint out of the screen-reader tree, where full labels already exist", () => {
      systemText.fontScale = 1.6;
      renderGrid();
      const hint = screen.getByTestId("week-grid-large-text-hint");
      expect(hint.getAttribute("aria-hidden")).toBe("true");
    });

    it("still fits a cell's text inside the cell at the cap, with and without an image", () => {
      expect(
        getCellContentHeight(GRID_MAX_FONT_SCALE, true),
      ).toBeLessThanOrEqual(CELL_HEIGHT);
      expect(
        getCellContentHeight(GRID_MAX_FONT_SCALE, false),
      ).toBeLessThanOrEqual(CELL_HEIGHT);
      // And the cap is a real allowance, not a ban on scaling.
      expect(GRID_MAX_FONT_SCALE).toBeGreaterThan(1);
    });
  });

  it("does not re-render its cells when the parent re-renders with the same days and handlers", () => {
    function Harness() {
      const [count, setCount] = useState(0);
      return (
        <>
          <button onClick={() => setCount((c) => c + 1)}>bump {count}</button>
          <WeekGrid
            days={days}
            onAddPress={onAddPress}
            onDayPress={onDayPress}
          />
        </>
      );
    }
    renderComponent(<Harness />);
    expect(labelSpy.calls).toBe(28);
    fireEvent.click(screen.getByText("bump 0"));
    // Proof the parent really re-rendered.
    expect(screen.getByText("bump 1")).toBeDefined();
    expect(labelSpy.calls).toBe(28);
  });
});
