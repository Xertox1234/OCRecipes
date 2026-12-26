import { and, asc, desc, eq, inArray, ne, sql } from "drizzle-orm";
import {
  type GroceryListItem,
  groceryLists,
  groceryListItems,
  userGroceryDefaults,
} from "@shared/schema";
import { decideGroceryBump } from "@shared/lib/grocery-bump";
import { groceryAmountGrows } from "@shared/lib/grocery-amount";
import { isMeasuredUnit } from "@shared/lib/grocery-parser";
import { matchKey } from "@shared/lib/grocery-match";
import {
  MAX_GROCERY_AMOUNT,
  MAX_REMEMBERED_GROCERY_AMOUNTS,
} from "@shared/constants/grocery";
import { db } from "../db";
import { lockGroceryListAndGetRoom } from "./grocery-lists";
import { holdUser } from "./helpers";

/**
 * Grocery amounts (smarter grocery list, slice 3): the typed add that bumps
 * a matching row instead of adding a line, and the − / + and Amount ▾ update
 * that can remember a picked amount. Design: "How amounts work" in
 * docs/superpowers/specs/2026-10-31-smarter-grocery-list-design.md.
 */

export interface GroceryItemToAdd {
  name: string;
  /** Size of one pack for a measured unit, otherwise how many; null = none. */
  quantity: number | null;
  unit: string | null;
  count: number;
  category: string;
}

export type AddGroceryItemResult =
  | { kind: "inserted" | "bumped"; item: GroceryListItem; usedDefault: boolean }
  /** No row matched and the list is at its 500-item cap. */
  | { kind: "full" };

/**
 * Packs only mean something for a measured size: "3 cans" is quantity 3, and
 * a count stored beside it would be shown nowhere and counted by nothing.
 */
function packsFor(unit: string | null, count: number): number {
  return isMeasuredUnit(unit) ? count : 1;
}

/**
 * Add one typed (or spoken) item to the user's list. Under the per-list lock
 * that every insert takes (`grocery-list-items:<listId>`), so a bump and a
 * capped insert never interleave and two phones adding milk at once end as
 * one row with count 2. Matches against the list first; a remembered amount
 * fills in only when nothing matches and a new line is inserted. A bump
 * unticks the row and clears its pantry flag: the bigger amount is still to
 * buy. Throws GroceryListNotFoundError for another user's list.
 */
export async function addGroceryItemWithBump(
  listId: number,
  userId: string,
  item: GroceryItemToAdd,
): Promise<AddGroceryItemResult> {
  return db.transaction(async (tx) => {
    const room = await lockGroceryListAndGetRoom(tx, listId, userId);
    const siblings = await tx
      .select({
        id: groceryListItems.id,
        name: groceryListItems.name,
        quantity: groceryListItems.quantity,
        unit: groceryListItems.unit,
        count: groceryListItems.count,
      })
      .from(groceryListItems)
      .where(eq(groceryListItems.groceryListId, listId))
      .orderBy(asc(groceryListItems.id));
    const bump = decideGroceryBump(siblings, item);

    if (bump.kind !== "insert") {
      const cap = MAX_GROCERY_AMOUNT;
      const amount =
        bump.kind === "add-count"
          ? {
              count: sql`LEAST(${groceryListItems.count} + ${bump.by}, ${cap})`,
            }
          : bump.kind === "add-quantity"
            ? {
                // A missing (or unreadable) amount counts as 1.
                quantity: sql`LEAST(CASE WHEN ${groceryListItems.quantity} > 0 THEN ${groceryListItems.quantity} ELSE 1 END + ${bump.by}, ${cap})`,
              }
            : {
                quantity: String(bump.quantity),
                unit: bump.unit,
                count: packsFor(bump.unit, bump.count),
              };
      const [updated] = await tx
        .update(groceryListItems)
        .set({
          ...amount,
          isChecked: false,
          checkedAt: null,
          addedToPantry: false,
        })
        .where(
          and(
            eq(groceryListItems.id, bump.id),
            eq(groceryListItems.groceryListId, listId),
          ),
        )
        .returning();
      return { kind: "bumped", item: updated, usedDefault: false };
    }

    if (room < 1) return { kind: "full" };

    let { quantity, unit, count } = item;
    let usedDefault = false;
    // Only an add with no amount at all takes the remembered one: a unit
    // that was sent ("milk, a carton") stays.
    if (quantity === null && unit === null) {
      const [saved] = await tx
        .select()
        .from(userGroceryDefaults)
        .where(
          and(
            eq(userGroceryDefaults.userId, userId),
            eq(userGroceryDefaults.nameKey, matchKey(item.name)),
          ),
        );
      if (saved) {
        quantity = parseFloat(saved.quantity);
        unit = saved.unit;
        count = saved.count;
        usedDefault = true;
      }
    }
    const [created] = await tx
      .insert(groceryListItems)
      .values({
        groceryListId: listId,
        name: item.name,
        quantity: quantity === null ? null : String(quantity),
        unit,
        count: packsFor(unit, count),
        category: item.category,
        isManual: true,
      })
      .returning();
    return { kind: "inserted", item: created, usedDefault };
  });
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Delete the user's least recently updated remembered amounts past the cap.
 * The row just saved (`savedId`) is never one of them. The caller holds the
 * `grocery-defaults:<userId>` lock, or two saves at once both get past it.
 */
async function pruneRememberedAmounts(
  tx: Tx,
  userId: string,
  savedId: number,
): Promise<void> {
  const excess = tx
    .select({ id: userGroceryDefaults.id })
    .from(userGroceryDefaults)
    .where(
      and(
        eq(userGroceryDefaults.userId, userId),
        ne(userGroceryDefaults.id, savedId),
      ),
    )
    .orderBy(desc(userGroceryDefaults.updatedAt), desc(userGroceryDefaults.id))
    .offset(MAX_REMEMBERED_GROCERY_AMOUNTS - 1);
  await tx
    .delete(userGroceryDefaults)
    .where(inArray(userGroceryDefaults.id, excess));
}

export interface GroceryAmount {
  quantity: number;
  unit: string | null;
  count: number;
}

/**
 * Set one item's amount (the − / + controls and the Amount ▾ picker send the
 * absolute new value, so a retried request cannot double-apply). With
 * `remember`, the amount is also saved as the user's default for that item,
 * overwriting an earlier one (owner ruling E: only the picker remembers).
 * A user keeps at most `MAX_REMEMBERED_GROCERY_AMOUNTS`; past that the least
 * recently updated one is dropped. Null when the item isn't on this user's list.
 */
export async function updateGroceryListItemAmountForUser(
  itemId: number,
  listId: number,
  userId: string,
  amount: GroceryAmount,
  opts: { remember?: boolean } = {},
): Promise<GroceryListItem | null> {
  const next = { ...amount, count: packsFor(amount.unit, amount.count) };
  return db.transaction(async (tx) => {
    // One remember at a time per user: the prune below counts their rows.
    if (opts.remember) {
      await holdUser(tx, userId);
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtextextended(${"grocery-defaults:" + userId}, 0))`,
      );
    }
    // The row as it stands, locked, and only on the user's own list.
    const [current] = await tx
      .select({
        quantity: groceryListItems.quantity,
        unit: groceryListItems.unit,
        count: groceryListItems.count,
      })
      .from(groceryListItems)
      .innerJoin(
        groceryLists,
        eq(groceryLists.id, groceryListItems.groceryListId),
      )
      .where(
        and(
          eq(groceryListItems.id, itemId),
          eq(groceryListItems.groceryListId, listId),
          eq(groceryLists.userId, userId),
        ),
      )
      .for("update", { of: groceryListItems });
    if (!current) return null;

    // A bigger amount is still to buy, as with a re-add bump (owner ruling
    // A): the row unticks and can go to the pantry again. A new unit can't
    // be compared, so it counts as bigger.
    const grows = groceryAmountGrows(current, next);

    const [updated] = await tx
      .update(groceryListItems)
      .set({
        quantity: String(next.quantity),
        unit: next.unit,
        count: next.count,
        ...(grows && {
          isChecked: false,
          checkedAt: null,
          addedToPantry: false,
        }),
      })
      .where(
        and(
          eq(groceryListItems.id, itemId),
          eq(groceryListItems.groceryListId, listId),
        ),
      )
      .returning();

    if (opts.remember) {
      const saved = {
        quantity: String(next.quantity),
        unit: next.unit,
        count: next.count,
        updatedAt: new Date(),
      };
      const [remembered] = await tx
        .insert(userGroceryDefaults)
        .values({ userId, nameKey: matchKey(updated.name), ...saved })
        .onConflictDoUpdate({
          target: [userGroceryDefaults.userId, userGroceryDefaults.nameKey],
          set: saved,
        })
        .returning({ id: userGroceryDefaults.id });
      await pruneRememberedAmounts(tx, userId, remembered.id);
    }
    return updated;
  });
}
