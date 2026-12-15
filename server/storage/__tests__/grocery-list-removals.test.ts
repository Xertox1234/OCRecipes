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
import type * as schema from "@shared/schema";
import { MAX_GROCERY_LIST_ITEMS } from "@shared/constants/grocery";

vi.mock("../../db", () => ({
  get db() {
    return getTestTx();
  },
}));

const {
  createGroceryList,
  insertGroceryListItemsUnderCap,
  getGroceryListWithItems,
} = await import("../grocery-lists");
const {
  removeGroceryListItemForUser,
  clearGroceryListItemsForUser,
  restoreGroceryListItemsForUser,
} = await import("../grocery-list-removals");

let owner: schema.User;
let stranger: schema.User;
let listId: number;
let milk: schema.GroceryListItem;
let eggs: schema.GroceryListItem;
let bread: schema.GroceryListItem;

describe("grocery-list-removals storage", () => {
  beforeEach(async () => {
    const tx = await setupTestTransaction();
    owner = await createTestUser(tx);
    stranger = await createTestUser(tx);
    const list = await createGroceryList({
      userId: owner.id,
      title: "Week",
      dateRangeStart: "2026-12-14",
      dateRangeEnd: "2026-12-20",
    });
    listId = list.id;
    const { created } = await insertGroceryListItemsUnderCap(listId, owner.id, [
      {
        name: "Milk",
        quantity: "2",
        unit: "L",
        // 2 × 2 L: Undo must bring the packs back too.
        count: 2,
        category: "dairy",
        isManual: true,
      },
      {
        name: "Eggs",
        quantity: "12",
        unit: null,
        category: "dairy",
        isChecked: true,
      },
      {
        name: "Bread",
        quantity: null,
        unit: null,
        category: "bakery",
        isChecked: true,
      },
    ]);
    [milk, eggs, bread] = created;
  });

  afterEach(async () => {
    await rollbackTestTransaction();
  });

  afterAll(async () => {
    await closeTestPool();
  });

  describe("removeGroceryListItemForUser", () => {
    it("deletes the item and returns the full row, for Undo", async () => {
      const removed = await removeGroceryListItemForUser(
        milk.id,
        listId,
        owner.id,
      );
      expect(removed).toEqual(milk);
      const list = await getGroceryListWithItems(listId, owner.id);
      expect(list?.items.map((i) => i.name).sort()).toEqual(["Bread", "Eggs"]);
    });

    it("deletes nothing for the wrong user", async () => {
      const removed = await removeGroceryListItemForUser(
        milk.id,
        listId,
        stranger.id,
      );
      expect(removed).toBeNull();
      const list = await getGroceryListWithItems(listId, owner.id);
      expect(list?.items).toHaveLength(3);
    });

    it("deletes nothing when the item is on another list", async () => {
      const other = await createGroceryList({
        userId: owner.id,
        title: "Other",
        dateRangeStart: "2026-12-14",
        dateRangeEnd: "2026-12-20",
      });
      const removed = await removeGroceryListItemForUser(
        milk.id,
        other.id,
        owner.id,
      );
      expect(removed).toBeNull();
    });

    it("returns null for an item already gone", async () => {
      await removeGroceryListItemForUser(milk.id, listId, owner.id);
      expect(
        await removeGroceryListItemForUser(milk.id, listId, owner.id),
      ).toBeNull();
    });
  });

  describe("clearGroceryListItemsForUser", () => {
    it("clear ticked leaves the unticked rows and returns the cleared ones", async () => {
      const cleared = await clearGroceryListItemsForUser(
        listId,
        owner.id,
        "checked",
      );
      expect(cleared.map((i) => i.id).sort()).toEqual(
        [eggs.id, bread.id].sort(),
      );
      expect(cleared.find((i) => i.id === eggs.id)).toEqual(eggs);
      const list = await getGroceryListWithItems(listId, owner.id);
      expect(list?.items.map((i) => i.name)).toEqual(["Milk"]);
    });

    it("clear all empties the list but keeps the list", async () => {
      const cleared = await clearGroceryListItemsForUser(
        listId,
        owner.id,
        "all",
      );
      expect(cleared).toHaveLength(3);
      const list = await getGroceryListWithItems(listId, owner.id);
      expect(list?.items).toEqual([]);
    });

    it("clear then restore brings every row back exactly, original ids too", async () => {
      const cleared = await clearGroceryListItemsForUser(
        listId,
        owner.id,
        "all",
      );
      const { restored, skipped } = await restoreGroceryListItemsForUser(
        listId,
        owner.id,
        cleared,
      );
      expect(skipped).toBe(0);
      const list = await getGroceryListWithItems(listId, owner.id);
      const byId = (a: schema.GroceryListItem, b: schema.GroceryListItem) =>
        a.id - b.id;
      expect([...(list?.items ?? [])].sort(byId)).toEqual(
        [milk, eggs, bread].sort(byId),
      );
      expect(restored).toHaveLength(3);
    });

    it("clears nothing for the wrong user", async () => {
      expect(
        await clearGroceryListItemsForUser(listId, stranger.id, "all"),
      ).toEqual([]);
      const list = await getGroceryListWithItems(listId, owner.id);
      expect(list?.items).toHaveLength(3);
    });
  });

  describe("restoreGroceryListItemsForUser", () => {
    it("puts a removed row back under its own id and fields", async () => {
      const removed = await removeGroceryListItemForUser(
        eggs.id,
        listId,
        owner.id,
      );
      const { restored } = await restoreGroceryListItemsForUser(
        listId,
        owner.id,
        [removed!],
      );
      expect(restored).toEqual([eggs]);
    });

    // `skipped` counts only rows the full list had no room for: the phone
    // shows it as "list full", so a row already back is not counted.
    it("leaves a row that is already back alone, and doesn't call it skipped", async () => {
      const { restored, skipped } = await restoreGroceryListItemsForUser(
        listId,
        owner.id,
        [milk],
      );
      expect(restored).toEqual([]);
      expect(skipped).toBe(0);
    });

    it("refuses an id the database has never handed out", async () => {
      const { restored, skipped } = await restoreGroceryListItemsForUser(
        listId,
        owner.id,
        [{ ...milk, id: milk.id + 1_000_000 }],
      );
      expect(restored).toEqual([]);
      expect(skipped).toBe(0);
    });

    it("counts the rows a full list has no room for as skipped", async () => {
      const removed = await removeGroceryListItemForUser(
        eggs.id,
        listId,
        owner.id,
      );
      await insertGroceryListItemsUnderCap(
        listId,
        owner.id,
        Array.from({ length: MAX_GROCERY_LIST_ITEMS - 2 }, (_, i) => ({
          name: `Filler ${i}`,
        })),
      );
      const { restored, skipped } = await restoreGroceryListItemsForUser(
        listId,
        owner.id,
        [removed!],
      );
      expect(restored).toEqual([]);
      expect(skipped).toBe(1);
    });

    it("refuses another user's list", async () => {
      const removed = await removeGroceryListItemForUser(
        eggs.id,
        listId,
        owner.id,
      );
      await expect(
        restoreGroceryListItemsForUser(listId, stranger.id, [removed!]),
      ).rejects.toThrow();
      const list = await getGroceryListWithItems(listId, owner.id);
      expect(list?.items).toHaveLength(2);
    });
  });
});
