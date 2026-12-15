import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";

import { storage } from "../../storage";
import { GroceryListNotFoundError } from "../../storage/grocery-list-errors";
import { register } from "../grocery-items";
import { createMockGroceryListItem } from "../../__tests__/factories";
import { MAX_GROCERY_LIST_ITEMS } from "@shared/constants/grocery";
import { signGroceryUndoReceipt } from "../../lib/grocery-undo-receipt";

vi.mock("../../storage", () => ({
  storage: {
    verifyGroceryListOwnership: vi.fn(),
    removeGroceryListItemForUser: vi.fn(),
    clearGroceryListItemsForUser: vi.fn(),
    restoreGroceryListItemsForUser: vi.fn(),
  },
}));

vi.mock("../../middleware/auth");
vi.mock("express-rate-limit");

function createApp() {
  const app = express();
  app.use(express.json());
  register(app);
  return app;
}

const milk = createMockGroceryListItem({
  id: 7,
  groceryListId: 1,
  name: "Milk",
  quantity: "2.00",
  unit: "L",
  count: 2,
  category: "dairy",
  isChecked: true,
  isManual: true,
  addedToPantry: false,
  checkedAt: new Date("2026-12-15T10:00:00Z"),
});

/** The row as the phone holds it: dates arrive as JSON strings. */
const milkJson = JSON.parse(JSON.stringify(milk));

/** What remove/clear hand the user with id "1" for Milk on list 1. */
const milkReceipt = signGroceryUndoReceipt("1", 1, [7]);

describe("Grocery item removal routes", () => {
  let app: express.Express;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(storage.verifyGroceryListOwnership).mockResolvedValue(true);
    app = createApp();
  });

  describe("DELETE /api/meal-plan/grocery-lists/:id/items/:itemId", () => {
    it("removes the item and returns it whole with an Undo receipt", async () => {
      vi.mocked(storage.removeGroceryListItemForUser).mockResolvedValue(milk);
      const res = await request(app)
        .delete("/api/meal-plan/grocery-lists/1/items/7")
        .set("Authorization", "Bearer token");
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ items: [milkJson], receipt: milkReceipt });
      expect(storage.removeGroceryListItemForUser).toHaveBeenCalledWith(
        7,
        1,
        "1",
      );
    });

    it("answers 404 for another user's list", async () => {
      vi.mocked(storage.verifyGroceryListOwnership).mockResolvedValue(false);
      const res = await request(app)
        .delete("/api/meal-plan/grocery-lists/1/items/7")
        .set("Authorization", "Bearer token");
      expect(res.status).toBe(404);
      expect(storage.removeGroceryListItemForUser).not.toHaveBeenCalled();
    });

    it("answers 404 when the item is not on the list", async () => {
      vi.mocked(storage.removeGroceryListItemForUser).mockResolvedValue(null);
      const res = await request(app)
        .delete("/api/meal-plan/grocery-lists/1/items/7")
        .set("Authorization", "Bearer token");
      expect(res.status).toBe(404);
    });

    it("answers 400 for a bad id", async () => {
      const res = await request(app)
        .delete("/api/meal-plan/grocery-lists/1/items/abc")
        .set("Authorization", "Bearer token");
      expect(res.status).toBe(400);
    });
  });

  describe("POST /api/meal-plan/grocery-lists/:id/items/clear", () => {
    it("clears the ticked items and returns them with an Undo receipt", async () => {
      vi.mocked(storage.clearGroceryListItemsForUser).mockResolvedValue([milk]);
      const res = await request(app)
        .post("/api/meal-plan/grocery-lists/1/items/clear")
        .set("Authorization", "Bearer token")
        .send({ which: "checked" });
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ items: [milkJson], receipt: milkReceipt });
      expect(storage.clearGroceryListItemsForUser).toHaveBeenCalledWith(
        1,
        "1",
        "checked",
      );
    });

    it("clears everything for which: all", async () => {
      vi.mocked(storage.clearGroceryListItemsForUser).mockResolvedValue([]);
      const res = await request(app)
        .post("/api/meal-plan/grocery-lists/1/items/clear")
        .set("Authorization", "Bearer token")
        .send({ which: "all" });
      expect(res.status).toBe(200);
      expect(storage.clearGroceryListItemsForUser).toHaveBeenCalledWith(
        1,
        "1",
        "all",
      );
    });

    it("answers 400 for anything else", async () => {
      const res = await request(app)
        .post("/api/meal-plan/grocery-lists/1/items/clear")
        .set("Authorization", "Bearer token")
        .send({ which: "everything" });
      expect(res.status).toBe(400);
      expect(storage.clearGroceryListItemsForUser).not.toHaveBeenCalled();
    });

    it("answers 404 for another user's list", async () => {
      vi.mocked(storage.verifyGroceryListOwnership).mockResolvedValue(false);
      const res = await request(app)
        .post("/api/meal-plan/grocery-lists/1/items/clear")
        .set("Authorization", "Bearer token")
        .send({ which: "all" });
      expect(res.status).toBe(404);
      expect(storage.clearGroceryListItemsForUser).not.toHaveBeenCalled();
    });
  });

  describe("POST /api/meal-plan/grocery-lists/:id/items/restore", () => {
    it("restores the rows the phone sends back, dates and all", async () => {
      vi.mocked(storage.restoreGroceryListItemsForUser).mockResolvedValue({
        restored: [milk],
        skipped: 0,
      });
      const res = await request(app)
        .post("/api/meal-plan/grocery-lists/1/items/restore")
        .set("Authorization", "Bearer token")
        .send({ items: [milkJson], receipt: milkReceipt });
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ items: [milkJson], skipped: 0 });
      const [listId, userId, items] = vi.mocked(
        storage.restoreGroceryListItemsForUser,
      ).mock.calls[0];
      expect(listId).toBe(1);
      expect(userId).toBe("1");
      expect(items).toEqual([
        {
          id: 7,
          name: "Milk",
          quantity: "2", // the numeric field normalises "2.00"
          unit: "L",
          count: 2,
          category: "dairy",
          isChecked: true,
          isManual: true,
          addedToPantry: false,
          checkedAt: new Date("2026-12-15T10:00:00Z"),
        },
      ]);
    });

    it("restores a row from an app that predates count with a count of 1", async () => {
      vi.mocked(storage.restoreGroceryListItemsForUser).mockResolvedValue({
        restored: [milk],
        skipped: 0,
      });
      const { count: _count, ...olderRow } = milkJson;
      const res = await request(app)
        .post("/api/meal-plan/grocery-lists/1/items/restore")
        .set("Authorization", "Bearer token")
        .send({ items: [olderRow], receipt: milkReceipt });
      expect(res.status).toBe(200);
      const [, , items] = vi.mocked(storage.restoreGroceryListItemsForUser).mock
        .calls[0];
      expect(items[0].count).toBe(1);
    });

    it.each([
      ["no receipt", { items: [milkJson] }],
      [
        "another user's receipt",
        { items: [milkJson], receipt: signGroceryUndoReceipt("2", 1, [7]) },
      ],
      [
        "a receipt for other ids",
        {
          items: [milkJson, { ...milkJson, id: 8 }],
          receipt: milkReceipt,
        },
      ],
    ])("refuses rows sent back with %s", async (_label, body) => {
      const res = await request(app)
        .post("/api/meal-plan/grocery-lists/1/items/restore")
        .set("Authorization", "Bearer token")
        .send(body);
      expect(res.status).toBe(_label === "no receipt" ? 400 : 403);
      expect(storage.restoreGroceryListItemsForUser).not.toHaveBeenCalled();
    });

    it("answers 404 for another user's list", async () => {
      vi.mocked(storage.verifyGroceryListOwnership).mockResolvedValue(false);
      const res = await request(app)
        .post("/api/meal-plan/grocery-lists/1/items/restore")
        .set("Authorization", "Bearer token")
        .send({ items: [milkJson], receipt: milkReceipt });
      expect(res.status).toBe(404);
      expect(storage.restoreGroceryListItemsForUser).not.toHaveBeenCalled();
    });

    it("files a category the app doesn't know under other", async () => {
      vi.mocked(storage.restoreGroceryListItemsForUser).mockResolvedValue({
        restored: [milk],
        skipped: 0,
      });
      await request(app)
        .post("/api/meal-plan/grocery-lists/1/items/restore")
        .set("Authorization", "Bearer token")
        .send({
          items: [{ ...milkJson, category: "zzz" }],
          receipt: milkReceipt,
        });
      const [, , items] = vi.mocked(storage.restoreGroceryListItemsForUser).mock
        .calls[0];
      expect(items[0].category).toBe("other");
    });

    it("answers 404 when the list goes away under the lock", async () => {
      vi.mocked(storage.restoreGroceryListItemsForUser).mockRejectedValue(
        new GroceryListNotFoundError(),
      );
      const res = await request(app)
        .post("/api/meal-plan/grocery-lists/1/items/restore")
        .set("Authorization", "Bearer token")
        .send({ items: [milkJson], receipt: milkReceipt });
      expect(res.status).toBe(404);
    });

    it.each([
      ["no items", { items: [], receipt: milkReceipt }],
      [
        "a name over 200",
        {
          items: [{ ...milkJson, name: "x".repeat(201) }],
          receipt: milkReceipt,
        },
      ],
      [
        "a unit over 50",
        {
          items: [{ ...milkJson, unit: "x".repeat(51) }],
          receipt: milkReceipt,
        },
      ],
      ["a bad id", { items: [{ ...milkJson, id: -1 }], receipt: milkReceipt }],
      [
        "more items than a list holds",
        {
          items: Array.from({ length: MAX_GROCERY_LIST_ITEMS + 1 }, (_, i) => ({
            ...milkJson,
            id: i + 1,
          })),
          receipt: milkReceipt,
        },
      ],
    ])("answers 400 for %s", async (_label, body) => {
      const res = await request(app)
        .post("/api/meal-plan/grocery-lists/1/items/restore")
        .set("Authorization", "Bearer token")
        .send(body);
      expect(res.status).toBe(400);
      expect(storage.restoreGroceryListItemsForUser).not.toHaveBeenCalled();
    });
  });
});
