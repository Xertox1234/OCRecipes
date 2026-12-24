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

/** The list's name, how many items are ticked off, and all of them. */
export interface GroceryHead {
  title: string;
  bought: number;
  total: number;
}

export function liveGroceryHead(list: {
  title: string;
  items: readonly GroceryListItem[];
}): GroceryHead {
  return {
    title: formatGroceryListTitle(list.title),
    bought: list.items.filter((item) => item.isChecked).length,
    total: list.items.length,
  };
}

export function savedGroceryHead(
  saved: GroceryListBlock["snapshot"],
): GroceryHead {
  return {
    title: formatGroceryListTitle(saved.title),
    bought: saved.boughtCount,
    total: saved.openCount + saved.boughtCount,
  };
}

/** An item's words; a saved quantity is a number, a live one a string. */
export function groceryWords(item: { name: string } & GroceryAmountFields): {
  /** "2 × 500 g"; null for an item with no amount. */
  amount: string | null;
  spoken: string;
} {
  const spoken = spokenGroceryAmount(item);
  return {
    amount: formatGroceryAmount({ ...item, count: item.count ?? 1 }),
    spoken: spoken ? `${item.name}, ${spoken}` : item.name,
  };
}

/**
 * The card's items: the first still to buy. Once one is touched, `held` keeps
 * the same ones there, ticked or not, so none slides under the next tap; one
 * that leaves the list makes room for another.
 */
export function cardItems<T extends { id: number; isChecked?: boolean | null }>(
  items: readonly T[],
  held: readonly number[] = [],
): T[] {
  const kept = items.filter((item) => held.includes(item.id));
  const next = items.filter(
    (item) => !item.isChecked && !held.includes(item.id),
  );
  const shown = [...kept, ...next].slice(0, CARD_ROWS);
  return items.filter((item) => shown.includes(item));
}

/** "6 more, 2 of them in the cart"; null when the card shows every item. */
export function moreItems(
  { bought, total }: GroceryHead,
  shown: readonly { id: number; isChecked?: boolean | null }[],
): string | null {
  const more = total - shown.length;
  if (more === 0) return null;
  const inCart = bought - shown.filter((item) => item.isChecked).length;
  return inCart === 0
    ? `${more} more`
    : `${more} more, ${inCart} of them in the cart`;
}

/** The items by aisle, in the order the server sends them. */
export function groceryAisles(
  items: readonly GroceryListItem[],
): { title: string; items: GroceryListItem[] }[] {
  const aisles = new Map<string, GroceryListItem[]>();
  for (const item of items) {
    const aisle = item.category || "other";
    aisles.set(aisle, [...(aisles.get(aisle) ?? []), item]);
  }
  return [...aisles].map(([aisle, its]) => ({
    title: aisle.charAt(0).toUpperCase() + aisle.slice(1),
    items: its,
  }));
}
