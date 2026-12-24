/**
 * Grocery amounts against a real Postgres (smarter grocery list, slice 3):
 * the re-add bump under the per-list lock, remembered amounts and the amount
 * update. Like `grocery-list-items.concurrent.test.ts`, this does NOT mock
 * `../../db` or use the savepoint harness: parallel calls check out distinct
 * pool connections, so the race test is a real race. Rows are committed and
 * cleaned up in `afterAll` (lists, items and defaults cascade from users).
 */
import { describe, it, expect, afterAll } from "vitest";
import { asc, eq } from "drizzle-orm";
import crypto from "node:crypto";
import { db, pool } from "../../db";
import {
  users,
  groceryLists,
  groceryListItems,
  userGroceryDefaults,
} from "@shared/schema";
import {
  addGroceryItemWithBump,
  updateGroceryListItemAmountForUser,
} from "../grocery-list-amounts";
import { MAX_GROCERY_LIST_ITEMS } from "../grocery-lists";
import { MAX_REMEMBERED_GROCERY_AMOUNTS } from "@shared/constants/grocery";
import { GroceryListNotFoundError } from "../grocery-list-errors";

const createdUserIds: string[] = [];

async function createUser(): Promise<string> {
  const [user] = await db
    .insert(users)
    .values({
      username: `grocery_amt_${crypto.randomUUID()}`,
      email: `grocery_amt_${crypto.randomUUID()}@test.invalid`,
      password: "hashed_password_placeholder",
    })
    .returning({ id: users.id });
  createdUserIds.push(user.id);
  return user.id;
}

async function createList(userId: string): Promise<number> {
  const [list] = await db
    .insert(groceryLists)
    .values({
      userId,
      title: "Amounts test",
      dateRangeStart: "2026-12-15",
      dateRangeEnd: "2026-12-21",
    })
    .returning({ id: groceryLists.id });
  return list.id;
}

async function rows(listId: number) {
  return db
    .select()
    .from(groceryListItems)
    .where(eq(groceryListItems.groceryListId, listId))
    .orderBy(asc(groceryListItems.id));
}

const milk2L = {
  name: "Milk",
  quantity: 2,
  unit: "L",
  count: 1,
  category: "dairy",
};

afterAll(async () => {
  for (const userId of createdUserIds) {
    await db.delete(users).where(eq(users.id, userId));
  }
  await pool.end();
}, 60_000);

describe("addGroceryItemWithBump", () => {
  it("inserts a new manual line when nothing matches", async () => {
    const userId = await createUser();
    const listId = await createList(userId);
    const result = await addGroceryItemWithBump(listId, userId, milk2L);
    expect(result.kind).toBe("inserted");
    const [row] = await rows(listId);
    expect(row).toMatchObject({
      name: "Milk",
      quantity: "2.00",
      unit: "L",
      count: 1,
      category: "dairy",
      isManual: true,
    });
  });

  it("bumps the matching row instead of adding a line, and unticks it", async () => {
    const userId = await createUser();
    const listId = await createList(userId);
    await addGroceryItemWithBump(listId, userId, milk2L);
    const [first] = await rows(listId);
    await db
      .update(groceryListItems)
      .set({ isChecked: true, checkedAt: new Date(), addedToPantry: true })
      .where(eq(groceryListItems.id, first.id));

    const result = await addGroceryItemWithBump(listId, userId, {
      ...milk2L,
      name: "milk",
    });
    expect(result.kind).toBe("bumped");
    const all = await rows(listId);
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({
      count: 2,
      quantity: "2.00",
      isChecked: false,
      checkedAt: null,
      addedToPantry: false,
    });
  });

  it("adds non-measured quantities, counting a missing amount as 1", async () => {
    const userId = await createUser();
    const listId = await createList(userId);
    const sauce = {
      name: "Bob's Red Sauce",
      quantity: null,
      unit: null,
      count: 1,
      category: "other",
    };
    await addGroceryItemWithBump(listId, userId, sauce);
    await addGroceryItemWithBump(listId, userId, sauce);
    const all = await rows(listId);
    expect(all).toHaveLength(1);
    expect(all[0].quantity).toBe("2.00");
  });

  it("makes a second line when the amounts can't combine", async () => {
    const userId = await createUser();
    const listId = await createList(userId);
    await addGroceryItemWithBump(listId, userId, milk2L);
    await addGroceryItemWithBump(listId, userId, {
      ...milk2L,
      quantity: 2,
      unit: "carton",
    });
    expect(await rows(listId)).toHaveLength(2);
  });

  it("only bumps rows on the same list", async () => {
    const userId = await createUser();
    const listA = await createList(userId);
    const listB = await createList(userId);
    await addGroceryItemWithBump(listA, userId, milk2L);
    await addGroceryItemWithBump(listB, userId, milk2L);
    expect((await rows(listA))[0].count).toBe(1);
    expect((await rows(listB))[0].count).toBe(1);
  });

  it("adds of the same item at once end as one row, counting every add", async () => {
    const userId = await createUser();
    const listId = await createList(userId);
    // Open the connections first: otherwise each add finishes before the
    // next connection is ready, and the adds never overlap.
    const clients = await Promise.all(
      Array.from({ length: 10 }, () => pool.connect()),
    );
    clients.forEach((c) => c.release());
    await Promise.all(
      Array.from({ length: 10 }, () =>
        addGroceryItemWithBump(listId, userId, milk2L),
      ),
    );
    const all = await rows(listId);
    expect(all).toHaveLength(1);
    expect(all[0].count).toBe(10);
  });

  it("fills a remembered amount only when no row matches", async () => {
    const userId = await createUser();
    const listId = await createList(userId);
    await db.insert(userGroceryDefaults).values({
      userId,
      nameKey: "milk",
      quantity: "1",
      unit: "L",
      count: 1,
    });
    const first = await addGroceryItemWithBump(listId, userId, {
      ...milk2L,
      quantity: null,
      unit: null,
    });
    expect(first).toMatchObject({ kind: "inserted", usedDefault: true });
    expect((await rows(listId))[0]).toMatchObject({
      quantity: "1.00",
      unit: "L",
    });

    // Now a row matches: one more pack, not a second line with the default.
    const second = await addGroceryItemWithBump(listId, userId, {
      ...milk2L,
      quantity: null,
      unit: null,
    });
    expect(second).toMatchObject({ kind: "bumped", usedDefault: false });
    const all = await rows(listId);
    expect(all).toHaveLength(1);
    expect(all[0].count).toBe(2);
  });

  it("keeps the unit an add sent rather than a remembered amount", async () => {
    const userId = await createUser();
    const listId = await createList(userId);
    await db.insert(userGroceryDefaults).values({
      userId,
      nameKey: "milk",
      quantity: "2",
      unit: "L",
    });
    const result = await addGroceryItemWithBump(listId, userId, {
      ...milk2L,
      quantity: null,
      unit: "carton",
    });
    expect(result).toMatchObject({ kind: "inserted", usedDefault: false });
    expect((await rows(listId))[0]).toMatchObject({
      quantity: null,
      unit: "carton",
    });
  });

  it("never reads another user's remembered amount", async () => {
    const other = await createUser();
    await db.insert(userGroceryDefaults).values({
      userId: other,
      nameKey: "milk",
      quantity: "4",
      unit: "L",
      count: 1,
    });
    const userId = await createUser();
    const listId = await createList(userId);
    await addGroceryItemWithBump(listId, userId, {
      ...milk2L,
      quantity: null,
      unit: null,
    });
    expect((await rows(listId))[0].quantity).toBeNull();
  });

  it("bumps on a full list but refuses a new line there", async () => {
    const userId = await createUser();
    const listId = await createList(userId);
    await db.insert(groceryListItems).values(
      Array.from({ length: MAX_GROCERY_LIST_ITEMS }, (_, i) => ({
        groceryListId: listId,
        name: i === 0 ? "Milk" : `Seed ${i}`,
        quantity: i === 0 ? "2" : null,
        unit: i === 0 ? "L" : null,
      })),
    );
    expect(await addGroceryItemWithBump(listId, userId, milk2L)).toMatchObject({
      kind: "bumped",
    });
    expect(
      await addGroceryItemWithBump(listId, userId, {
        ...milk2L,
        name: "Bread",
      }),
    ).toEqual({ kind: "full" });
  });

  it("refuses another user's list", async () => {
    const owner = await createUser();
    const listId = await createList(owner);
    const intruder = await createUser();
    await expect(
      addGroceryItemWithBump(listId, intruder, milk2L),
    ).rejects.toBeInstanceOf(GroceryListNotFoundError);
    expect(await rows(listId)).toHaveLength(0);
  });
});

describe("updateGroceryListItemAmountForUser", () => {
  it("sets the absolute amount", async () => {
    const userId = await createUser();
    const listId = await createList(userId);
    await addGroceryItemWithBump(listId, userId, milk2L);
    const [row] = await rows(listId);
    const updated = await updateGroceryListItemAmountForUser(
      row.id,
      listId,
      userId,
      { quantity: 2, unit: "L", count: 3 },
    );
    expect(updated).toMatchObject({ count: 3, quantity: "2.00", unit: "L" });
    expect(
      await db
        .select()
        .from(userGroceryDefaults)
        .where(eq(userGroceryDefaults.userId, userId)),
    ).toHaveLength(0);
  });

  it("a bigger amount on a ticked row unticks it and clears its pantry flag", async () => {
    const userId = await createUser();
    const listId = await createList(userId);
    await addGroceryItemWithBump(listId, userId, {
      ...milk2L,
      name: "Mince",
      quantity: 500,
      unit: "g",
    });
    const [row] = await rows(listId);
    await db
      .update(groceryListItems)
      .set({ isChecked: true, checkedAt: new Date(), addedToPantry: true })
      .where(eq(groceryListItems.id, row.id));
    const updated = await updateGroceryListItemAmountForUser(
      row.id,
      listId,
      userId,
      { quantity: 500, unit: "g", count: 2 },
    );
    expect(updated).toMatchObject({
      count: 2,
      isChecked: false,
      checkedAt: null,
      addedToPantry: false,
    });
  });

  it("a smaller or equal amount leaves a ticked row ticked", async () => {
    const userId = await createUser();
    const listId = await createList(userId);
    await addGroceryItemWithBump(listId, userId, {
      ...milk2L,
      name: "Mince",
      quantity: 500,
      unit: "g",
      count: 3,
    });
    const [row] = await rows(listId);
    await db
      .update(groceryListItems)
      .set({ isChecked: true, addedToPantry: true })
      .where(eq(groceryListItems.id, row.id));
    const updated = await updateGroceryListItemAmountForUser(
      row.id,
      listId,
      userId,
      { quantity: 500, unit: "g", count: 2 },
    );
    expect(updated).toMatchObject({ isChecked: true, addedToPantry: true });
  });

  it("keeps count 1 on amounts that aren't measured", async () => {
    const userId = await createUser();
    const listId = await createList(userId);
    await addGroceryItemWithBump(listId, userId, {
      ...milk2L,
      name: "Beans",
      quantity: 3,
      unit: "can",
      count: 4,
    });
    const [row] = await rows(listId);
    expect(row.count).toBe(1);
    const updated = await updateGroceryListItemAmountForUser(
      row.id,
      listId,
      userId,
      { quantity: 3, unit: "can", count: 4 },
      { remember: true },
    );
    expect(updated?.count).toBe(1);
    const [saved] = await db
      .select()
      .from(userGroceryDefaults)
      .where(eq(userGroceryDefaults.userId, userId));
    expect(saved.count).toBe(1);
  });

  it("remembers a picked amount under the item's match key, overwriting", async () => {
    const userId = await createUser();
    const listId = await createList(userId);
    await addGroceryItemWithBump(listId, userId, {
      ...milk2L,
      name: "Apples",
      quantity: null,
      unit: null,
    });
    const [row] = await rows(listId);
    await updateGroceryListItemAmountForUser(
      row.id,
      listId,
      userId,
      { quantity: 1, unit: "bag", count: 1 },
      { remember: true },
    );
    await updateGroceryListItemAmountForUser(
      row.id,
      listId,
      userId,
      { quantity: 6, unit: null, count: 1 },
      { remember: true },
    );
    const defaults = await db
      .select()
      .from(userGroceryDefaults)
      .where(eq(userGroceryDefaults.userId, userId));
    expect(defaults).toHaveLength(1);
    expect(defaults[0]).toMatchObject({
      nameKey: "apple",
      quantity: "6.00",
      unit: null,
      count: 1,
    });
  });

  it("changes nothing on another user's list", async () => {
    const owner = await createUser();
    const listId = await createList(owner);
    await addGroceryItemWithBump(listId, owner, milk2L);
    const [row] = await rows(listId);
    const intruder = await createUser();
    expect(
      await updateGroceryListItemAmountForUser(
        row.id,
        listId,
        intruder,
        { quantity: 9, unit: "L", count: 9 },
        { remember: true },
      ),
    ).toBeNull();
    expect((await rows(listId))[0].count).toBe(1);
    expect(
      await db
        .select()
        .from(userGroceryDefaults)
        .where(eq(userGroceryDefaults.userId, intruder)),
    ).toHaveLength(0);
  });
});

describe("the cap on remembered amounts", () => {
  /**
   * `seed-0` is the least recently updated, a minute before `seed-1`. Rows go
   * in newest first, so a prune ordered by id would drop the wrong one.
   */
  async function fillToCap(userId: string) {
    const start = Date.parse("2026-01-01T00:00:00Z");
    await db.insert(userGroceryDefaults).values(
      Array.from({ length: MAX_REMEMBERED_GROCERY_AMOUNTS }, (_, i) => ({
        userId,
        nameKey: `seed-${i}`,
        quantity: "1",
        updatedAt: new Date(start + i * 60_000),
      })).reverse(),
    );
  }

  async function rememberedKeys(userId: string) {
    const saved = await db
      .select({ nameKey: userGroceryDefaults.nameKey })
      .from(userGroceryDefaults)
      .where(eq(userGroceryDefaults.userId, userId));
    return new Set(saved.map((row) => row.nameKey));
  }

  async function remember(userId: string, listId: number, name: string) {
    const added = await addGroceryItemWithBump(listId, userId, {
      ...milk2L,
      name,
    });
    if (added.kind === "full") throw new Error("list is full");
    return updateGroceryListItemAmountForUser(
      added.item.id,
      listId,
      userId,
      { quantity: 3, unit: "L", count: 1 },
      { remember: true },
    );
  }

  it("drops the least recently updated amount and keeps the new one", async () => {
    const userId = await createUser();
    const listId = await createList(userId);
    await fillToCap(userId);

    expect(await remember(userId, listId, "Milk")).not.toBeNull();

    const keys = await rememberedKeys(userId);
    expect(keys.size).toBe(MAX_REMEMBERED_GROCERY_AMOUNTS);
    expect(keys.has("milk")).toBe(true);
    expect(keys.has("seed-0")).toBe(false);
    expect(keys.has("seed-1")).toBe(true);
  });

  it("drops nothing when a name already held is saved again", async () => {
    const userId = await createUser();
    const listId = await createList(userId);
    await fillToCap(userId);

    await remember(userId, listId, "seed-7");

    const keys = await rememberedKeys(userId);
    expect(keys.size).toBe(MAX_REMEMBERED_GROCERY_AMOUNTS);
    expect(keys.has("seed-0")).toBe(true);
  });

  it("never drops another user's amounts", async () => {
    const other = await createUser();
    await fillToCap(other);
    const userId = await createUser();
    const listId = await createList(userId);
    await fillToCap(userId);

    await remember(userId, listId, "Milk");

    const keys = await rememberedKeys(other);
    expect(keys.size).toBe(MAX_REMEMBERED_GROCERY_AMOUNTS);
    expect(keys.has("seed-0")).toBe(true);
  });

  it("stays at the cap when several new amounts are saved at once", async () => {
    const userId = await createUser();
    const listId = await createList(userId);
    await fillToCap(userId);
    const items = await db
      .insert(groceryListItems)
      .values(
        Array.from({ length: 8 }, (_, i) => ({
          groceryListId: listId,
          name: `Fresh ${i}`,
        })),
      )
      .returning({ id: groceryListItems.id });
    // Open the connections first, or the saves never overlap.
    const clients = await Promise.all(
      Array.from({ length: 8 }, () => pool.connect()),
    );
    clients.forEach((c) => c.release());

    await Promise.all(
      items.map((item) =>
        updateGroceryListItemAmountForUser(
          item.id,
          listId,
          userId,
          { quantity: 3, unit: "L", count: 1 },
          { remember: true },
        ),
      ),
    );

    expect((await rememberedKeys(userId)).size).toBe(
      MAX_REMEMBERED_GROCERY_AMOUNTS,
    );
  });
});
