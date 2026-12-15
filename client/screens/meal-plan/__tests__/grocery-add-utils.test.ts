import { describe, it, expect } from "vitest";
import { buildGroceryAdd } from "../grocery-add-utils";

describe("buildGroceryAdd", () => {
  it("sends the parsed name, amount and unit, and says what it becomes", () => {
    expect(buildGroceryAdd("milk 2l")).toEqual({
      fields: { name: "Milk", quantity: "2", unit: "L", count: 1, bump: true },
      hint: "Becomes Milk · 2 L, under Dairy",
    });
    expect(buildGroceryAdd("2 cans chopped tomatoes")).toEqual({
      fields: {
        name: "Chopped tomatoes",
        quantity: "2",
        unit: "can",
        count: 1,
        bump: true,
      },
      hint: "Becomes Chopped tomatoes · 2 cans, under Produce",
    });
    expect(buildGroceryAdd("a dozen eggs")).toEqual({
      fields: {
        name: "Eggs",
        quantity: "12",
        unit: null,
        count: 1,
        bump: true,
      },
      hint: "Becomes Eggs · 12, under Dairy",
    });
    expect(buildGroceryAdd("half a kilo of cheese")?.fields).toEqual({
      name: "Cheese",
      quantity: "0.5",
      unit: "kg",
      count: 1,
      bump: true,
    });
  });

  it("sends unreadable text as typed, with no amount", () => {
    expect(buildGroceryAdd("  Bob's Red Sauce ")).toEqual({
      fields: {
        name: "Bob's Red Sauce",
        quantity: null,
        unit: null,
        count: 1,
        bump: true,
      },
      hint: "Becomes Bob's Red Sauce, under Other",
    });
  });

  it("sends a pack multiplier as the count", () => {
    expect(buildGroceryAdd("Milk 2L x2")).toEqual({
      fields: { name: "Milk", quantity: "2", unit: "L", count: 2, bump: true },
      hint: "Becomes Milk · 2 × 2 L, under Dairy",
    });
  });

  describe("with the list's rows, says when the add bumps one", () => {
    const row = (
      id: number,
      name: string,
      quantity: string | null,
      unit: string | null,
      count = 1,
    ) => ({ id, name, quantity, unit, count });

    it("one more pack of the same size", () => {
      expect(
        buildGroceryAdd("milk 2l", [row(5, "Milk", "2.00", "L")])?.hint,
      ).toBe("Adds to Milk: makes it 2 × 2 L");
    });

    it("quantities that add", () => {
      expect(
        buildGroceryAdd("1 can chopped tomatoes", [
          row(5, "Chopped tomatoes", "2.00", "can"),
        ])?.hint,
      ).toBe("Adds to Chopped tomatoes: makes it 3 cans");
    });

    it("a row with no amount takes the typed one", () => {
      expect(
        buildGroceryAdd("milk 2l", [row(5, "Milk", null, null)])?.hint,
      ).toBe("Adds to Milk: makes it 2 L");
    });

    it("no amount on either side makes 2", () => {
      expect(
        buildGroceryAdd("Bob's Red Sauce", [
          row(5, "Bob's red sauce", null, null),
        ])?.hint,
      ).toBe("Adds to Bob's red sauce: makes it 2");
    });

    it("previews the row the server bumps: the lowest id, not list order", () => {
      // The list arrives sorted by aisle and name; the server reads by id.
      expect(
        buildGroceryAdd("milk 2l", [
          row(9, "Milk", "2.00", "L", 3),
          row(4, "milk", "2.00", "L"),
        ])?.hint,
      ).toBe("Adds to milk: makes it 2 × 2 L");
    });

    it("stops at the amount the server caps at", () => {
      expect(
        buildGroceryAdd("milk 2l", [row(5, "Milk", "2.00", "L", 9999)])?.hint,
      ).toBe("Adds to Milk: makes it 9999 × 2 L");
      expect(
        buildGroceryAdd("eggs 6", [row(5, "Eggs", "9998.00", null)])?.hint,
      ).toBe("Adds to Eggs: makes it 9999");
    });

    it("a size that can't combine makes a new line", () => {
      expect(
        buildGroceryAdd("milk 1l", [row(5, "Milk", "2.00", "L")])?.hint,
      ).toBe("Becomes Milk · 1 L, under Dairy");
    });
  });

  it("has nothing to add for blank text", () => {
    expect(buildGroceryAdd("   ")).toBeNull();
    expect(buildGroceryAdd("")).toBeNull();
  });
});
