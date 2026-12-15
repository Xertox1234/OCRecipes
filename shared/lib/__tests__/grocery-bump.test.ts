import { describe, it, expect } from "vitest";
import { decideGroceryBump, type GroceryBumpRow } from "../grocery-bump";

function row(
  over: Partial<GroceryBumpRow> & Pick<GroceryBumpRow, "id" | "name">,
): GroceryBumpRow {
  return { quantity: null, unit: null, count: 1, ...over };
}

const incoming = (
  name: string,
  quantity: number | null = null,
  unit: string | null = null,
  count = 1,
) => ({ name, quantity, unit, count });

describe("decideGroceryBump", () => {
  it("inserts when nothing on the list has the same name", () => {
    expect(
      decideGroceryBump(
        [row({ id: 1, name: "Bread", quantity: "1", unit: "loaf" })],
        incoming("Milk", 2, "L"),
      ),
    ).toEqual({ kind: "insert" });
  });

  it("same name and measured size: the count goes up by the new count", () => {
    const rows = [row({ id: 4, name: "Milk", quantity: "2.00", unit: "L" })];
    expect(decideGroceryBump(rows, incoming("milk", 2, "L"))).toEqual({
      kind: "add-count",
      id: 4,
      by: 1,
    });
    expect(decideGroceryBump(rows, incoming("Milk", 2, "L", 3))).toEqual({
      kind: "add-count",
      id: 4,
      by: 3,
    });
  });

  it("same name, measured unit, different size: a second line", () => {
    const rows = [row({ id: 4, name: "Mince", quantity: "500", unit: "g" })];
    expect(decideGroceryBump(rows, incoming("Mince", 1, "kg"))).toEqual({
      kind: "insert",
    });
    expect(decideGroceryBump(rows, incoming("Mince", 250, "g"))).toEqual({
      kind: "insert",
    });
  });

  it("same name and non-measured unit: the quantities add", () => {
    const rows = [
      row({ id: 7, name: "Chopped tomatoes", quantity: "2", unit: "can" }),
    ];
    expect(
      decideGroceryBump(rows, incoming("chopped tomato", 1, "can")),
    ).toEqual({ kind: "add-quantity", id: 7, by: 1 });
  });

  it("no unit on either side counts as the same unit", () => {
    const rows = [row({ id: 2, name: "Eggs", quantity: "12" })];
    expect(decideGroceryBump(rows, incoming("egg", 6))).toEqual({
      kind: "add-quantity",
      id: 2,
      by: 6,
    });
  });

  it("new item has no amount: one step, as if + were tapped", () => {
    expect(
      decideGroceryBump(
        [row({ id: 4, name: "Milk", quantity: "2", unit: "L" })],
        incoming("milk"),
      ),
    ).toEqual({ kind: "add-count", id: 4, by: 1 });
    expect(
      decideGroceryBump(
        [row({ id: 7, name: "Beans", quantity: "2", unit: "can" })],
        incoming("beans"),
      ),
    ).toEqual({ kind: "add-quantity", id: 7, by: 1 });
  });

  it("existing has no amount: the row takes the new amount", () => {
    expect(
      decideGroceryBump(
        [row({ id: 9, name: "Milk" })],
        incoming("Milk", 2, "L"),
      ),
    ).toEqual({
      kind: "set-amount",
      id: 9,
      quantity: 2,
      unit: "L",
      count: 1,
    });
  });

  it("neither has an amount: a missing amount counts as 1, so the row adds 1", () => {
    expect(
      decideGroceryBump(
        [row({ id: 3, name: "Bob's Red Sauce" })],
        incoming("bob's red sauce"),
      ),
    ).toEqual({ kind: "add-quantity", id: 3, by: 1 });
  });

  it("amounts that can't combine make a second line", () => {
    expect(
      decideGroceryBump(
        [row({ id: 4, name: "Milk", quantity: "1", unit: "L" })],
        incoming("Milk", 2, "carton"),
      ),
    ).toEqual({ kind: "insert" });
  });

  it("matches ignoring case, extra spaces and simple plurals", () => {
    const rows = [row({ id: 5, name: "Apples", quantity: "3" })];
    expect(decideGroceryBump(rows, incoming("  apple ", 2))).toEqual({
      kind: "add-quantity",
      id: 5,
      by: 2,
    });
  });

  it("picks the first row that can take the amount", () => {
    const rows = [
      row({ id: 1, name: "Milk", quantity: "1", unit: "L" }),
      row({ id: 2, name: "Milk", quantity: "2", unit: "L" }),
    ];
    expect(decideGroceryBump(rows, incoming("Milk", 2, "L"))).toEqual({
      kind: "add-count",
      id: 2,
      by: 1,
    });
  });

  it("a row whose stored amount is unreadable is treated as having none", () => {
    expect(
      decideGroceryBump(
        [row({ id: 3, name: "Milk", quantity: "0", unit: "L" })],
        incoming("Milk", 2, "L"),
      ),
    ).toEqual({
      kind: "set-amount",
      id: 3,
      quantity: 2,
      unit: "L",
      count: 1,
    });
  });
});
