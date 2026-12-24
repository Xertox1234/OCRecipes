import { isMeasuredUnit } from "./grocery-parser";

/** The grocery parser's counted labels, which read better in the plural. */
const PLURALS: Record<string, string> = {
  cup: "cups",
  can: "cans",
  pack: "packs",
  jar: "jars",
  bottle: "bottles",
  bunch: "bunches",
  loaf: "loaves",
  bag: "bags",
  box: "boxes",
};

/** A unit as it reads after `quantity`: "1 can", "2 cans". */
export const unitLabel = (unit: string, quantity: number): string =>
  quantity === 1 ? unit : (PLURALS[unit] ?? unit);

/**
 * The one way a grocery amount is written: "2 L", "2 × 500 g", "3 cans", "12".
 * Null when the item has no amount. Used by the list row, its spoken label,
 * the Share text and the add box's hint, so they cannot drift apart.
 *
 * `quantity` is the row's numeric string (or a parsed number). `count` is the
 * number of packs of a measured size; rows have no such column until the
 * amounts slice, so it defaults to 1. Units the parser does not own (anything
 * a generated list carries) are shown exactly as stored.
 */
export function formatGroceryAmount(amount: {
  quantity: string | number | null | undefined;
  unit: string | null | undefined;
  count?: number;
}): string | null {
  const quantity =
    typeof amount.quantity === "number"
      ? amount.quantity
      : parseFloat(amount.quantity ?? "");
  if (!Number.isFinite(quantity) || quantity <= 0) return null;

  const unit = amount.unit || null;
  if (!unit) return String(quantity);

  const size = `${quantity} ${unitLabel(unit, quantity)}`;
  const count = amount.count ?? 1;
  return count > 1 && isMeasuredUnit(unit) ? `${count} × ${size}` : size;
}

/** A grocery row's amount as stored: size (or how many), unit, packs. */
export interface GroceryAmountFields {
  quantity: string | number | null | undefined;
  unit: string | null | undefined;
  count?: number | null;
}

function readQuantity(
  quantity: GroceryAmountFields["quantity"],
): number | null {
  const q =
    typeof quantity === "number" ? quantity : parseFloat(quantity ?? "");
  return Number.isFinite(q) && q > 0 ? q : null;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * How much of the item the row asks for in total: count × size for a
 * measured unit ("2 × 500 g" is 1000), the quantity for anything else. Every
 * reader that hands an amount on (Add to Pantry, the Coach's list reader, the
 * Coach card's duplicate check) uses this, so a 2 × 500 g row is never read as
 * 500 g. Null when the row has no readable amount.
 */
export function groceryTotalQuantity(
  amount: GroceryAmountFields,
): number | null {
  const q = readQuantity(amount.quantity);
  if (q === null) return null;
  const count = amount.count ?? 1;
  return isMeasuredUnit(amount.unit) && count > 1 ? round2(q * count) : q;
}

/**
 * `groceryTotalQuantity` as the string a quantity column holds, for readers
 * that hand the amount on (Add to Pantry, the Coach's list reader). A row
 * with no readable amount passes its quantity through unchanged.
 */
export function groceryTotalAsString(
  amount: GroceryAmountFields & { quantity: string | null },
): string | null {
  const total = groceryTotalQuantity(amount);
  return total === null ? amount.quantity : String(total);
}

/**
 * Whether a new amount asks for more than the row did: a bigger total, a
 * different unit, or an amount where there was none. A row that grows is
 * still needed, so it unticks (owner ruling A). The server applies it on
 * write and the app mirrors it at once.
 */
export function groceryAmountGrows(
  current: GroceryAmountFields,
  next: GroceryAmountFields,
): boolean {
  const before = groceryTotalQuantity(current);
  const after = groceryTotalQuantity(next);
  return (
    (current.unit ?? "") !== (next.unit ?? "") ||
    before === null ||
    (after !== null && after > before)
  );
}

/**
 * The amount after one tap of + (1) or − (-1). A measured size changes its
 * count of packs; anything else changes its quantity by 1. − stops at 1, or
 * at the current value when that is already below 1. A missing amount counts
 * as 1. The app sends the result as the row's new absolute amount.
 */
export function stepGroceryAmount(
  amount: GroceryAmountFields,
  step: 1 | -1,
): { quantity: number; unit: string | null; count: number } {
  const unit = amount.unit || null;
  const q = readQuantity(amount.quantity);
  const count = Math.max(1, amount.count ?? 1);
  if (q !== null && isMeasuredUnit(unit)) {
    return { quantity: q, unit, count: Math.max(1, count + step) };
  }
  const current = q ?? 1;
  const next =
    step === 1
      ? round2(current + 1)
      : current <= 1
        ? current
        : Math.max(1, round2(current - 1));
  return { quantity: next, unit, count: 1 };
}
