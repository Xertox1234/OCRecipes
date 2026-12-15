import { describe, it, expect } from "vitest";
import {
  getMacroBarState,
  getRemainingCaloriesText,
} from "../DailyNutritionDetailScreen-utils";

describe("getMacroBarState", () => {
  it("shows progress and current / goal under the goal", () => {
    const s = getMacroBarState("Protein", 60, 120);
    expect(s.progress).toBe(0.5);
    expect(s.overBy).toBe(0);
    expect(s.valueText).toBe("60g / 120g");
    expect(s.a11yLabel).toBe("Protein: 60 grams of 120 gram goal");
  });

  it("fills the bar and says how far over when past the goal", () => {
    const s = getMacroBarState("Fat", 75.4, 70);
    expect(s.progress).toBe(1);
    expect(s.overBy).toBe(5);
    expect(s.valueText).toBe("75g / 70g · 5g over");
    expect(s.a11yLabel).toBe("Fat: 75 grams of 70 gram goal, 5 grams over");
  });

  it("is not over when exactly at the goal", () => {
    const s = getMacroBarState("Carbs", 200, 200);
    expect(s.progress).toBe(1);
    expect(s.overBy).toBe(0);
    expect(s.valueText).toBe("200g / 200g");
  });

  it("does not flag an overshoot that rounds to zero", () => {
    const s = getMacroBarState("Fat", 70.3, 70);
    expect(s.overBy).toBe(0);
    expect(s.valueText).toBe("70g / 70g");
  });

  it("handles a missing goal", () => {
    const s = getMacroBarState("Carbs", 42.6, 0);
    expect(s.progress).toBe(0);
    expect(s.overBy).toBe(0);
    expect(s.valueText).toBe("No goal set");
    expect(s.a11yLabel).toBe("Carbs: 43 grams, no goal set");
  });
});

describe("getRemainingCaloriesText", () => {
  it("says remaining under the goal", () => {
    expect(getRemainingCaloriesText(1250)).toBe("1,250 calories remaining");
  });

  it("says over instead of a negative remaining", () => {
    expect(getRemainingCaloriesText(-120)).toBe("120 calories over");
  });

  it("says goal reached at zero", () => {
    expect(getRemainingCaloriesText(0)).toBe("Calorie goal reached");
  });

  it("rounds fractional values", () => {
    expect(getRemainingCaloriesText(-0.4)).toBe("Calorie goal reached");
    expect(getRemainingCaloriesText(99.6)).toBe("100 calories remaining");
  });
});
