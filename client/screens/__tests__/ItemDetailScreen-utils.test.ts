import { describe, it, expect } from "vitest";
import {
  toGrams,
  getMacroSplit,
  getOtherNutrients,
  getDailyGoalShare,
} from "../ItemDetailScreen-utils";

describe("toGrams", () => {
  it("parses a numeric string", () => {
    expect(toGrams("12.5")).toBe(12.5);
  });
  it("treats missing, empty, non-numeric and negative values as 0", () => {
    expect(toGrams(undefined)).toBe(0);
    expect(toGrams(null)).toBe(0);
    expect(toGrams("")).toBe(0);
    expect(toGrams("abc")).toBe(0);
    expect(toGrams("-3")).toBe(0);
  });
});

describe("getMacroSplit", () => {
  it("returns protein, carbs and fat in order with a total", () => {
    const split = getMacroSplit({ protein: "32", carbs: "41", fat: "25" });
    expect(split.macros.map((m) => m.label)).toEqual([
      "Protein",
      "Carbs",
      "Fat",
    ]);
    expect(split.macros.map((m) => m.grams)).toEqual([32, 41, 25]);
    expect(split.total).toBe(98);
  });
  it("marks a missing macro as unknown, not zero grams", () => {
    const split = getMacroSplit({ protein: "10", carbs: null, fat: "0" });
    expect(split.macros[1]).toMatchObject({ known: false, grams: 0 });
    expect(split.macros[2]).toMatchObject({ known: true, grams: 0 });
    expect(split.total).toBe(10);
  });
  it("gives each macro a spoken label", () => {
    const split = getMacroSplit({ protein: "12.4", carbs: null, fat: "3" });
    expect(split.macros[0].a11yLabel).toBe("Protein, 12 grams");
    expect(split.macros[1].a11yLabel).toBe("Carbs, unknown");
  });
});

describe("getOtherNutrients", () => {
  it("keeps only fiber, sugar and sodium that have a value", () => {
    expect(
      getOtherNutrients({ fiber: "3", sugar: null, sodium: "1150" }),
    ).toEqual([
      { label: "Fiber", value: "3", unit: "g" },
      { label: "Sodium", value: "1150", unit: "mg" },
    ]);
  });
});

describe("getDailyGoalShare", () => {
  it("states the item's share of the daily calorie goal", () => {
    expect(getDailyGoalShare("320", 2000)).toEqual({
      percent: 16,
      text: "16% of your 2,000 kcal daily goal",
    });
  });

  it("rounds, and never says 0% for a small item", () => {
    expect(getDailyGoalShare("149.6", 2000)?.percent).toBe(7);
    expect(getDailyGoalShare("4", 2000)?.text).toBe(
      "Under 1% of your 2,000 kcal daily goal",
    );
  });

  it("states more than the whole goal plainly, without a warning", () => {
    expect(getDailyGoalShare("2600", 2000)?.text).toBe(
      "130% of your 2,000 kcal daily goal",
    );
  });

  it("is omitted with no calories or no goal", () => {
    expect(getDailyGoalShare(null, 2000)).toBeNull();
    expect(getDailyGoalShare("0", 2000)).toBeNull();
    expect(getDailyGoalShare("320", 0)).toBeNull();
    expect(getDailyGoalShare("320", undefined)).toBeNull();
  });
});
