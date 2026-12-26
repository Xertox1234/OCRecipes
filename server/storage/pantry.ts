import {
  type PantryItem,
  type InsertPantryItem,
  pantryItems,
  groceryListItems,
  groceryLists,
} from "@shared/schema";
import { groceryTotalAsString } from "@shared/lib/grocery-amount";
import { db } from "../db";
import { holdUser } from "./helpers";
import { eq, and, or, inArray, isNull, lt, lte, gte, sql } from "drizzle-orm";

// ============================================================================
// PANTRY ITEMS
// ============================================================================

/** Hard cap on pantry rows per user, enforced on every insert path. */
export const MAX_PANTRY_ITEMS = 500;

export type PantryTx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Take the per-user pantry lock (released at commit) and return how many more
 * items fit under the cap. The lock key is feature-scoped so pantry inserts do
 * not queue behind unrelated per-user locks. Must be the first statement of the
 * transaction that goes on to insert.
 */
export async function lockPantryAndGetRoom(
  tx: PantryTx,
  userId: string,
): Promise<number> {
  await tx.execute(
    sql`SELECT pg_advisory_xact_lock(hashtextextended(${"pantry:" + userId}, 0))`,
  );
  const [result] = await tx
    .select({ count: sql<number>`count(*)::int` })
    .from(pantryItems)
    .where(eq(pantryItems.userId, userId));
  return Math.max(0, MAX_PANTRY_ITEMS - (result?.count ?? 0));
}

/**
 * Insert pantry items under the cap, inside the caller's transaction. Adds as
 * many as fit (in order) and reports how many were left out. The single cap
 * check behind every pantry insert path: single add, receipt confirm and batch
 * scan all go through it.
 */
export async function insertPantryItemsUnderCap(
  tx: PantryTx,
  userId: string,
  items: InsertPantryItem[],
): Promise<{ created: PantryItem[]; skipped: number }> {
  const room = await lockPantryAndGetRoom(tx, userId);
  const fitting = items.slice(0, room);
  const created =
    fitting.length > 0
      ? await tx
          .insert(pantryItems)
          .values(fitting.map((item) => ({ ...item, userId })))
          .returning()
      : [];
  return { created, skipped: items.length - created.length };
}

/**
 * Put back rows a Coach pantry card deleted, under their ORIGINAL ids, so the
 * card (which names rows by id) still matches them if it is saved again. Goes
 * through the same lock and cap as any insert. An id is never reused by the
 * sequence, so the only way one is taken is that the row is already back;
 * that row is left as it is.
 */
export async function restorePantryItemsUnderCap(
  tx: PantryTx,
  userId: string,
  items: (InsertPantryItem & { id: number })[],
): Promise<{ created: PantryItem[]; skipped: number }> {
  const room = await lockPantryAndGetRoom(tx, userId);
  const fitting = items.slice(0, room);
  const created =
    fitting.length > 0
      ? await tx
          .insert(pantryItems)
          .values(fitting.map((item) => ({ ...item, userId })))
          .onConflictDoNothing({ target: pantryItems.id })
          .returning()
      : [];
  return { created, skipped: items.length - created.length };
}

/** Insert pantry items under the cap in a fresh transaction. */
export async function createPantryItemsUnderCap(
  userId: string,
  items: InsertPantryItem[],
): Promise<{ created: PantryItem[]; skipped: number }> {
  return db.transaction((tx) => insertPantryItemsUnderCap(tx, userId, items));
}

export async function getPantryItems(
  userId: string,
  limit = 200,
  /** A write-card save passes its `tx`: the read then uses that connection. */
  executor: Pick<typeof db, "select"> = db,
): Promise<PantryItem[]> {
  return executor
    .select()
    .from(pantryItems)
    .where(eq(pantryItems.userId, userId))
    .orderBy(pantryItems.category, pantryItems.name)
    .limit(limit);
}

export async function getPantryItem(
  id: number,
  userId: string,
): Promise<PantryItem | undefined> {
  const [item] = await db
    .select()
    .from(pantryItems)
    .where(and(eq(pantryItems.id, id), eq(pantryItems.userId, userId)));
  return item || undefined;
}

/**
 * Atomically create a pantry item from a grocery item and flag it as added.
 *
 * The cap is checked first, under the pantry lock, so a full pantry leaves the
 * grocery item unflagged. The flag is then claimed only while it is still
 * false, so a double tap or a retried request adds the item once.
 * Returns `undefined` when the item was already added (or is not in that list)
 * and `"limit_reached"` when the pantry is full.
 */
export async function addGroceryItemToPantryAtomically(
  item: InsertPantryItem,
  groceryItemId: number,
  groceryListId: number,
): Promise<PantryItem | undefined | "limit_reached"> {
  return db.transaction(async (tx) => {
    await holdUser(tx, item.userId);
    const room = await lockPantryAndGetRoom(tx, item.userId);
    if (room < 1) return "limit_reached";
    const [claimed] = await tx
      .update(groceryListItems)
      .set({ addedToPantry: true })
      .where(
        and(
          eq(groceryListItems.id, groceryItemId),
          eq(groceryListItems.groceryListId, groceryListId),
          // The column is nullable; NULL means not added yet.
          or(
            eq(groceryListItems.addedToPantry, false),
            isNull(groceryListItems.addedToPantry),
          ),
        ),
      )
      .returning({ id: groceryListItems.id });
    if (!claimed) return undefined;
    const [created] = await tx.insert(pantryItems).values(item).returning();
    return created;
  });
}

/**
 * Put a list's ticked items that are not in the pantry yet into it, and flag
 * them. Adds as many as fit under the cap, oldest first; the ones left out
 * stay unflagged, so they can be added later. Locks as the one-item add
 * above: the pantry, then the rows, so a repeat finds nothing left to add.
 * Returns `undefined` when the list is not the user's.
 */
export async function addTickedGroceryItemsToPantry(
  groceryListId: number,
  userId: string,
): Promise<{ added: number; left: number } | undefined> {
  return db.transaction(async (tx) => {
    await holdUser(tx, userId);
    const room = await lockPantryAndGetRoom(tx, userId);
    const [owned] = await tx
      .select({ id: groceryLists.id })
      .from(groceryLists)
      .where(
        and(
          eq(groceryLists.id, groceryListId),
          eq(groceryLists.userId, userId),
        ),
      );
    if (!owned) return undefined;
    const ticked = await tx
      .select()
      .from(groceryListItems)
      .where(
        and(
          eq(groceryListItems.groceryListId, groceryListId),
          eq(groceryListItems.isChecked, true),
          // The column is nullable; NULL means not added yet.
          or(
            eq(groceryListItems.addedToPantry, false),
            isNull(groceryListItems.addedToPantry),
          ),
        ),
      )
      .orderBy(groceryListItems.id)
      .for("update");
    const fitting = ticked.slice(0, room);
    if (fitting.length > 0) {
      await tx.insert(pantryItems).values(
        fitting.map((item) => ({
          userId,
          name: item.name,
          // The whole amount: a 2 × 500 g row is 1000 g in the pantry.
          quantity: groceryTotalAsString(item),
          unit: item.unit || null,
          category: item.category || "other",
          expiresAt: null,
        })),
      );
      await tx
        .update(groceryListItems)
        .set({ addedToPantry: true })
        .where(
          inArray(
            groceryListItems.id,
            fitting.map((item) => item.id),
          ),
        );
    }
    return { added: fitting.length, left: ticked.length - fitting.length };
  });
}

// ── Inside a caller's transaction (the Coach pantry card) ────────────
// The pantry screen's update and delete below do not take the advisory lock,
// so a card save reads each row FOR UPDATE before it compares and writes: a
// concurrent edit either waits for the save or is seen by it.

export async function getPantryItemForUpdate(
  tx: PantryTx,
  id: number,
  userId: string,
): Promise<PantryItem | undefined> {
  const [row] = await tx
    .select()
    .from(pantryItems)
    .where(and(eq(pantryItems.id, id), eq(pantryItems.userId, userId)))
    .for("update");
  return row;
}

export async function setPantryItemQuantityInTx(
  tx: PantryTx,
  id: number,
  userId: string,
  quantity: string | null,
): Promise<boolean> {
  const updated = await tx
    .update(pantryItems)
    .set({ quantity, updatedAt: new Date() })
    .where(and(eq(pantryItems.id, id), eq(pantryItems.userId, userId)))
    .returning({ id: pantryItems.id });
  return updated.length > 0;
}

export async function deletePantryItemInTx(
  tx: PantryTx,
  id: number,
  userId: string,
): Promise<boolean> {
  const deleted = await tx
    .delete(pantryItems)
    .where(and(eq(pantryItems.id, id), eq(pantryItems.userId, userId)))
    .returning({ id: pantryItems.id });
  return deleted.length > 0;
}

export type PantryItemUpdates = Partial<
  Pick<
    InsertPantryItem,
    "name" | "quantity" | "unit" | "category" | "expiresAt"
  >
>;

export async function updatePantryItem(
  id: number,
  userId: string,
  updates: PantryItemUpdates,
): Promise<PantryItem | undefined> {
  const [updated] = await db
    .update(pantryItems)
    .set({ ...updates, updatedAt: new Date() })
    .where(and(eq(pantryItems.id, id), eq(pantryItems.userId, userId)))
    .returning();
  return updated || undefined;
}

export async function deletePantryItem(
  id: number,
  userId: string,
): Promise<boolean> {
  const result = await db
    .delete(pantryItems)
    .where(and(eq(pantryItems.id, id), eq(pantryItems.userId, userId)))
    .returning({ id: pantryItems.id });
  return result.length > 0;
}

export async function getExpiringPantryItems(
  userId: string,
  withinDays: number,
): Promise<PantryItem[]> {
  const now = new Date();
  const deadline = new Date(now.getTime() + withinDays * 24 * 60 * 60 * 1000);

  return db
    .select()
    .from(pantryItems)
    .where(
      and(
        eq(pantryItems.userId, userId),
        sql`${pantryItems.expiresAt} IS NOT NULL`,
        lte(pantryItems.expiresAt, deadline),
        gte(pantryItems.expiresAt, now),
      ),
    )
    .orderBy(pantryItems.expiresAt);
}

/**
 * The user's items that expire at or after `from` and before `to`, soonest
 * first. The end is excluded so back-to-back windows share no item.
 */
export async function getPantryItemsExpiringBetween(
  userId: string,
  from: Date,
  to: Date,
): Promise<PantryItem[]> {
  return db
    .select()
    .from(pantryItems)
    .where(
      and(
        eq(pantryItems.userId, userId),
        gte(pantryItems.expiresAt, from),
        lt(pantryItems.expiresAt, to),
      ),
    )
    .orderBy(pantryItems.expiresAt, pantryItems.id);
}
