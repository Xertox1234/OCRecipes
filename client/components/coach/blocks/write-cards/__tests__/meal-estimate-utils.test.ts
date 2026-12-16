import { describe, expect, it } from "vitest";
import type {
  FoodCardPayload,
  WriteCardBlock,
} from "@shared/schemas/coach-write-cards";
import {
  curiousReceipt,
  isMealEstimateCard,
  portionText,
  rangeText,
  toggleFood,
} from "../meal-estimate-utils";

const payload: FoodCardPayload = {
  items: [
    {
      name: "Burger",
      unitLabel: "1 burger",
      perUnit: { calories: 500, protein: 25, carbs: 40, fat: 25 },
      count: 1,
      source: "lookup",
    },
    {
      name: "Fries",
      unitLabel: "1 portion",
      perUnit: { calories: 300, protein: 4, carbs: 40, fat: 15 },
      count: 2,
      source: "lookup",
    },
  ],
  mealType: "lunch",
  day: "today",
  fromPhoto: true,
};

const block = (p: FoodCardPayload) =>
  ({
    type: "write_card",
    kind: "food",
    cardId: "c",
    status: "live",
    payload: p,
  }) as WriteCardBlock;

describe("isMealEstimateCard", () => {
  it("is a food card read from a meal photo", () => {
    expect(isMealEstimateCard(block(payload))).toBe(true);
    const { fromPhoto: _, ...typed } = payload;
    expect(isMealEstimateCard(block(typed))).toBe(false);
  });
});

describe("rangeText", () => {
  it("shows a range with a dash and reads it with 'to'", () => {
    expect(rangeText({ low: 680, high: 930 })).toEqual({
      text: "680–930 kcal",
      spoken: "680 to 930 calories",
    });
  });
});

describe("toggleFood", () => {
  it("takes a food out, then puts back its own count", () => {
    const out = toggleFood(payload, {}, 1);
    expect(out).toEqual([1, 0]);
    expect(toggleFood(payload, { counts: out }, 1)).toEqual([1, 2]);
  });
});

describe("portionText", () => {
  it("names the common portions in words", () => {
    expect(portionText(0.5)).toBe("Half");
    expect(portionText(1)).toBe("As shown");
    expect(portionText(2)).toBe("Double");
    expect(portionText(1.25)).toBe("1.25×");
  });
});

describe("curiousReceipt", () => {
  it("says the estimate was not logged", () => {
    expect(curiousReceipt({ low: 680, high: 930 })).toEqual({
      action: "Estimated, not logged",
      detail: "680–930 kcal",
      spokenDetail: "680 to 930 calories",
    });
  });
});
