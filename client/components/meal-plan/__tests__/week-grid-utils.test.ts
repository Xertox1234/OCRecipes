import { beforeEach, describe, expect, it } from "vitest";

import {
  GRID_COLUMN_GAP,
  SLOTS_PER_WEEK,
  buildWeekGrid,
  getGridColumnWidth,
  getInitialScrollOffset,
  getWeekDates,
} from "../week-grid-utils";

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
  // The furthest the grid can scroll: the last column flush with the right gutter.
  let maxOffset: number;
  beforeEach(() => {
    stride = getGridColumnWidth(WINDOW) + GRID_COLUMN_GAP;
    maxOffset = getInitialScrollOffset(
      weekWith(new Date(2026, 10, 21)),
      WINDOW,
    );
  });

  it("can scroll exactly as far as the content overflows the space beside the labels", () => {
    // 7 columns of 96 + 6 gaps of 6 + 16 end padding = 724; 402 - 76 = 326.
    expect(getGridColumnWidth(WINDOW)).toBe(96);
    expect(maxOffset).toBe(724 - 326);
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
    // Unclamped these would be 4, 5 and 6 strides: further than the content.
    expect(maxOffset).toBeLessThan(4 * stride);
    expect(maxOffset).toBeGreaterThan(3 * stride);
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
});
