/**
 * What adding an item that may already be on the list does (smarter grocery
 * list, slice 3, "How amounts work" in
 * docs/superpowers/specs/2026-10-31-smarter-grocery-list-design.md).
 *
 * Pure, so the server applies it under the list lock and the app can preview
 * it ("already on your list"). Only typed and spoken adds bump (owner ruling
 * D); every other insert path keeps its own lines. Every bump also unticks
 * the row (owner ruling A), which the caller applies.
 */
import { isMeasuredUnit } from "./grocery-parser";
import { matchKey, unitKey } from "./grocery-match";

export interface GroceryBumpRow {
  id: number;
  name: string;
  quantity: string | null;
  unit: string | null;
  count: number;
}

export interface IncomingGroceryItem {
  name: string;
  quantity: number | null;
  unit: string | null;
  count: number;
}

export type GroceryBump =
  | { kind: "insert" }
  /** count = count + by (a measured size, one more pack or more). */
  | { kind: "add-count"; id: number; by: number }
  /** quantity = coalesce(quantity, 1) + by (anything else). */
  | { kind: "add-quantity"; id: number; by: number }
  /** The row had no amount: it takes the new one. */
  | {
      kind: "set-amount";
      id: number;
      quantity: number;
      unit: string | null;
      count: number;
    };

function readQuantity(q: string | null): number | null {
  const n = parseFloat(q ?? "");
  return Number.isFinite(n) && n > 0 ? n : null;
}

function bumpInto(
  row: GroceryBumpRow,
  item: IncomingGroceryItem,
): GroceryBump | null {
  const rowQty = readQuantity(row.quantity);
  const itemQty =
    item.quantity !== null && item.quantity > 0 ? item.quantity : null;

  if (itemQty === null) {
    // No amount typed: one step, as if + were tapped. A row with no amount
    // either counts as 1, so it becomes 2.
    if (rowQty !== null && isMeasuredUnit(row.unit)) {
      return { kind: "add-count", id: row.id, by: 1 };
    }
    return { kind: "add-quantity", id: row.id, by: 1 };
  }
  if (rowQty === null) {
    return {
      kind: "set-amount",
      id: row.id,
      quantity: itemQty,
      unit: item.unit,
      count: item.count,
    };
  }
  if (unitKey(row.unit) !== unitKey(item.unit)) return null;
  if (isMeasuredUnit(row.unit)) {
    return rowQty === itemQty
      ? { kind: "add-count", id: row.id, by: item.count }
      : null;
  }
  return { kind: "add-quantity", id: row.id, by: itemQty * item.count };
}

/**
 * The bump for `item` against the list's rows: the first row with the same
 * name (ignoring case, spaces and simple plurals) that can take the amount,
 * or an insert when none can (`1 L` on the list, `2 cartons` added).
 */
export function decideGroceryBump(
  rows: readonly GroceryBumpRow[],
  item: IncomingGroceryItem,
): GroceryBump {
  const key = matchKey(item.name);
  for (const row of rows) {
    if (matchKey(row.name) !== key) continue;
    const bump = bumpInto(row, item);
    if (bump) return bump;
  }
  return { kind: "insert" };
}
