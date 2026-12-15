import { describe, it, expect } from "vitest";
import { formatGroceryAmount } from "@shared/lib/grocery-amount";
import {
  GROCERY_AMOUNT_CHOICES,
  parseGroceryAmountText,
  spokenGroceryAmount,
} from "../grocery-amount-utils";

describe("GROCERY_AMOUNT_CHOICES", () => {
  it("offers counts 1–6, common packs and common sizes, in that order", () => {
    expect(
      GROCERY_AMOUNT_CHOICES.map((section) => ({
        title: section.title,
        labels: section.choices.map((c) => formatGroceryAmount(c)),
      })),
    ).toEqual([
      { title: "How many", labels: ["1", "2", "3", "4", "5", "6"] },
      {
        title: "Packs",
        labels: ["1 jar", "1 bottle", "1 can", "1 pack", "1 bag", "1 box"],
      },
      {
        title: "Sizes",
        labels: ["250 g", "500 g", "1 kg", "500 ml", "1 L", "2 L"],
      },
    ]);
  });
});

describe("parseGroceryAmountText", () => {
  it("reads an amount on its own, the way the add box would", () => {
    expect(parseGroceryAmountText("1 jar")).toEqual({
      quantity: 1,
      unit: "jar",
      count: 1,
    });
    expect(parseGroceryAmountText("500g x2")).toEqual({
      quantity: 500,
      unit: "g",
      count: 2,
    });
    expect(parseGroceryAmountText("2 x 500g")).toEqual({
      quantity: 500,
      unit: "g",
      count: 2,
    });
    expect(parseGroceryAmountText("half a kilo")).toEqual({
      quantity: 0.5,
      unit: "kg",
      count: 1,
    });
    expect(parseGroceryAmountText(" 3 ")).toEqual({
      quantity: 3,
      unit: null,
      count: 1,
    });
  });

  it("is null for text that holds no amount", () => {
    expect(parseGroceryAmountText("banana")).toBeNull();
    expect(parseGroceryAmountText("   ")).toBeNull();
  });
});

describe("spokenGroceryAmount", () => {
  it("says the multiplication sign as a word", () => {
    expect(
      spokenGroceryAmount({ quantity: "500.00", unit: "g", count: 2 }),
    ).toBe("2 times 500 g");
    expect(spokenGroceryAmount({ quantity: "3", unit: "can", count: 1 })).toBe(
      "3 cans",
    );
    expect(spokenGroceryAmount({ quantity: null, unit: null })).toBeNull();
  });
});
