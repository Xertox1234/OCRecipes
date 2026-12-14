import { describe, it, expect } from "vitest";
import {
  calorieProgress,
  formatCalorieAmount,
  progressTrackOpacity,
} from "../daily-summary-utils";

describe("calorieProgress", () => {
  it("is the eaten share of the goal", () => {
    expect(calorieProgress(500, 2000)).toBe(0.25);
  });

  it("stops at a full bar when the goal is passed", () => {
    expect(calorieProgress(2600, 2000)).toBe(1);
  });

  it("is empty for a missing or zero goal, never NaN", () => {
    expect(calorieProgress(300, 0)).toBe(0);
    expect(calorieProgress(0, 0)).toBe(0);
  });

  it("never goes below empty", () => {
    expect(calorieProgress(-50, 2000)).toBe(0);
  });
});

describe("formatCalorieAmount", () => {
  it("rounds and groups both numbers", () => {
    expect(formatCalorieAmount(1234.6, 1949.2)).toBe("1,235 of 1,949 kcal");
  });
});

describe("progressTrackOpacity", () => {
  it("is a stronger wash on dark, where a faint one disappears", () => {
    expect(progressTrackOpacity(true)).toBeGreaterThan(
      progressTrackOpacity(false),
    );
  });

  it("stays a light wash in both modes", () => {
    expect(progressTrackOpacity(false)).toBeLessThanOrEqual(0.12);
    expect(progressTrackOpacity(true)).toBeLessThanOrEqual(0.2);
  });
});
