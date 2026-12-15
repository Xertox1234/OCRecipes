import { and, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import {
  type GroceryListItem,
  groceryLists,
  groceryListItems,
} from "@shared/schema";
import { db } from "../db";
import { lockGroceryListAndGetRoom } from "./grocery-lists";

/**
 * Removing items from a grocery list: swipe-to-remove and the ⋯ menu's
 * clear. Each delete is one statement whose WHERE carries the ownership
 * check, and each returns the removed rows whole so the screen's Undo can
 * put them back exactly (`restoreGroceryListItemsForUser`).
 */

/** The user's own list, as a subquery the delete is scoped by. */
function ownedListIds(listId: number, userId: string) {
  return db
    .select({ id: groceryLists.id })
    .from(groceryLists)
    .where(and(eq(groceryLists.id, listId), eq(groceryLists.userId, userId)));
}

/** Delete one item; null when it isn't on this user's list. */
export async function removeGroceryListItemForUser(
  itemId: number,
  listId: number,
  userId: string,
): Promise<GroceryListItem | null> {
  const [removed] = await db
    .delete(groceryListItems)
    .where(
      and(
        eq(groceryListItems.id, itemId),
        eq(groceryListItems.groceryListId, listId),
        inArray(groceryListItems.groceryListId, ownedListIds(listId, userId)),
      ),
    )
    .returning();
  return removed ?? null;
}

/** Delete the ticked items, or all of them; none for another user's list. */
export async function clearGroceryListItemsForUser(
  listId: number,
  userId: string,
  which: "checked" | "all",
): Promise<GroceryListItem[]> {
  return db
    .delete(groceryListItems)
    .where(
      and(
        eq(groceryListItems.groceryListId, listId),
        inArray(groceryListItems.groceryListId, ownedListIds(listId, userId)),
        which === "checked" ? eq(groceryListItems.isChecked, true) : undefined,
      ),
    )
    .returning();
}

const sequenceRow = z.object({ handedOut: z.coerce.number() });

/**
 * Undo: put removed rows back on the user's list under their ORIGINAL ids,
 * because a Coach card remembers the ids it created and its own Undo deletes
 * by them (`docs/solutions/logic-errors/undo-reinserting-under-new-ids-…`).
 * The route takes only ids the user's signed Undo receipt covers
 * (`server/lib/grocery-undo-receipt.ts`). As a second guard, an id is taken
 * only if the id sequence has already handed it out: a planted future id
 * would make someone else's next insert collide. An id already in use is
 * left alone (the row is already back). Same lock and cap as every other
 * insert; `skipped` counts the rows the cap left out.
 */
export async function restoreGroceryListItemsForUser(
  listId: number,
  userId: string,
  items: Omit<GroceryListItem, "groceryListId">[],
): Promise<{ restored: GroceryListItem[]; skipped: number }> {
  if (items.length === 0) return { restored: [], skipped: 0 };
  return db.transaction(async (tx) => {
    const room = await lockGroceryListAndGetRoom(tx, listId, userId);
    const result = await tx.execute(
      sql`SELECT CASE WHEN is_called THEN last_value ELSE last_value - 1 END AS "handedOut" FROM grocery_list_items_id_seq`,
    );
    const { handedOut } = sequenceRow.parse(result.rows[0]);
    const issued = items.filter((item) => item.id <= handedOut);
    const fitting = issued.slice(0, room).map((item) => ({
      id: item.id,
      groceryListId: listId,
      name: item.name,
      quantity: item.quantity,
      unit: item.unit,
      count: item.count,
      category: item.category,
      isChecked: item.isChecked,
      isManual: item.isManual,
      addedToPantry: item.addedToPantry,
      checkedAt: item.checkedAt,
    }));
    const restored =
      fitting.length > 0
        ? await tx
            .insert(groceryListItems)
            .values(fitting)
            .onConflictDoNothing({ target: groceryListItems.id })
            .returning()
        : [];
    // Only rows the full list had no room for: the phone shows `skipped`
    // as "list full". A row already back (id conflict) isn't counted.
    return { restored, skipped: issued.length - fitting.length };
  });
}
