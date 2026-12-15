import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";

import { storage } from "../../storage";
import { GroceryListNotFoundError } from "../../storage/grocery-list-errors";
import { register } from "../grocery-items";
import { createMockGroceryListItem } from "../../__tests__/factories";
import { MAX_GROCERY_LIST_ITEMS } from "@shared/constants/grocery";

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
  category: "dairy",
  isChecked: true,
  isManual: true,
  addedToPantry: false,
  checkedAt: new Date("2026-12-15T10:00:00Z"),
});

/** The row as the phone holds it: dates arrive as JSON strings. */
const milkJson = JSON.parse(JSON.stringify(milk));

describe("Grocery item removal routes", () => {
  let app: express.Express;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(storage.verifyGroceryListOwnership).mockResolvedValue(true);
    app = createApp();
  });

  describe("DELETE /api/meal-plan/grocery-lists/:id/items/:itemId", () => {
    it("removes the item and returns it whole, for Undo", async () => {
      vi.mocked(storage.removeGroceryListItemForUser).mockResolvedValue(milk);
      const res = await request(app)
        .delete("/api/meal-plan/grocery-lists/1/items/7")
        .set("Authorization", "Bearer token");
      expect(res.status).toBe(200);
      expect(res.body).toEqual(milkJson);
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
    it("clears the ticked items and returns them", async () => {
      vi.mocked(storage.clearGroceryListItemsForUser).mockResolvedValue([milk]);
      const res = await request(app)
        .post("/api/meal-plan/grocery-lists/1/items/clear")
        .set("Authorization", "Bearer token")
        .send({ which: "checked" });
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ items: [milkJson] });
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
        .send({ items: [milkJson] });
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
          category: "dairy",
          isChecked: true,
          isManual: true,
          addedToPantry: false,
          checkedAt: new Date("2026-12-15T10:00:00Z"),
        },
      ]);
    });

    it("answers 404 for another user's list", async () => {
      vi.mocked(storage.verifyGroceryListOwnership).mockResolvedValue(false);
      const res = await request(app)
        .post("/api/meal-plan/grocery-lists/1/items/restore")
        .set("Authorization", "Bearer token")
        .send({ items: [milkJson] });
      expect(res.status).toBe(404);
      expect(storage.restoreGroceryListItemsForUser).not.toHaveBeenCalled();
    });

    it("answers 404 when the list goes away under the lock", async () => {
      vi.mocked(storage.restoreGroceryListItemsForUser).mockRejectedValue(
        new GroceryListNotFoundError(),
      );
      const res = await request(app)
        .post("/api/meal-plan/grocery-lists/1/items/restore")
        .set("Authorization", "Bearer token")
        .send({ items: [milkJson] });
      expect(res.status).toBe(404);
    });

    it.each([
      ["no items", { items: [] }],
      ["a name over 200", { items: [{ ...milkJson, name: "x".repeat(201) }] }],
      ["a unit over 50", { items: [{ ...milkJson, unit: "x".repeat(51) }] }],
      ["a bad id", { items: [{ ...milkJson, id: -1 }] }],
      [
        "more items than a list holds",
        {
          items: Array.from({ length: MAX_GROCERY_LIST_ITEMS + 1 }, (_, i) => ({
            ...milkJson,
            id: i + 1,
          })),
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
