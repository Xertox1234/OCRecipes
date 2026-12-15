import { MAX_GROCERY_AMOUNT } from "@shared/constants/grocery";
import { formatGroceryAmount } from "@shared/lib/grocery-amount";
import {
  decideGroceryBump,
  type GroceryBump,
  type GroceryBumpRow,
} from "@shared/lib/grocery-bump";
import { categorizeIngredient } from "@shared/lib/grocery-categories";
import { parseGroceryText, tidyGroceryName } from "@shared/lib/grocery-parser";

export interface GroceryAdd {
  /** What the add request sends. The server files the item under its aisle. */
  fields: {
    name: string;
    quantity: string | null;
    unit: string | null;
    count: number;
    /** A typed add joins a matching row (owner ruling D). */
    bump: true;
  };
  /** One line under the add box saying what the text will become. */
  hint: string;
}

/** "dairy" → "Dairy": the same heading the list's sections show. */
export function aisleTitle(category: string): string {
  return category.charAt(0).toUpperCase() + category.slice(1);
}

const cap = (n: number) => Math.min(n, MAX_GROCERY_AMOUNT);

/**
 * The row's amount once `bump` is applied, the way the server writes it,
 * including its cap.
 */
function bumpedAmount(row: GroceryBumpRow, bump: GroceryBump) {
  switch (bump.kind) {
    case "add-count":
      return {
        quantity: row.quantity,
        unit: row.unit,
        count: cap(row.count + bump.by),
      };
    case "add-quantity":
      return {
        quantity: cap((parseFloat(row.quantity ?? "") || 1) + bump.by),
        unit: row.unit,
        count: row.count,
      };
    case "set-amount":
      return { quantity: bump.quantity, unit: bump.unit, count: bump.count };
    default:
      return null;
  }
}

/**
 * Turn the add box's text into the fields to send and the hint to show, from
 * one parse, so the hint always says what will be stored. With the list's
 * rows it previews a bump with the same rule the server applies ("Adds to
 * Milk: makes it 2 × 2 L"). Null for blank text.
 */
export function buildGroceryAdd(
  text: string,
  rows: readonly GroceryBumpRow[] = [],
): GroceryAdd | null {
  if (!text.trim()) return null;
  const parsed = parseGroceryText(text);
  const fields: GroceryAdd["fields"] =
    parsed.quantity === null
      ? {
          name: tidyGroceryName(text),
          quantity: null,
          unit: null,
          count: 1,
          bump: true,
        }
      : {
          name: parsed.name,
          quantity: String(parsed.quantity),
          unit: parsed.unit,
          count: parsed.count,
          bump: true,
        };

  // The server takes the first match in id order; the list arrives sorted
  // by aisle and name.
  const byId = [...rows].sort((a, b) => a.id - b.id);
  const bump = decideGroceryBump(byId, {
    name: fields.name,
    quantity: parsed.quantity,
    unit: fields.unit,
    count: fields.count,
  });
  const row =
    bump.kind === "insert" ? undefined : rows.find((r) => r.id === bump.id);
  const after = row ? bumpedAmount(row, bump) : null;
  if (row && after) {
    return {
      fields,
      hint: `Adds to ${row.name}: makes it ${formatGroceryAmount(after) ?? "2"}`,
    };
  }

  const amount = formatGroceryAmount(fields);
  const aisle = aisleTitle(categorizeIngredient(fields.name));
  return {
    fields,
    hint: `Becomes ${fields.name}${amount ? ` · ${amount}` : ""}, under ${aisle}`,
  };
}
