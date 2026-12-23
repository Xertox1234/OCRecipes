import {
  describe,
  it,
  expect,
  beforeEach,
  afterEach,
  afterAll,
  vi,
} from "vitest";
import {
  setupTestTransaction,
  rollbackTestTransaction,
  closeTestPool,
  createTestUser,
  getTestTx,
} from "../../../test/db-test-utils";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { eq } from "drizzle-orm";
import * as schema from "@shared/schema";

// Mock the db import so the storage functions use our test transaction
vi.mock("../../db", () => ({
  get db() {
    return getTestTx();
  },
}));

// Import after mocking
const {
  getPantryItems,
  getPantryItem,
  createPantryItemsUnderCap,
  MAX_PANTRY_ITEMS,
  updatePantryItem,
  deletePantryItem,
  getExpiringPantryItems,
  getPantryItemsExpiringBetween,
  addGroceryItemToPantryAtomically,
  addTickedGroceryItemsToPantry,
} = await import("../pantry");

let tx: NodePgDatabase<typeof schema>;
let testUser: schema.User;

/** Fixture insert that bypasses the cap (only for seeding rows). */
async function createPantryItem(
  values: schema.InsertPantryItem,
): Promise<schema.PantryItem> {
  const [row] = await tx.insert(schema.pantryItems).values(values).returning();
  return row;
}

/** Seed `n` pantry rows directly (one bulk insert). */
async function seedPantry(userId: string, n: number): Promise<void> {
  await tx.insert(schema.pantryItems).values(
    Array.from({ length: n }, (_, i) => ({
      userId,
      name: `Seed ${i}`,
      quantity: "1",
    })),
  );
}

async function pantryCount(userId: string): Promise<number> {
  const rows = await tx
    .select({ id: schema.pantryItems.id })
    .from(schema.pantryItems)
    .where(eq(schema.pantryItems.userId, userId));
  return rows.length;
}

describe("pantry storage", () => {
  beforeEach(async () => {
    tx = await setupTestTransaction();
    testUser = await createTestUser(tx);
  });

  afterEach(async () => {
    await rollbackTestTransaction();
  });

  afterAll(async () => {
    await closeTestPool();
  });

  // ==========================================================================
  // PANTRY ITEMS
  // ==========================================================================

  describe("createPantryItemsUnderCap", () => {
    const row = (name: string): schema.InsertPantryItem => ({
      userId: testUser.id,
      name,
      quantity: "1",
    });

    it("inserts everything when it fits", async () => {
      const { created, skipped } = await createPantryItemsUnderCap(
        testUser.id,
        [row("A"), row("B")],
      );
      expect(created).toHaveLength(2);
      expect(skipped).toBe(0);
    });

    it("returns nothing for an empty batch", async () => {
      const result = await createPantryItemsUnderCap(testUser.id, []);
      expect(result).toEqual({ created: [], skipped: 0 });
    });

    it("rejects a single insert once the pantry is full", async () => {
      await seedPantry(testUser.id, MAX_PANTRY_ITEMS);
      const { created, skipped } = await createPantryItemsUnderCap(
        testUser.id,
        [row("Over")],
      );
      expect(created).toHaveLength(0);
      expect(skipped).toBe(1);
      expect(await pantryCount(testUser.id)).toBe(MAX_PANTRY_ITEMS);
    });

    it("adds what fits when a batch crosses the cap, in order", async () => {
      await seedPantry(testUser.id, MAX_PANTRY_ITEMS - 2);
      const { created, skipped } = await createPantryItemsUnderCap(
        testUser.id,
        [row("First"), row("Second"), row("Third"), row("Fourth")],
      );
      expect(created.map((c) => c.name)).toEqual(["First", "Second"]);
      expect(skipped).toBe(2);
      expect(await pantryCount(testUser.id)).toBe(MAX_PANTRY_ITEMS);
    });

    it("counts only the calling user's items", async () => {
      const other = await createTestUser(tx);
      await seedPantry(other.id, MAX_PANTRY_ITEMS);
      const { created } = await createPantryItemsUnderCap(testUser.id, [
        row("Mine"),
      ]);
      expect(created).toHaveLength(1);
    });
  });

  describe("createPantryItem fixture", () => {
    it("creates a pantry item and returns it", async () => {
      const item = await createPantryItem({
        userId: testUser.id,
        name: "Olive Oil",
        quantity: "1",
        unit: "bottle",
        category: "oils",
      });

      expect(item.id).toBeDefined();
      expect(item.name).toBe("Olive Oil");
      expect(item.userId).toBe(testUser.id);
      expect(item.addedAt).toBeInstanceOf(Date);
    });
  });

  describe("getPantryItems", () => {
    it("returns pantry items for the user", async () => {
      await createPantryItem({
        userId: testUser.id,
        name: "Salt",
        category: "spices",
      });
      await createPantryItem({
        userId: testUser.id,
        name: "Pepper",
        category: "spices",
      });

      const items = await getPantryItems(testUser.id);
      expect(items).toHaveLength(2);
    });

    it("does not return items from other users", async () => {
      const otherUser = await createTestUser(tx);
      await createPantryItem({
        userId: otherUser.id,
        name: "Secret Spice",
      });

      const items = await getPantryItems(testUser.id);
      expect(items).toHaveLength(0);
    });

    it("respects limit parameter", async () => {
      for (let i = 0; i < 5; i++) {
        await createPantryItem({
          userId: testUser.id,
          name: `Item ${i}`,
        });
      }

      const items = await getPantryItems(testUser.id, 3);
      expect(items).toHaveLength(3);
    });
  });

  describe("getPantryItem", () => {
    it("returns the item for the correct user", async () => {
      const created = await createPantryItem({
        userId: testUser.id,
        name: "Flour",
      });

      const found = await getPantryItem(created.id, testUser.id);
      expect(found).toBeDefined();
      expect(found!.name).toBe("Flour");
    });

    it("returns undefined for a different user (IDOR)", async () => {
      const otherUser = await createTestUser(tx);
      const created = await createPantryItem({
        userId: testUser.id,
        name: "Flour",
      });

      const found = await getPantryItem(created.id, otherUser.id);
      expect(found).toBeUndefined();
    });
  });

  describe("updatePantryItem", () => {
    it("updates a pantry item and sets updatedAt", async () => {
      const item = await createPantryItem({
        userId: testUser.id,
        name: "Old Name",
        quantity: "1",
      });

      const updated = await updatePantryItem(item.id, testUser.id, {
        name: "New Name",
        quantity: "5",
      });

      expect(updated).toBeDefined();
      expect(updated!.name).toBe("New Name");
      expect(updated!.quantity).toBe("5.00");
      expect(updated!.updatedAt.getTime()).toBeGreaterThanOrEqual(
        item.addedAt.getTime(),
      );
    });

    it("returns undefined when another user tries to update (IDOR)", async () => {
      const otherUser = await createTestUser(tx);
      const item = await createPantryItem({
        userId: testUser.id,
        name: "Protected",
      });

      const result = await updatePantryItem(item.id, otherUser.id, {
        name: "Hacked",
      });
      expect(result).toBeUndefined();

      const original = await getPantryItem(item.id, testUser.id);
      expect(original!.name).toBe("Protected");
    });
  });

  describe("deletePantryItem", () => {
    it("deletes the item and returns true", async () => {
      const item = await createPantryItem({
        userId: testUser.id,
        name: "Delete Me",
      });

      const deleted = await deletePantryItem(item.id, testUser.id);
      expect(deleted).toBe(true);

      const found = await getPantryItem(item.id, testUser.id);
      expect(found).toBeUndefined();
    });

    it("returns false when another user tries to delete (IDOR)", async () => {
      const otherUser = await createTestUser(tx);
      const item = await createPantryItem({
        userId: testUser.id,
        name: "Protected",
      });

      const deleted = await deletePantryItem(item.id, otherUser.id);
      expect(deleted).toBe(false);

      const found = await getPantryItem(item.id, testUser.id);
      expect(found).toBeDefined();
    });

    it("returns false for non-existent item", async () => {
      const deleted = await deletePantryItem(999999, testUser.id);
      expect(deleted).toBe(false);
    });
  });

  describe("getPantryItemsExpiringBetween", () => {
    const from = new Date("2026-11-25T16:00:00Z");
    const to = new Date("2026-11-26T16:00:00Z");

    it("returns the user's items that expire in the window, soonest first", async () => {
      const other = await createTestUser(tx);
      await tx.insert(schema.pantryItems).values([
        {
          userId: testUser.id,
          name: "Late",
          expiresAt: new Date("2026-11-26T15:59:59Z"),
        },
        { userId: testUser.id, name: "At start", expiresAt: from },
        { userId: testUser.id, name: "At end", expiresAt: to },
        {
          userId: testUser.id,
          name: "Before",
          expiresAt: new Date("2026-11-25T15:59:59Z"),
        },
        { userId: testUser.id, name: "No date" },
        { userId: other.id, name: "Someone else's", expiresAt: from },
      ]);

      const rows = await getPantryItemsExpiringBetween(testUser.id, from, to);
      // The start is included and the end is not, so back-to-back daily
      // windows never name the same item twice.
      expect(rows.map((r) => r.name)).toEqual(["At start", "Late"]);
    });
  });

  describe("getExpiringPantryItems", () => {
    it("returns items expiring within the given number of days", async () => {
      const soonExpiry = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000); // 2 days
      const laterExpiry = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000); // 30 days

      await createPantryItem({
        userId: testUser.id,
        name: "Expiring Soon",
        expiresAt: soonExpiry,
      });
      await createPantryItem({
        userId: testUser.id,
        name: "Expires Later",
        expiresAt: laterExpiry,
      });
      await createPantryItem({
        userId: testUser.id,
        name: "No Expiry",
      });

      const expiring = await getExpiringPantryItems(testUser.id, 7);
      expect(expiring).toHaveLength(1);
      expect(expiring[0].name).toBe("Expiring Soon");
    });

    it("does not return already expired items", async () => {
      const pastExpiry = new Date(Date.now() - 1 * 24 * 60 * 60 * 1000); // yesterday

      await createPantryItem({
        userId: testUser.id,
        name: "Already Expired",
        expiresAt: pastExpiry,
      });

      const expiring = await getExpiringPantryItems(testUser.id, 7);
      expect(expiring).toHaveLength(0);
    });

    it("does not return expiring items from other users", async () => {
      const otherUser = await createTestUser(tx);
      const soonExpiry = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000);

      await createPantryItem({
        userId: otherUser.id,
        name: "Other User Expiring",
        expiresAt: soonExpiry,
      });

      const expiring = await getExpiringPantryItems(testUser.id, 7);
      expect(expiring).toHaveLength(0);
    });
  });

  describe("addGroceryItemToPantryAtomically", () => {
    async function makeGroceryItem() {
      const [list] = await tx
        .insert(schema.groceryLists)
        .values({
          userId: testUser.id,
          title: "Week",
          dateRangeStart: "2026-10-26",
          dateRangeEnd: "2026-11-01",
        })
        .returning();
      const [item] = await tx
        .insert(schema.groceryListItems)
        .values({ groceryListId: list.id, name: "Rice" })
        .returning();
      return { listId: list.id, itemId: item.id };
    }

    const pantryFields = () => ({
      userId: testUser.id,
      name: "Rice",
      quantity: null,
      unit: null,
      category: "other",
      expiresAt: null,
    });

    it("creates the pantry item and flags the grocery item", async () => {
      const { listId, itemId } = await makeGroceryItem();

      const created = await addGroceryItemToPantryAtomically(
        pantryFields(),
        itemId,
        listId,
      );

      expect(created).toMatchObject({ name: "Rice" });
      const [item] = await tx
        .select()
        .from(schema.groceryListItems)
        .where(eq(schema.groceryListItems.id, itemId));
      expect(item.addedToPantry).toBe(true);
    });

    it("refuses a full pantry and leaves the grocery item unflagged", async () => {
      const { listId, itemId } = await makeGroceryItem();
      await seedPantry(testUser.id, MAX_PANTRY_ITEMS);

      const result = await addGroceryItemToPantryAtomically(
        pantryFields(),
        itemId,
        listId,
      );

      expect(result).toBe("limit_reached");
      expect(await pantryCount(testUser.id)).toBe(MAX_PANTRY_ITEMS);
      const [item] = await tx
        .select()
        .from(schema.groceryListItems)
        .where(eq(schema.groceryListItems.id, itemId));
      expect(item.addedToPantry).not.toBe(true);
    });

    // A double tap or a retried request must not add the item twice
    // (audit 2026-10-29 M-data-7).
    it("adds an item already added to the pantry only once", async () => {
      const { listId, itemId } = await makeGroceryItem();

      await addGroceryItemToPantryAtomically(pantryFields(), itemId, listId);
      const second = await addGroceryItemToPantryAtomically(
        pantryFields(),
        itemId,
        listId,
      );

      expect(second).toBeUndefined();
      const pantry = await getPantryItems(testUser.id);
      expect(pantry.filter((p) => p.name === "Rice")).toHaveLength(1);
    });
  });

  describe("addTickedGroceryItemsToPantry", () => {
    async function makeList(
      items: Omit<schema.InsertGroceryListItem, "groceryListId">[],
      userId = testUser.id,
    ) {
      const [list] = await tx
        .insert(schema.groceryLists)
        .values({
          userId,
          title: "Week",
          dateRangeStart: "2026-10-26",
          dateRangeEnd: "2026-11-01",
        })
        .returning();
      await tx
        .insert(schema.groceryListItems)
        .values(items.map((item) => ({ ...item, groceryListId: list.id })));
      return list.id;
    }
    const flagged = async (listId: number) =>
      (
        await tx
          .select()
          .from(schema.groceryListItems)
          .where(eq(schema.groceryListItems.groceryListId, listId))
          .orderBy(schema.groceryListItems.id)
      )
        .filter((i) => i.addedToPantry)
        .map((i) => i.name);

    it("adds only the ticked items not there yet, whole amounts", async () => {
      const listId = await makeList([
        {
          name: "Mince",
          quantity: "500",
          unit: "g",
          count: 2,
          category: "meat",
          isChecked: true,
        },
        // The flag is nullable: NULL means not added yet.
        { name: "Salt", isChecked: true, addedToPantry: null },
        { name: "Milk", isChecked: false },
        { name: "Rice", isChecked: true, addedToPantry: true },
      ]);

      expect(await addTickedGroceryItemsToPantry(listId, testUser.id)).toEqual({
        added: 2,
        left: 0,
      });

      const pantry = await getPantryItems(testUser.id);
      expect(pantry.map((p) => p.name).sort()).toEqual(["Mince", "Salt"]);
      expect(pantry.find((p) => p.name === "Mince")).toMatchObject({
        quantity: "1000.00",
        unit: "g",
        category: "meat",
        expiresAt: null,
      });
      expect(await flagged(listId)).toEqual(["Mince", "Salt", "Rice"]);
    });

    it("adds nothing the second time", async () => {
      const listId = await makeList([{ name: "Salt", isChecked: true }]);
      await addTickedGroceryItemsToPantry(listId, testUser.id);
      expect(await addTickedGroceryItemsToPantry(listId, testUser.id)).toEqual({
        added: 0,
        left: 0,
      });
      expect(await pantryCount(testUser.id)).toBe(1);
    });

    it("adds what fits, and leaves the rest to be added later", async () => {
      await seedPantry(testUser.id, MAX_PANTRY_ITEMS - 1);
      const listId = await makeList([
        { name: "Salt", isChecked: true },
        { name: "Flour", isChecked: true },
        { name: "Sugar", isChecked: true },
      ]);
      expect(await addTickedGroceryItemsToPantry(listId, testUser.id)).toEqual({
        added: 1,
        left: 2,
      });
      expect(await pantryCount(testUser.id)).toBe(MAX_PANTRY_ITEMS);
      expect(await flagged(listId)).toEqual(["Salt"]);
    });

    it("never touches another user's list", async () => {
      const other = await createTestUser(tx);
      const listId = await makeList(
        [{ name: "Salt", isChecked: true }],
        other.id,
      );
      expect(
        await addTickedGroceryItemsToPantry(listId, testUser.id),
      ).toBeUndefined();
      expect(await flagged(listId)).toEqual([]);
      expect(await pantryCount(testUser.id)).toBe(0);
      expect(await pantryCount(other.id)).toBe(0);
    });
  });
});
