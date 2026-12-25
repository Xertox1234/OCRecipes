import { beforeEach, describe, expect, it } from "vitest";

import {
  GRID_COLUMN_GAP,
  GRID_LABEL_COLUMN_WIDTH,
  GRID_WIDE_MIN_WIDTH,
  SLOTS_PER_WEEK,
  buildWeekGrid,
  getGridColumnWidth,
  getGridLayout,
  getInitialScrollOffset,
  getWeekDates,
  getWeekTitle,
  getWeekTitleLabel,
} from "../week-grid-utils";
import { MAX_CONTENT_WIDTH } from "@/constants/theme";

// The grid's own logic is tested where it lives, in
// shared/lib/meal-plan/__tests__/grid.test.ts. This file covers what stays on
// the phone: the week's slot total and the column layout.

// Monday 16 November 2026; its week runs Sunday 15 to Saturday 21.
const today = new Date(2026, 10, 16);

describe("SLOTS_PER_WEEK", () => {
  it("is seven days of four meals", () => {
    expect(SLOTS_PER_WEEK).toBe(28);
  });
});

describe("getInitialScrollOffset", () => {
  const WINDOW = 402; // iPhone 17 Pro
  const weekWith = (todayDate: Date) =>
    buildWeekGrid([], getWeekDates(todayDate), todayDate);
  let stride: number;
  // The furthest the grid can scroll: a whole column flush with the labels.
  let maxOffset: number;
  beforeEach(() => {
    stride = getGridColumnWidth(WINDOW) + GRID_COLUMN_GAP;
    maxOffset = getInitialScrollOffset(
      weekWith(new Date(2026, 10, 21)),
      WINDOW,
    );
  });

  it("can scroll exactly as far as the content overflows the space beside the labels", () => {
    // 7 columns of 96 + 6 gaps of 6 + 26 end padding = 734; 402 - 76 = 326.
    expect(getGridColumnWidth(WINDOW)).toBe(96);
    expect(maxOffset).toBe(734 - 326);
  });

  it("ends on a whole column, so no sliver of a day sits beside the labels", () => {
    // Four strides: Thursday is the first column, flush with the labels.
    expect(maxOffset).toBe(4 * stride);
  });

  it("puts today's column first early in the week", () => {
    expect(
      getInitialScrollOffset(weekWith(new Date(2026, 10, 15)), WINDOW),
    ).toBe(0);
    expect(
      getInitialScrollOffset(weekWith(new Date(2026, 10, 16)), WINDOW),
    ).toBe(stride);
    expect(
      getInitialScrollOffset(weekWith(new Date(2026, 10, 17)), WINDOW),
    ).toBe(2 * stride);
  });

  it("never asks to scroll past the end, Thursday to Saturday", () => {
    // Unclamped Friday and Saturday would be 5 and 6 strides: past the end.
    for (const day of [19, 20, 21]) {
      expect(
        getInitialScrollOffset(weekWith(new Date(2026, 10, day)), WINDOW),
      ).toBe(maxOffset);
    }
  });

  it("opens at the start for a week that does not contain today", () => {
    const otherWeek = buildWeekGrid(
      [],
      getWeekDates(new Date(2026, 10, 24)),
      today,
    );
    expect(getInitialScrollOffset(otherWeek, WINDOW)).toBe(0);
  });

  it("stays between the start and the end on every screen width and weekday", () => {
    for (const width of [320, 375, 402, 430, 768]) {
      const widthStride = getGridColumnWidth(width) + GRID_COLUMN_GAP;
      const widthMax = getInitialScrollOffset(
        weekWith(new Date(2026, 10, 21)),
        width,
      );
      for (let day = 15; day <= 21; day++) {
        const offset = getInitialScrollOffset(
          weekWith(new Date(2026, 10, day)),
          width,
        );
        expect(offset).toBeGreaterThanOrEqual(0);
        expect(offset).toBeLessThanOrEqual(widthMax);
        expect(offset).toBeLessThanOrEqual((day - 15) * widthStride);
      }
    }
  });

  it("opens on a whole column with today fully in view, on every width and weekday", () => {
    for (const width of [320, 375, 402, 430, 507, MAX_CONTENT_WIDTH]) {
      const layout = getGridLayout(width);
      for (let day = 15; day <= 21; day++) {
        const offset = getInitialScrollOffset(
          weekWith(new Date(2026, 10, day)),
          width,
        );
        expect(offset % layout.stride).toBe(0);
        const firstVisible = offset / layout.stride;
        const todayIndex = day - 15;
        expect(todayIndex).toBeGreaterThanOrEqual(firstVisible);
        expect(todayIndex).toBeLessThan(firstVisible + layout.visibleColumns);
      }
    }
  });
});

describe("getGridLayout", () => {
  it("keeps the phone at three columns and a peek", () => {
    expect(getGridLayout(402)).toEqual({
      visibleColumns: 3,
      columnWidth: 96,
      stride: 102,
      endPadding: 26,
    });
    expect(getGridLayout(GRID_WIDE_MIN_WIDTH - 1).visibleColumns).toBe(3);
  });

  it("shows four columns in the tablet's content column", () => {
    // (560 - 76 - 20 - 4 × 6) / 4 = 110. Read from the cap itself: a cap below
    // the threshold would leave this layout unreachable.
    expect(getGridLayout(MAX_CONTENT_WIDTH).visibleColumns).toBe(4);
    expect(getGridLayout(GRID_WIDE_MIN_WIDTH).visibleColumns).toBe(4);
    expect(getGridColumnWidth(MAX_CONTENT_WIDTH)).toBe(110);
  });

  it("sizes the content so its scroll end is a whole number of columns", () => {
    for (const width of [320, 375, 402, 430, 507, MAX_CONTENT_WIDTH]) {
      const { columnWidth, stride, endPadding, visibleColumns } =
        getGridLayout(width);
      const content = 7 * columnWidth + 6 * GRID_COLUMN_GAP + endPadding;
      const viewport = width - GRID_LABEL_COLUMN_WIDTH;
      expect(content - viewport).toBe((7 - visibleColumns) * stride);
      // Never tighter than the screen's own right gutter.
      expect(endPadding).toBeGreaterThanOrEqual(16);
    }
  });
});

describe("getWeekTitle", () => {
  it("names the month when the whole week is in it", () => {
    expect(getWeekTitle(getWeekDates(new Date(2026, 10, 16)))).toBe(
      "November 2026",
    );
  });

  it("names both months when the week crosses into the next", () => {
    // Sunday 29 November to Saturday 5 December 2026.
    expect(getWeekTitle(getWeekDates(new Date(2026, 11, 1)))).toBe(
      "Nov – Dec 2026",
    );
  });

  it("names both years when the week crosses New Year", () => {
    // Sunday 27 December 2026 to Saturday 2 January 2027.
    expect(getWeekTitle(getWeekDates(new Date(2026, 11, 30)))).toBe(
      "Dec 2026 – Jan 2027",
    );
  });

  it("gives screen readers the months in full, with no dash to read out", () => {
    expect(getWeekTitleLabel(getWeekDates(new Date(2026, 10, 16)))).toBe(
      "November 2026",
    );
    expect(getWeekTitleLabel(getWeekDates(new Date(2026, 11, 1)))).toBe(
      "November to December 2026",
    );
    expect(getWeekTitleLabel(getWeekDates(new Date(2026, 11, 30)))).toBe(
      "December 2026 to January 2027",
    );
  });
});
