/**
 * What the Coach's grocery list card shows (Coach v2 Phase 4, step 6).
 * Spec: docs/superpowers/specs/2026-12-22-coach-v2-phase4-mini-apps-design.md
 */
import { spokenGroceryAmount } from "@/components/grocery-amount-utils";
import { formatGroceryListTitle } from "@/lib/format";
import {
  formatGroceryAmount,
  type GroceryAmountFields,
} from "@shared/lib/grocery-amount";
import type { GroceryListItem } from "@shared/schema";
import type { GroceryListBlock } from "@shared/schemas/coach-blocks";

/** How many items the card shows; the rest are in the full list. */
const CARD_ROWS = 3;

export interface GroceryRow {
  id: number;
  name: string;
  /** "2 × 500 g"; null for an item with no amount. */
  amount: string | null;
  spoken: string;
}

export interface GroceryCard {
  title: string;
  /** Items ticked off, and all of them. */
  bought: number;
  total: number;
  rows: GroceryRow[];
}

/** A saved item's quantity is a number, a live one's a decimal string. */
function groceryRow(
  item: { id: number; name: string } & GroceryAmountFields,
): GroceryRow {
  const spoken = spokenGroceryAmount(item);
  return {
    id: item.id,
    name: item.name,
    amount: formatGroceryAmount({ ...item, count: item.count ?? 1 }),
    spoken: spoken ? `${item.name}, ${spoken}` : item.name,
  };
}

export function liveGroceryCard(list: {
  title: string;
  items: readonly GroceryListItem[];
}): GroceryCard {
  const open = list.items.filter((item) => !item.isChecked);
  return {
    title: formatGroceryListTitle(list.title),
    bought: list.items.length - open.length,
    total: list.items.length,
    rows: open.slice(0, CARD_ROWS).map(groceryRow),
  };
}

export function savedGroceryCard(
  saved: GroceryListBlock["snapshot"],
): GroceryCard {
  return {
    title: formatGroceryListTitle(saved.title),
    bought: saved.boughtCount,
    total: saved.openCount + saved.boughtCount,
    rows: saved.items.slice(0, CARD_ROWS).map(groceryRow),
  };
}

/** "6 more, 2 of them in the cart"; null when the card shows every item. */
export function moreItems({ bought, total, rows }: GroceryCard): string | null {
  const more = total - rows.length;
  if (more === 0) return null;
  return bought === 0
    ? `${more} more`
    : `${more} more, ${bought} of them in the cart`;
}
