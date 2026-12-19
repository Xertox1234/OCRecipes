import { describe, expect, it } from "vitest";
import {
  COOKING_OIL,
  PORTION_STEPS,
  itemSpread,
  mealEstimateRange,
} from "../meal-estimate";
import type { FoodCardPayload } from "../../schemas/coach-write-cards";

const payload: FoodCardPayload = {
  items: [
    {
      name: "Burger",
      unitLabel: "1 burger (250 g)",
      perUnit: { calories: 500, protein: 25, carbs: 40, fat: 25 },
      count: 1,
      source: "lookup",
      confidence: 1,
    },
    {
      name: "Fries",
      unitLabel: "1 portion (120 g)",
      perUnit: { calories: 300, protein: 4, carbs: 40, fat: 15 },
      count: 1,
      source: "lookup",
      confidence: 0.5,
    },
  ],
  mealType: "lunch",
  day: "today",
  fromPhoto: true,
};

describe("itemSpread", () => {
  it("is narrow when the model is sure and wider when it is not", () => {
    expect(itemSpread(1)).toBeCloseTo(0.1);
    expect(itemSpread(0.5)).toBeCloseTo(0.25);
    expect(itemSpread(0)).toBeCloseTo(0.4);
  });

  it("uses a middle spread when no confidence came with the item", () => {
    expect(itemSpread(undefined)).toBeCloseTo(0.25);
  });
});

describe("mealEstimateRange", () => {
  it("is zero when every food is switched off, whatever the oil answer", () => {
    // foodTotal is 0 here and the save refuses: the range must agree.
    const counts = payload.items.map(() => 0);
    expect(mealEstimateRange(payload, { counts, cookingOil: "lot" })).toEqual({
      low: 0,
      high: 0,
    });
  });

  it("adds each item's own spread around its calories", () => {
    // Burger 450-550, fries 225-375.
    expect(mealEstimateRange(payload, {})).toEqual({ low: 680, high: 930 });
  });

  it("scales the whole meal by the portion", () => {
    expect(mealEstimateRange(payload, { portion: 0.5 })).toEqual({
      low: 340,
      high: 460,
    });
  });

  it("adds the cooking oil as a fixed amount", () => {
    const lot = COOKING_OIL.lot.servings * COOKING_OIL.perTeaspoon.calories;
    expect(mealEstimateRange(payload, { cookingOil: "lot" })).toEqual({
      low: 680 + lot,
      high: 930 + lot,
    });
  });

  it("leaves out items counted zero", () => {
    expect(mealEstimateRange(payload, { counts: [0, 1] })).toEqual({
      low: 230,
      high: 380,
    });
  });
});

describe("PORTION_STEPS", () => {
  it("runs from half to double in quarters", () => {
    expect(PORTION_STEPS).toEqual([0.5, 0.75, 1, 1.25, 1.5, 1.75, 2]);
  });
});
