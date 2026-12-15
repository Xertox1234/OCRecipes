import { describe, it, expect } from "vitest";
import {
  formatGroceryAmount,
  groceryAmountGrows,
  groceryTotalAsString,
  groceryTotalQuantity,
  stepGroceryAmount,
} from "../grocery-amount";

describe("formatGroceryAmount", () => {
  it("formats the spec's examples", () => {
    expect(formatGroceryAmount({ quantity: "2", unit: "L" })).toBe("2 L");
    expect(formatGroceryAmount({ quantity: "500", unit: "g", count: 2 })).toBe(
      "2 × 500 g",
    );
    expect(formatGroceryAmount({ quantity: "3", unit: "can" })).toBe("3 cans");
    expect(formatGroceryAmount({ quantity: "12", unit: null })).toBe("12");
  });

  it("returns null when there is no amount", () => {
    expect(formatGroceryAmount({ quantity: null, unit: null })).toBeNull();
    expect(formatGroceryAmount({ quantity: null, unit: "can" })).toBeNull();
    expect(formatGroceryAmount({ quantity: "", unit: null })).toBeNull();
    expect(formatGroceryAmount({ quantity: "abc", unit: null })).toBeNull();
    expect(formatGroceryAmount({ quantity: "0", unit: "g" })).toBeNull();
  });

  it("drops the database's trailing zeros and accepts numbers", () => {
    expect(formatGroceryAmount({ quantity: "2.00", unit: "L" })).toBe("2 L");
    expect(formatGroceryAmount({ quantity: "1.50", unit: "kg" })).toBe(
      "1.5 kg",
    );
    expect(formatGroceryAmount({ quantity: 0.5, unit: "kg" })).toBe("0.5 kg");
  });

  it("makes the parser's counted units plural, and one of them singular", () => {
    const plurals: [string, string][] = [
      ["cup", "cups"],
      ["can", "cans"],
      ["pack", "packs"],
      ["jar", "jars"],
      ["bottle", "bottles"],
      ["bunch", "bunches"],
      ["loaf", "loaves"],
      ["bag", "bags"],
      ["box", "boxes"],
    ];
    for (const [one, many] of plurals) {
      expect(formatGroceryAmount({ quantity: "1", unit: one })).toBe(
        `1 ${one}`,
      );
      expect(formatGroceryAmount({ quantity: "2", unit: one })).toBe(
        `2 ${many}`,
      );
      expect(formatGroceryAmount({ quantity: "0.5", unit: one })).toBe(
        `0.5 ${many}`,
      );
    }
  });

  it("passes any other stored unit through unchanged", () => {
    // Generated lists carry whatever the recipe wrote.
    expect(formatGroceryAmount({ quantity: "2", unit: "cloves" })).toBe(
      "2 cloves",
    );
    expect(formatGroceryAmount({ quantity: "1.5", unit: "tbsp" })).toBe(
      "1.5 tbsp",
    );
    expect(formatGroceryAmount({ quantity: "2", unit: "Cans" })).toBe("2 Cans");
    expect(formatGroceryAmount({ quantity: "2", unit: "cups" })).toBe("2 cups");
  });

  it("shows the multiplier only on a measured unit", () => {
    expect(formatGroceryAmount({ quantity: "2", unit: "L", count: 1 })).toBe(
      "2 L",
    );
    expect(formatGroceryAmount({ quantity: "2", unit: "L", count: 3 })).toBe(
      "3 × 2 L",
    );
    expect(formatGroceryAmount({ quantity: "2", unit: "can", count: 3 })).toBe(
      "2 cans",
    );
  });
});

describe("groceryTotalQuantity", () => {
  it("multiplies a measured size by its count", () => {
    expect(
      groceryTotalQuantity({ quantity: "500.00", unit: "g", count: 2 }),
    ).toBe(1000);
    expect(groceryTotalQuantity({ quantity: "2", unit: "L", count: 1 })).toBe(
      2,
    );
  });

  it("leaves non-measured amounts alone, whatever the count", () => {
    expect(groceryTotalQuantity({ quantity: "3", unit: "can", count: 2 })).toBe(
      3,
    );
    expect(
      groceryTotalQuantity({ quantity: "1.5", unit: "cup", count: 1 }),
    ).toBe(1.5);
    expect(groceryTotalQuantity({ quantity: "12", unit: null, count: 4 })).toBe(
      12,
    );
  });

  it("is null without a readable amount", () => {
    expect(
      groceryTotalQuantity({ quantity: null, unit: "g", count: 2 }),
    ).toBeNull();
    expect(
      groceryTotalQuantity({ quantity: "0", unit: "g", count: 2 }),
    ).toBeNull();
  });

  it("rounds float sums to 2 decimals", () => {
    expect(
      groceryTotalQuantity({ quantity: "0.1", unit: "kg", count: 3 }),
    ).toBe(0.3);
  });
});

describe("stepGroceryAmount", () => {
  it("+ on a measured size adds a pack", () => {
    expect(
      stepGroceryAmount({ quantity: "500", unit: "g", count: 1 }, 1),
    ).toEqual({
      quantity: 500,
      unit: "g",
      count: 2,
    });
  });

  it("− on a measured size takes a pack away, stopping at 1", () => {
    expect(
      stepGroceryAmount({ quantity: "500", unit: "g", count: 3 }, -1),
    ).toEqual({
      quantity: 500,
      unit: "g",
      count: 2,
    });
    expect(
      stepGroceryAmount({ quantity: "500", unit: "g", count: 1 }, -1),
    ).toEqual({
      quantity: 500,
      unit: "g",
      count: 1,
    });
  });

  it("+ / − on anything else change the quantity by 1", () => {
    expect(
      stepGroceryAmount({ quantity: "2", unit: "can", count: 1 }, 1),
    ).toEqual({
      quantity: 3,
      unit: "can",
      count: 1,
    });
    expect(
      stepGroceryAmount({ quantity: "1.5", unit: "cup", count: 1 }, 1),
    ).toEqual({
      quantity: 2.5,
      unit: "cup",
      count: 1,
    });
    expect(
      stepGroceryAmount({ quantity: "3", unit: null, count: 1 }, -1),
    ).toEqual({
      quantity: 2,
      unit: null,
      count: 1,
    });
  });

  it("− stops at 1, or at the current value when it is already below 1", () => {
    expect(
      stepGroceryAmount({ quantity: "1.5", unit: "cup", count: 1 }, -1),
    ).toEqual({
      quantity: 1,
      unit: "cup",
      count: 1,
    });
    expect(
      stepGroceryAmount({ quantity: "1", unit: "can", count: 1 }, -1),
    ).toEqual({
      quantity: 1,
      unit: "can",
      count: 1,
    });
    expect(
      stepGroceryAmount({ quantity: "0.5", unit: "cup", count: 1 }, -1),
    ).toEqual({
      quantity: 0.5,
      unit: "cup",
      count: 1,
    });
  });

  it("a missing amount counts as 1", () => {
    expect(
      stepGroceryAmount({ quantity: null, unit: null, count: 1 }, 1),
    ).toEqual({
      quantity: 2,
      unit: null,
      count: 1,
    });
    expect(
      stepGroceryAmount({ quantity: null, unit: null, count: 1 }, -1),
    ).toEqual({
      quantity: 1,
      unit: null,
      count: 1,
    });
  });
});

describe("groceryTotalAsString", () => {
  it("writes the whole amount as the database stores a quantity", () => {
    expect(
      groceryTotalAsString({ quantity: "500.00", unit: "g", count: 2 }),
    ).toBe("1000");
    expect(groceryTotalAsString({ quantity: "3", unit: "can", count: 1 })).toBe(
      "3",
    );
  });

  it("passes an unreadable or missing amount through unchanged", () => {
    expect(groceryTotalAsString({ quantity: null, unit: null, count: 1 })).toBe(
      null,
    );
    expect(groceryTotalAsString({ quantity: "0", unit: "g", count: 2 })).toBe(
      "0",
    );
  });
});

describe("groceryAmountGrows", () => {
  const amt = (quantity: string | null, unit: string | null, count = 1) => ({
    quantity,
    unit,
    count,
  });

  it("grows with a bigger total, a changed unit, or no amount before", () => {
    expect(groceryAmountGrows(amt("500", "g"), amt("500", "g", 2))).toBe(true);
    expect(groceryAmountGrows(amt("2", "can"), amt("3", "can"))).toBe(true);
    expect(groceryAmountGrows(amt("1", "L"), amt("1", "box"))).toBe(true);
    expect(groceryAmountGrows(amt(null, null), amt("1", "jar"))).toBe(true);
  });

  it("doesn't grow when the total stays or shrinks", () => {
    expect(groceryAmountGrows(amt("500", "g", 2), amt("500", "g"))).toBe(false);
    expect(groceryAmountGrows(amt("3", "can"), amt("3", "can"))).toBe(false);
    expect(groceryAmountGrows(amt("3", null), amt("2", null))).toBe(false);
  });
});
