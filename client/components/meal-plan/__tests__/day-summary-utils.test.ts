import { describe, expect, it } from "vitest";

import {
  getCalorieProgress,
  getCalorieSummaryNote,
} from "../day-summary-utils";

describe("getCalorieSummaryNote", () => {
  it("says how much of the goal is left", () => {
    expect(getCalorieSummaryNote(1560, 1949)).toBe("389 left");
  });

  it("groups thousands", () => {
    expect(getCalorieSummaryNote(0, 2000)).toBe("2,000 left");
  });

  it("says the goal is reached at the goal exactly", () => {
    expect(getCalorieSummaryNote(2000, 2000)).toBe("Goal reached");
  });

  it("says how far over, without judging", () => {
    expect(getCalorieSummaryNote(2120, 2000)).toBe("120 over");
  });

  it("says nothing without a goal", () => {
    expect(getCalorieSummaryNote(500, 0)).toBeNull();
  });
});

describe("getCalorieProgress", () => {
  it("is the share of the goal eaten", () => {
    expect(getCalorieProgress(500, 2000)).toBe(0.25);
  });

  it("stops at a full bar past the goal", () => {
    expect(getCalorieProgress(2500, 2000)).toBe(1);
  });

  it("is empty without a goal", () => {
    expect(getCalorieProgress(500, 0)).toBe(0);
  });
});
