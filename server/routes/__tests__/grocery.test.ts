import { GroceryListNotFoundError } from "../../storage/grocery-list-errors";
import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";

import { storage } from "../../storage";
import { generateGroceryItems } from "../../services/grocery-generation";
import { getFamilyContext } from "../../services/family-context";
import { register } from "../grocery";
import { installContractSnapshotMiddleware } from "../../lib/contract-snapshot";
import { _testInternals as streakCacheInternals } from "../../services/verification-streak-cache";
import {
  createMockUser,
  createMockUserProfile,
  createMockGroceryList,
  createMockGroceryListItem,
  createMockPantryItem,
} from "../../__tests__/factories";

vi.mock("../../storage", () => ({
  storage: {
    getSubscriptionStatus: vi.fn(),
    getEffectiveTierForUser: vi.fn(),
    getUser: vi.fn(),
    getUserProfile: vi.fn().mockResolvedValue(null),
    getGroceryListCount: vi.fn(),
    createGroceryListWithLimitCheck: vi.fn(),
    getGroceryLists: vi.fn(),
    getMealPlanIngredientsForDateRange: vi.fn(),
    createGroceryList: vi.fn(),
    insertGroceryListItemsUnderCap: vi.fn(),
    getGroceryListWithItems: vi.fn(),
    getGroceryListItemForUser: vi.fn(),
    verifyGroceryListOwnership: vi.fn(),
    updateGroceryListItemChecked: vi.fn(),
    updateGroceryListItemPantryFlag: vi.fn(),
    updateGroceryListItemAmountForUser: vi.fn(),
    addGroceryItemWithBump: vi.fn(),
    deleteGroceryList: vi.fn(),
    getPantryItems: vi.fn(),
    addGroceryItemToPantryAtomically: vi.fn(),
    addTickedGroceryItemsToPantry: vi.fn(),
    getUserVerificationStats: vi.fn(),
  },
}));

/** Default verification stats — no streak unless a test overrides it. */
const noStreakStats = {
  count: 0,
  frontLabelCount: 0,
  compositeScore: 0,
  streak: 0,
};

vi.mock("../../services/grocery-generation", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../../services/grocery-generation")>();
  return {
    generateGroceryItems: vi.fn(),
    flagAllergenicGroceryItems: actual.flagAllergenicGroceryItems,
  };
});

vi.mock("../../services/family-context", () => ({
  getFamilyContext: vi.fn(),
}));

vi.mock("../../services/pantry-deduction", () => ({
  deductPantryFromGrocery: vi.fn(),
}));

vi.mock("../../middleware/auth");

vi.mock("express-rate-limit");

function createApp() {
  const app = express();
  app.use(express.json());
  register(app);
  return app;
}

const mockList = createMockGroceryList({
  title: "Weekly Groceries",
  dateRangeStart: "2025-01-01",
  dateRangeEnd: "2025-01-07",
});

describe("Grocery Routes", () => {
  let app: express.Express;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(storage.getEffectiveTierForUser).mockResolvedValue("free");
    streakCacheInternals.streakCache.clear();
    vi.mocked(storage.getUserVerificationStats).mockResolvedValue(
      noStreakStats,
    );
    vi.mocked(getFamilyContext).mockResolvedValue({
      active: false,
      profileCount: 0,
    });
    app = createApp();
  });

  describe("POST /api/meal-plan/grocery-lists", () => {
    it("passes the family headcount to the ingredient query", async () => {
      vi.mocked(storage.getUser).mockResolvedValue(
        createMockUser({ subscriptionTier: "premium" }),
      );
      vi.mocked(getFamilyContext).mockResolvedValue({
        active: true,
        profileCount: 3,
      });
      vi.mocked(storage.getMealPlanIngredientsForDateRange).mockResolvedValue(
        [],
      );
      vi.mocked(generateGroceryItems).mockReturnValue([]);
      vi.mocked(storage.createGroceryListWithLimitCheck).mockResolvedValue({
        list: mockList,
        items: [],
        skipped: 0,
      });

      const res = await request(app)
        .post("/api/meal-plan/grocery-lists")
        .set("Authorization", "Bearer token")
        .send({ startDate: "2025-01-01", endDate: "2025-01-07" });

      expect(res.status).toBe(201);
      expect(storage.getMealPlanIngredientsForDateRange).toHaveBeenCalledWith(
        expect.any(String),
        "2025-01-01",
        "2025-01-07",
        { active: true, profileCount: 3 },
        { skipEaten: false },
      );
    });

    it("leaves out meals already eaten when asked", async () => {
      vi.mocked(storage.getMealPlanIngredientsForDateRange).mockResolvedValue(
        [],
      );
      vi.mocked(generateGroceryItems).mockReturnValue([]);
      vi.mocked(storage.createGroceryListWithLimitCheck).mockResolvedValue({
        list: mockList,
        items: [],
        skipped: 0,
      });
      const res = await request(app)
        .post("/api/meal-plan/grocery-lists")
        .set("Authorization", "Bearer token")
        .send({
          startDate: "2025-01-01",
          endDate: "2025-01-07",
          skipEaten: true,
        });
      expect(res.status).toBe(201);
      expect(storage.getMealPlanIngredientsForDateRange).toHaveBeenCalledWith(
        expect.any(String),
        "2025-01-01",
        "2025-01-07",
        expect.anything(),
        { skipEaten: true },
      );
    });

    it("says when the user has as many lists as they can", async () => {
      vi.mocked(storage.getMealPlanIngredientsForDateRange).mockResolvedValue(
        [],
      );
      vi.mocked(generateGroceryItems).mockReturnValue([]);
      vi.mocked(storage.createGroceryListWithLimitCheck).mockResolvedValue(
        null,
      );
      const res = await request(app)
        .post("/api/meal-plan/grocery-lists")
        .set("Authorization", "Bearer token")
        .send({ startDate: "2025-01-01", endDate: "2025-01-07" });
      expect(res.status).toBe(400);
      expect(res.body.code).toBe("GROCERY_LISTS_FULL");
    });

    it("refuses a range with more items than one list holds", async () => {
      vi.mocked(storage.getUser).mockResolvedValue(
        createMockUser({ subscriptionTier: "premium" }),
      );
      vi.mocked(storage.getMealPlanIngredientsForDateRange).mockResolvedValue(
        [],
      );
      vi.mocked(generateGroceryItems).mockReturnValue(
        Array.from({ length: 501 }, (_, i) => ({
          name: `Item ${i}`,
          quantity: 1,
          unit: null,
          category: "other",
        })) as ReturnType<typeof generateGroceryItems>,
      );

      const res = await request(app)
        .post("/api/meal-plan/grocery-lists")
        .set("Authorization", "Bearer token")
        .send({ startDate: "2025-01-01", endDate: "2025-01-07" });

      expect(res.status).toBe(400);
      expect(res.body.code).toBe("LIMIT_REACHED");
      expect(storage.createGroceryListWithLimitCheck).not.toHaveBeenCalled();
    });

    it("creates one list when a double tap sends two overlapping requests", async () => {
      vi.mocked(storage.getUser).mockResolvedValue(
        createMockUser({ subscriptionTier: "premium" }),
      );
      vi.mocked(storage.getMealPlanIngredientsForDateRange).mockResolvedValue(
        [],
      );
      vi.mocked(generateGroceryItems).mockReturnValue([]);
      const pending: (() => void)[] = [];
      vi.mocked(storage.createGroceryListWithLimitCheck).mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            pending.push(() =>
              resolve({ list: mockList, items: [], skipped: 0 }),
            );
          }),
      );
      const send = () =>
        request(app)
          .post("/api/meal-plan/grocery-lists")
          .set("Authorization", "Bearer token")
          .send({ startDate: "2025-01-01", endDate: "2025-01-07" })
          .then((r) => r);

      const first = send();
      await vi.waitFor(() => expect(pending).toHaveLength(1));
      const second = await send();
      pending.splice(0).forEach((go) => go());

      expect(second.status).toBe(409);
      expect((await first).status).toBe(201);
      expect(storage.createGroceryListWithLimitCheck).toHaveBeenCalledTimes(1);
    });

    it("creates a grocery list from date range", async () => {
      vi.mocked(storage.getUser).mockResolvedValue(
        createMockUser({ subscriptionTier: "premium" }),
      );
      vi.mocked(storage.getMealPlanIngredientsForDateRange).mockResolvedValue(
        [],
      );
      vi.mocked(generateGroceryItems).mockReturnValue([
        { name: "Milk", quantity: 1, unit: "gallon", category: "dairy" },
      ]);
      vi.mocked(storage.createGroceryListWithLimitCheck).mockResolvedValue({
        list: mockList,
        items: [createMockGroceryListItem({ name: "Milk" })],
        skipped: 0,
      });

      const res = await request(app)
        .post("/api/meal-plan/grocery-lists")
        .set("Authorization", "Bearer token")
        .send({ startDate: "2025-01-01", endDate: "2025-01-07" });

      expect(res.status).toBe(201);
      expect(res.body.items).toHaveLength(1);
    });

    it("returns 400 for invalid dates", async () => {
      const res = await request(app)
        .post("/api/meal-plan/grocery-lists")
        .set("Authorization", "Bearer token")
        .send({ startDate: "invalid", endDate: "2025-01-07" });

      expect(res.status).toBe(400);
    });

    it("returns 400 when start after end", async () => {
      vi.mocked(storage.getUser).mockResolvedValue(
        createMockUser({ subscriptionTier: "free" }),
      );

      const res = await request(app)
        .post("/api/meal-plan/grocery-lists")
        .set("Authorization", "Bearer token")
        .send({ startDate: "2025-01-10", endDate: "2025-01-01" });

      expect(res.status).toBe(400);
    });

    it("enforces list limit", async () => {
      vi.mocked(storage.getUser).mockResolvedValue(
        createMockUser({ subscriptionTier: "free" }),
      );
      vi.mocked(storage.getMealPlanIngredientsForDateRange).mockResolvedValue(
        [],
      );
      vi.mocked(generateGroceryItems).mockReturnValue([]);
      vi.mocked(storage.createGroceryListWithLimitCheck).mockResolvedValue(
        null,
      );

      const res = await request(app)
        .post("/api/meal-plan/grocery-lists")
        .set("Authorization", "Bearer token")
        .send({ startDate: "2025-01-01", endDate: "2025-01-07" });

      expect(res.status).toBe(400);
    });
  });

  describe("GET /api/meal-plan/grocery-lists", () => {
    it("returns user grocery lists", async () => {
      vi.mocked(storage.getGroceryLists).mockResolvedValue([mockList]);

      const res = await request(app)
        .get("/api/meal-plan/grocery-lists")
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(200);
      expect(res.body).toHaveLength(1);
    });
  });

  describe("GET /api/meal-plan/grocery-lists/:id", () => {
    it("returns list with items", async () => {
      vi.mocked(storage.getGroceryListWithItems).mockResolvedValue({
        ...mockList,
        items: [],
      });

      const res = await request(app)
        .get("/api/meal-plan/grocery-lists/1")
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(200);
    });

    it("enriches response with allergenFlags when user has allergies", async () => {
      vi.mocked(storage.getGroceryListWithItems).mockResolvedValue({
        ...mockList,
        items: [createMockGroceryListItem({ name: "whole milk" })],
      });
      vi.mocked(storage.getUserProfile).mockResolvedValue(
        createMockUserProfile({
          allergies: [{ name: "milk", severity: "severe" }],
        }),
      );

      const res = await request(app)
        .get("/api/meal-plan/grocery-lists/1")
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(200);
      expect(res.body.allergenFlags).toBeDefined();
      expect(res.body.allergenFlags["whole milk"]).toBeDefined();
      expect(res.body.allergenFlags["whole milk"].allergenId).toBe("milk");
      expect(res.body.allergenFlags["whole milk"].severity).toBe("severe");
    });

    it("marks allergenFlags as dynamically-keyed for the contract-snapshot tool even at a single flagged entry (pins the real grocery.ts -> markDynamicKeyFields linkage, see server/lib/dynamic-key-fields.ts)", async () => {
      vi.mocked(storage.getGroceryListWithItems).mockResolvedValue({
        ...mockList,
        items: [createMockGroceryListItem({ name: "whole milk" })],
      });
      vi.mocked(storage.getUserProfile).mockResolvedValue(
        createMockUserProfile({
          allergies: [{ name: "milk", severity: "severe" }],
        }),
      );

      // A separate app instance with the (normally dev-only, opt-in) contract-
      // snapshot middleware installed BEFORE register(app) -- register() itself
      // is untouched by this test, so this exercises the real grocery.ts handler.
      const queryFn = vi.fn().mockResolvedValue(undefined);
      const getQuery = vi.fn().mockReturnValue(queryFn);
      const snapshotApp = express();
      snapshotApp.use(express.json());
      installContractSnapshotMiddleware(snapshotApp, {
        env: { NODE_ENV: "development", CONTRACT_SNAPSHOT: "1" },
        getBranch: () => "feature-branch",
        getQuery,
      });
      register(snapshotApp);

      const res = await request(snapshotApp)
        .get("/api/meal-plan/grocery-lists/1")
        .set("Authorization", "Bearer token");

      // The marker call must never change what's actually sent to the client.
      expect(res.status).toBe(200);
      expect(res.body.allergenFlags["whole milk"].allergenId).toBe("milk");

      expect(queryFn).toHaveBeenCalledTimes(1);
      const [, params] = queryFn.mock.calls[0] as [string, unknown[]];
      const shapeJson = params[4] as string;
      // Exactly one flagged allergen -- the todo's stated COMMON case. Without
      // grocery.ts calling markDynamicKeyFields, this item name would survive
      // redaction (see contract-shape.test.ts's forcedDynamicKeys negative test
      // pinning the identical fixture without the marker).
      expect(shapeJson).not.toContain("whole milk");
      expect(shapeJson).toContain("<dynamic>");
    });

    it("returns empty allergenFlags when user has no allergies", async () => {
      vi.mocked(storage.getGroceryListWithItems).mockResolvedValue({
        ...mockList,
        items: [createMockGroceryListItem({ name: "chicken breast" })],
      });
      vi.mocked(storage.getUserProfile).mockResolvedValue(undefined);

      const res = await request(app)
        .get("/api/meal-plan/grocery-lists/1")
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(200);
      expect(res.body.allergenFlags).toEqual({});
    });

    it("returns 404 for unknown list", async () => {
      vi.mocked(storage.getGroceryListWithItems).mockResolvedValue(undefined);

      const res = await request(app)
        .get("/api/meal-plan/grocery-lists/999")
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(404);
    });
  });

  describe("PUT /api/meal-plan/grocery-lists/:id/items/:itemId", () => {
    it("toggles item checked status", async () => {
      vi.mocked(storage.verifyGroceryListOwnership).mockResolvedValue(true);
      vi.mocked(storage.updateGroceryListItemChecked).mockResolvedValue(
        createMockGroceryListItem({ isChecked: true }),
      );

      const res = await request(app)
        .put("/api/meal-plan/grocery-lists/1/items/1")
        .set("Authorization", "Bearer token")
        .send({ isChecked: true });

      expect(res.status).toBe(200);
    });

    it("returns 404 when list not found", async () => {
      vi.mocked(storage.verifyGroceryListOwnership).mockResolvedValue(false);

      const res = await request(app)
        .put("/api/meal-plan/grocery-lists/999/items/1")
        .set("Authorization", "Bearer token")
        .send({ isChecked: true });

      expect(res.status).toBe(404);
    });

    it("returns 400 when no update fields", async () => {
      vi.mocked(storage.verifyGroceryListOwnership).mockResolvedValue(true);

      const res = await request(app)
        .put("/api/meal-plan/grocery-lists/1/items/1")
        .set("Authorization", "Bearer token")
        .send({});

      expect(res.status).toBe(400);
    });

    it("handles addedToPantry-only flag", async () => {
      vi.mocked(storage.verifyGroceryListOwnership).mockResolvedValue(true);
      vi.mocked(storage.updateGroceryListItemPantryFlag).mockResolvedValue(
        createMockGroceryListItem({ addedToPantry: true }),
      );

      const res = await request(app)
        .put("/api/meal-plan/grocery-lists/1/items/1")
        .set("Authorization", "Bearer token")
        .send({ addedToPantry: true });

      expect(res.status).toBe(200);
    });

    it("returns 404 when item not found on addedToPantry-only update", async () => {
      vi.mocked(storage.verifyGroceryListOwnership).mockResolvedValue(true);
      vi.mocked(storage.updateGroceryListItemPantryFlag).mockResolvedValue(
        undefined,
      );

      const res = await request(app)
        .put("/api/meal-plan/grocery-lists/1/items/1")
        .set("Authorization", "Bearer token")
        .send({ addedToPantry: true });

      expect(res.status).toBe(404);
    });

    // Both flags in one UPDATE: two separate writes could leave the item
    // half-updated (checked but not flagged) if the second failed.
    it("applies isChecked + addedToPantry in a single write", async () => {
      vi.mocked(storage.verifyGroceryListOwnership).mockResolvedValue(true);
      vi.mocked(storage.updateGroceryListItemChecked).mockResolvedValue(
        createMockGroceryListItem({ isChecked: true, addedToPantry: true }),
      );

      const res = await request(app)
        .put("/api/meal-plan/grocery-lists/1/items/1")
        .set("Authorization", "Bearer token")
        .send({ isChecked: true, addedToPantry: true });

      expect(res.status).toBe(200);
      expect(res.body.addedToPantry).toBe(true);
      expect(storage.updateGroceryListItemChecked).toHaveBeenCalledWith(
        1,
        1,
        true,
        "1",
        { addedToPantry: true },
      );
      expect(storage.updateGroceryListItemPantryFlag).not.toHaveBeenCalled();
    });

    describe("amounts (− / + and the Amount picker)", () => {
      it("sets the absolute amount without remembering it", async () => {
        vi.mocked(storage.verifyGroceryListOwnership).mockResolvedValue(true);
        vi.mocked(storage.updateGroceryListItemAmountForUser).mockResolvedValue(
          createMockGroceryListItem({ quantity: "2.00", unit: "L", count: 3 }),
        );

        const res = await request(app)
          .put("/api/meal-plan/grocery-lists/1/items/1")
          .set("Authorization", "Bearer token")
          .send({ quantity: 2, unit: "L", count: 3 });

        expect(res.status).toBe(200);
        expect(res.body.count).toBe(3);
        expect(storage.updateGroceryListItemAmountForUser).toHaveBeenCalledWith(
          1,
          1,
          "1",
          { quantity: 2, unit: "L", count: 3 },
          { remember: false },
        );
        expect(storage.updateGroceryListItemChecked).not.toHaveBeenCalled();
      });

      it("remembers an amount picked from the Amount picker", async () => {
        vi.mocked(storage.verifyGroceryListOwnership).mockResolvedValue(true);
        vi.mocked(storage.updateGroceryListItemAmountForUser).mockResolvedValue(
          createMockGroceryListItem({ quantity: "1.00", unit: "jar" }),
        );

        const res = await request(app)
          .put("/api/meal-plan/grocery-lists/1/items/1")
          .set("Authorization", "Bearer token")
          .send({ quantity: 1, unit: "jar", count: 1, remember: true });

        expect(res.status).toBe(200);
        expect(storage.updateGroceryListItemAmountForUser).toHaveBeenCalledWith(
          1,
          1,
          "1",
          { quantity: 1, unit: "jar", count: 1 },
          { remember: true },
        );
      });

      it("answers 404 when the item isn't on the user's list", async () => {
        vi.mocked(storage.verifyGroceryListOwnership).mockResolvedValue(true);
        vi.mocked(storage.updateGroceryListItemAmountForUser).mockResolvedValue(
          null,
        );

        const res = await request(app)
          .put("/api/meal-plan/grocery-lists/1/items/1")
          .set("Authorization", "Bearer token")
          .send({ quantity: 2, unit: null, count: 1 });

        expect(res.status).toBe(404);
      });

      it("answers 404 for another user's list before writing", async () => {
        vi.mocked(storage.verifyGroceryListOwnership).mockResolvedValue(false);

        const res = await request(app)
          .put("/api/meal-plan/grocery-lists/1/items/1")
          .set("Authorization", "Bearer token")
          .send({ quantity: 2, unit: null, count: 1 });

        expect(res.status).toBe(404);
        expect(
          storage.updateGroceryListItemAmountForUser,
        ).not.toHaveBeenCalled();
      });

      it.each([
        ["a zero quantity", { quantity: 0, unit: null, count: 1 }],
        [
          "a quantity that would round to 0",
          { quantity: 0.004, unit: "kg", count: 1 },
        ],
        ["a quantity past the cap", { quantity: 10000, unit: null, count: 1 }],
        ["a zero count", { quantity: 1, unit: "L", count: 0 }],
        ["a fractional count", { quantity: 1, unit: "L", count: 1.5 }],
        ["a count past the cap", { quantity: 1, unit: "L", count: 10000 }],
        ["a long unit", { quantity: 1, unit: "x".repeat(51), count: 1 }],
        ["an amount without its count", { quantity: 1, unit: "L" }],
        [
          "an amount with the tick",
          { quantity: 1, unit: "L", count: 1, isChecked: true },
        ],
      ])("refuses %s", async (_label, body) => {
        vi.mocked(storage.verifyGroceryListOwnership).mockResolvedValue(true);

        const res = await request(app)
          .put("/api/meal-plan/grocery-lists/1/items/1")
          .set("Authorization", "Bearer token")
          .send(body);

        expect(res.status).toBe(400);
        expect(
          storage.updateGroceryListItemAmountForUser,
        ).not.toHaveBeenCalled();
      });
    });
  });

  describe("POST /api/meal-plan/grocery-lists/:id/items", () => {
    it("adds manual item to list", async () => {
      vi.mocked(storage.verifyGroceryListOwnership).mockResolvedValue(true);
      vi.mocked(storage.insertGroceryListItemsUnderCap).mockResolvedValue({
        created: [createMockGroceryListItem({ id: 2, name: "Bread" })],
        skipped: 0,
      });

      const res = await request(app)
        .post("/api/meal-plan/grocery-lists/1/items")
        .set("Authorization", "Bearer token")
        .send({ name: "Bread" });

      expect(res.status).toBe(201);
    });

    it.each([
      ["no category", { name: "Bread" }, "bakery"],
      [
        "a category that is not an aisle",
        { name: "Milk", category: "food" },
        "dairy",
      ],
      [
        "an aisle the client chose",
        { name: "Bread", category: "frozen" },
        "frozen",
      ],
      ["a name no keyword knows", { name: "Bob's Red Sauce" }, "other"],
    ])("files a manual item sent with %s", async (_label, body, category) => {
      vi.mocked(storage.verifyGroceryListOwnership).mockResolvedValue(true);
      vi.mocked(storage.insertGroceryListItemsUnderCap).mockResolvedValue({
        created: [createMockGroceryListItem({ id: 2, name: body.name })],
        skipped: 0,
      });

      const res = await request(app)
        .post("/api/meal-plan/grocery-lists/1/items")
        .set("Authorization", "Bearer token")
        .send(body);

      expect(res.status).toBe(201);
      expect(storage.insertGroceryListItemsUnderCap).toHaveBeenCalledWith(
        1,
        "1",
        [expect.objectContaining({ name: body.name, category })],
      );
    });

    // L-obs-2: a list deleted between the route's ownership check and the
    // locked recheck is a 404, not a 500 + Sentry event.
    it("answers 404 when the list is gone by the time the item is inserted", async () => {
      vi.mocked(storage.verifyGroceryListOwnership).mockResolvedValue(true);
      vi.mocked(storage.insertGroceryListItemsUnderCap).mockRejectedValue(
        new GroceryListNotFoundError(),
      );

      const res = await request(app)
        .post("/api/meal-plan/grocery-lists/1/items")
        .set("Authorization", "Bearer token")
        .send({ name: "Bread" });

      expect(res.status).toBe(404);
      expect(res.body.code).toBe("NOT_FOUND");
    });

    it("refuses an item when the list is full", async () => {
      vi.mocked(storage.verifyGroceryListOwnership).mockResolvedValue(true);
      vi.mocked(storage.insertGroceryListItemsUnderCap).mockResolvedValue({
        created: [],
        skipped: 1,
      });

      const res = await request(app)
        .post("/api/meal-plan/grocery-lists/1/items")
        .set("Authorization", "Bearer token")
        .send({ name: "Bread" });

      expect(res.status).toBe(400);
      expect(res.body.code).toBe("LIMIT_REACHED");
      expect(storage.insertGroceryListItemsUnderCap).toHaveBeenCalledWith(
        1,
        "1",
        [expect.objectContaining({ name: "Bread", isManual: true })],
      );
    });

    it("returns 404 for unknown list", async () => {
      vi.mocked(storage.verifyGroceryListOwnership).mockResolvedValue(false);

      const res = await request(app)
        .post("/api/meal-plan/grocery-lists/999/items")
        .set("Authorization", "Bearer token")
        .send({ name: "Bread" });

      expect(res.status).toBe(404);
    });

    describe("typed adds that bump (bump: true)", () => {
      it("sends the parsed amount through the bump and answers 201 for a new line", async () => {
        vi.mocked(storage.verifyGroceryListOwnership).mockResolvedValue(true);
        vi.mocked(storage.addGroceryItemWithBump).mockResolvedValue({
          kind: "inserted",
          item: createMockGroceryListItem({ id: 2, name: "Milk" }),
          usedDefault: false,
        });

        const res = await request(app)
          .post("/api/meal-plan/grocery-lists/1/items")
          .set("Authorization", "Bearer token")
          .send({
            name: "Milk",
            quantity: "2",
            unit: "L",
            count: 2,
            bump: true,
          });

        expect(res.status).toBe(201);
        expect(res.body).toMatchObject({
          id: 2,
          bumped: false,
          usedDefault: false,
        });
        expect(storage.addGroceryItemWithBump).toHaveBeenCalledWith(1, "1", {
          name: "Milk",
          quantity: 2,
          unit: "L",
          count: 2,
          category: "dairy",
        });
        expect(storage.insertGroceryListItemsUnderCap).not.toHaveBeenCalled();
      });

      it("answers 200 with bumped: true when a row was bumped", async () => {
        vi.mocked(storage.verifyGroceryListOwnership).mockResolvedValue(true);
        vi.mocked(storage.addGroceryItemWithBump).mockResolvedValue({
          kind: "bumped",
          item: createMockGroceryListItem({ id: 4, name: "Milk", count: 2 }),
          usedDefault: false,
        });

        const res = await request(app)
          .post("/api/meal-plan/grocery-lists/1/items")
          .set("Authorization", "Bearer token")
          .send({ name: "milk", bump: true });

        expect(res.status).toBe(200);
        expect(res.body).toMatchObject({ id: 4, count: 2, bumped: true });
        expect(storage.addGroceryItemWithBump).toHaveBeenCalledWith(
          1,
          "1",
          expect.objectContaining({ quantity: null, unit: null, count: 1 }),
        );
      });

      it("refuses a new line on a full list", async () => {
        vi.mocked(storage.verifyGroceryListOwnership).mockResolvedValue(true);
        vi.mocked(storage.addGroceryItemWithBump).mockResolvedValue({
          kind: "full",
        });

        const res = await request(app)
          .post("/api/meal-plan/grocery-lists/1/items")
          .set("Authorization", "Bearer token")
          .send({ name: "Bread", bump: true });

        expect(res.status).toBe(400);
        expect(res.body.code).toBe("LIMIT_REACHED");
      });

      it("answers 404 when the list is gone under the lock", async () => {
        vi.mocked(storage.verifyGroceryListOwnership).mockResolvedValue(true);
        vi.mocked(storage.addGroceryItemWithBump).mockRejectedValue(
          new GroceryListNotFoundError(),
        );

        const res = await request(app)
          .post("/api/meal-plan/grocery-lists/1/items")
          .set("Authorization", "Bearer token")
          .send({ name: "Bread", bump: true });

        expect(res.status).toBe(404);
      });
    });

    it("keeps its own line without bump: true, passing the count through", async () => {
      vi.mocked(storage.verifyGroceryListOwnership).mockResolvedValue(true);
      vi.mocked(storage.insertGroceryListItemsUnderCap).mockResolvedValue({
        created: [createMockGroceryListItem({ id: 2, name: "Milk" })],
        skipped: 0,
      });

      const res = await request(app)
        .post("/api/meal-plan/grocery-lists/1/items")
        .set("Authorization", "Bearer token")
        .send({ name: "Milk", quantity: "500", unit: "g", count: 2 });

      expect(res.status).toBe(201);
      expect(storage.addGroceryItemWithBump).not.toHaveBeenCalled();
      expect(storage.insertGroceryListItemsUnderCap).toHaveBeenCalledWith(
        1,
        "1",
        [expect.objectContaining({ name: "Milk", quantity: "500", count: 2 })],
      );
    });

    it.each([
      ["a zero count", { name: "Milk", count: 0 }],
      ["a fractional count", { name: "Milk", count: 1.5 }],
      ["a count past the cap", { name: "Milk", count: 10000 }],
      [
        "a quantity past the cap",
        { name: "Milk", quantity: "10000", bump: true },
      ],
    ])("refuses %s", async (_label, body) => {
      vi.mocked(storage.verifyGroceryListOwnership).mockResolvedValue(true);

      const res = await request(app)
        .post("/api/meal-plan/grocery-lists/1/items")
        .set("Authorization", "Bearer token")
        .send(body);

      expect(res.status).toBe(400);
      expect(storage.addGroceryItemWithBump).not.toHaveBeenCalled();
      expect(storage.insertGroceryListItemsUnderCap).not.toHaveBeenCalled();
    });

    it("returns 400 for missing name", async () => {
      vi.mocked(storage.verifyGroceryListOwnership).mockResolvedValue(true);

      const res = await request(app)
        .post("/api/meal-plan/grocery-lists/1/items")
        .set("Authorization", "Bearer token")
        .send({});

      expect(res.status).toBe(400);
    });
  });

  describe("DELETE /api/meal-plan/grocery-lists/:id", () => {
    it("deletes a grocery list", async () => {
      vi.mocked(storage.deleteGroceryList).mockResolvedValue(true);

      const res = await request(app)
        .delete("/api/meal-plan/grocery-lists/1")
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(204);
    });

    it("returns 404 for unknown list", async () => {
      vi.mocked(storage.deleteGroceryList).mockResolvedValue(false);

      const res = await request(app)
        .delete("/api/meal-plan/grocery-lists/999")
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(404);
    });
  });

  describe("Error paths", () => {
    it("POST /api/meal-plan/grocery-lists returns 500 on storage error", async () => {
      vi.mocked(storage.getEffectiveTierForUser).mockRejectedValue(
        new Error("DB error"),
      );

      const res = await request(app)
        .post("/api/meal-plan/grocery-lists")
        .set("Authorization", "Bearer token")
        .send({ startDate: "2025-01-01", endDate: "2025-01-07" });

      expect(res.status).toBe(500);
    });

    it("GET /api/meal-plan/grocery-lists returns 500 on storage error", async () => {
      vi.mocked(storage.getGroceryLists).mockRejectedValue(
        new Error("DB error"),
      );

      const res = await request(app)
        .get("/api/meal-plan/grocery-lists")
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(500);
    });

    it("GET /api/meal-plan/grocery-lists/:id returns 400 for invalid ID", async () => {
      const res = await request(app)
        .get("/api/meal-plan/grocery-lists/abc")
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(400);
    });

    it("GET /api/meal-plan/grocery-lists/:id returns 500 on storage error", async () => {
      vi.mocked(storage.getGroceryListWithItems).mockRejectedValue(
        new Error("DB error"),
      );

      const res = await request(app)
        .get("/api/meal-plan/grocery-lists/1")
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(500);
    });

    it("PUT /api/meal-plan/grocery-lists/:id/items/:itemId returns 400 for invalid IDs", async () => {
      const res = await request(app)
        .put("/api/meal-plan/grocery-lists/abc/items/1")
        .set("Authorization", "Bearer token")
        .send({ isChecked: true });

      expect(res.status).toBe(400);
    });

    it("PUT /api/meal-plan/grocery-lists/:id/items/:itemId returns 500 on storage error", async () => {
      vi.mocked(storage.verifyGroceryListOwnership).mockRejectedValue(
        new Error("DB error"),
      );

      const res = await request(app)
        .put("/api/meal-plan/grocery-lists/1/items/1")
        .set("Authorization", "Bearer token")
        .send({ isChecked: true });

      expect(res.status).toBe(500);
    });

    it("PUT toggle returns 404 when item not found on isChecked update", async () => {
      vi.mocked(storage.verifyGroceryListOwnership).mockResolvedValue(true);
      vi.mocked(storage.updateGroceryListItemChecked).mockResolvedValue(
        undefined,
      );

      const res = await request(app)
        .put("/api/meal-plan/grocery-lists/1/items/999")
        .set("Authorization", "Bearer token")
        .send({ isChecked: true });

      expect(res.status).toBe(404);
    });

    it("POST /api/meal-plan/grocery-lists/:id/items returns 400 for invalid list ID", async () => {
      const res = await request(app)
        .post("/api/meal-plan/grocery-lists/abc/items")
        .set("Authorization", "Bearer token")
        .send({ name: "Bread" });

      expect(res.status).toBe(400);
    });

    it("POST /api/meal-plan/grocery-lists/:id/items returns 500 on storage error", async () => {
      vi.mocked(storage.getGroceryListWithItems).mockResolvedValue({
        ...mockList,
        items: [],
      });
      vi.mocked(storage.insertGroceryListItemsUnderCap).mockRejectedValue(
        new Error("DB error"),
      );

      const res = await request(app)
        .post("/api/meal-plan/grocery-lists/1/items")
        .set("Authorization", "Bearer token")
        .send({ name: "Bread" });

      expect(res.status).toBe(500);
    });

    it("DELETE /api/meal-plan/grocery-lists/:id returns 400 for invalid ID", async () => {
      const res = await request(app)
        .delete("/api/meal-plan/grocery-lists/abc")
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(400);
    });

    it("DELETE /api/meal-plan/grocery-lists/:id returns 500 on storage error", async () => {
      vi.mocked(storage.deleteGroceryList).mockRejectedValue(
        new Error("DB error"),
      );

      const res = await request(app)
        .delete("/api/meal-plan/grocery-lists/1")
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(500);
    });

    it("POST /api/meal-plan/grocery-lists enforces date range limit for free tier", async () => {
      vi.mocked(storage.getSubscriptionStatus).mockResolvedValue({
        tier: "free",
        expiresAt: null,
      });
      vi.mocked(storage.getEffectiveTierForUser).mockResolvedValue("free");
      vi.mocked(storage.getGroceryLists).mockResolvedValue([]);

      const res = await request(app)
        .post("/api/meal-plan/grocery-lists")
        .set("Authorization", "Bearer token")
        .send({ startDate: "2025-01-01", endDate: "2025-01-15" });

      expect(res.status).toBe(403);
      expect(res.body.code).toBe("DATE_RANGE_LIMIT");
    });

    it("POST /api/meal-plan/grocery-lists allows extended range for a free user with a 7-day streak", async () => {
      vi.mocked(storage.getSubscriptionStatus).mockResolvedValue({
        tier: "free",
        expiresAt: null,
      });
      vi.mocked(storage.getEffectiveTierForUser).mockResolvedValue("free");
      vi.mocked(storage.getUserVerificationStats).mockResolvedValue({
        ...noStreakStats,
        count: 7,
        compositeScore: 7,
        streak: 7,
      });
      vi.mocked(storage.getMealPlanIngredientsForDateRange).mockResolvedValue(
        [],
      );
      vi.mocked(generateGroceryItems).mockReturnValue([]);
      vi.mocked(storage.createGroceryListWithLimitCheck).mockResolvedValue({
        list: mockList,
        items: [],
        skipped: 0,
      });

      const res = await request(app)
        .post("/api/meal-plan/grocery-lists")
        .set("Authorization", "Bearer token")
        .send({ startDate: "2025-01-01", endDate: "2025-01-15" });

      expect(res.status).toBe(201);
    });

    it("POST /api/meal-plan/grocery-lists still limits a free user below the streak threshold", async () => {
      vi.mocked(storage.getSubscriptionStatus).mockResolvedValue({
        tier: "free",
        expiresAt: null,
      });
      vi.mocked(storage.getEffectiveTierForUser).mockResolvedValue("free");
      vi.mocked(storage.getUserVerificationStats).mockResolvedValue({
        ...noStreakStats,
        count: 6,
        compositeScore: 6,
        streak: 6,
      });

      const res = await request(app)
        .post("/api/meal-plan/grocery-lists")
        .set("Authorization", "Bearer token")
        .send({ startDate: "2025-01-01", endDate: "2025-01-15" });

      expect(res.status).toBe(403);
      expect(res.body.code).toBe("DATE_RANGE_LIMIT");
    });

    it("POST /api/meal-plan/grocery-lists returns 400 for invalid calendar date", async () => {
      const res = await request(app)
        .post("/api/meal-plan/grocery-lists")
        .set("Authorization", "Bearer token")
        .send({ startDate: "2025-02-30", endDate: "2025-03-01" });

      expect(res.status).toBe(400);
    });
  });

  describe("POST /api/meal-plan/grocery-lists/:id/add-ticked-to-pantry", () => {
    const add = (id: string) =>
      request(app)
        .post(`/api/meal-plan/grocery-lists/${id}/add-ticked-to-pantry`)
        .set("Authorization", "Bearer token");
    beforeEach(() => {
      vi.mocked(storage.getSubscriptionStatus).mockResolvedValue(undefined);
      vi.mocked(storage.getEffectiveTierForUser).mockResolvedValue("free");
    });

    it("says how many went in and how many didn't fit, on Free too", async () => {
      vi.mocked(storage.addTickedGroceryItemsToPantry).mockResolvedValue({
        added: 3,
        left: 1,
      });
      const res = await add("7");
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ added: 3, left: 1 });
      expect(storage.addTickedGroceryItemsToPantry).toHaveBeenCalledWith(
        7,
        "1",
      );
    });

    it("returns 404 for a list that isn't the user's", async () => {
      vi.mocked(storage.addTickedGroceryItemsToPantry).mockResolvedValue(
        undefined,
      );
      const res = await add("7");
      expect(res.status).toBe(404);
      expect(res.body.code).toBe("NOT_FOUND");
    });

    it("returns 400 for an invalid id", async () => {
      expect((await add("abc")).status).toBe(400);
      expect(storage.addTickedGroceryItemsToPantry).not.toHaveBeenCalled();
    });

    it("returns 500 on a storage error", async () => {
      vi.mocked(storage.addTickedGroceryItemsToPantry).mockRejectedValue(
        new Error("DB error"),
      );
      expect((await add("7")).status).toBe(500);
    });
  });

  describe("POST /api/meal-plan/grocery-lists/:id/items/:itemId/add-to-pantry", () => {
    it("is open to a free user", async () => {
      vi.mocked(storage.getSubscriptionStatus).mockResolvedValue(undefined);
      vi.mocked(storage.getEffectiveTierForUser).mockResolvedValue("free");
      vi.mocked(storage.getGroceryListItemForUser).mockResolvedValue(
        createMockGroceryListItem({ name: "Milk" }),
      );
      vi.mocked(storage.addGroceryItemToPantryAtomically).mockResolvedValue(
        createMockPantryItem({ name: "Milk" }),
      );

      const res = await request(app)
        .post("/api/meal-plan/grocery-lists/1/items/1/add-to-pantry")
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(201);
    });

    it("adds grocery item to pantry", async () => {
      vi.mocked(storage.getSubscriptionStatus).mockResolvedValue({
        tier: "premium",
        expiresAt: null,
      });
      vi.mocked(storage.getEffectiveTierForUser).mockResolvedValue("premium");
      vi.mocked(storage.getGroceryListItemForUser).mockResolvedValue(
        createMockGroceryListItem({
          name: "Milk",
          quantity: "1",
          unit: "gallon",
          category: "dairy",
        }),
      );
      vi.mocked(storage.addGroceryItemToPantryAtomically).mockResolvedValue(
        createMockPantryItem({ name: "Milk" }),
      );

      const res = await request(app)
        .post("/api/meal-plan/grocery-lists/1/items/1/add-to-pantry")
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(201);
    });

    it("sends the row's total to the pantry: 2 × 500 g is 1000 g", async () => {
      vi.mocked(storage.getSubscriptionStatus).mockResolvedValue({
        tier: "premium",
        expiresAt: null,
      });
      vi.mocked(storage.getEffectiveTierForUser).mockResolvedValue("premium");
      vi.mocked(storage.getGroceryListItemForUser).mockResolvedValue(
        createMockGroceryListItem({
          name: "Beef mince",
          quantity: "500.00",
          unit: "g",
          count: 2,
          category: "meat",
        }),
      );
      vi.mocked(storage.addGroceryItemToPantryAtomically).mockResolvedValue(
        createMockPantryItem({ name: "Beef mince" }),
      );

      const res = await request(app)
        .post("/api/meal-plan/grocery-lists/1/items/1/add-to-pantry")
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(201);
      expect(storage.addGroceryItemToPantryAtomically).toHaveBeenCalledWith(
        expect.objectContaining({ quantity: "1000", unit: "g" }),
        1,
        1,
      );
    });

    it("returns 409 when the item was already added to the pantry", async () => {
      vi.mocked(storage.getSubscriptionStatus).mockResolvedValue({
        tier: "premium",
        expiresAt: null,
      });
      vi.mocked(storage.getEffectiveTierForUser).mockResolvedValue("premium");
      vi.mocked(storage.getGroceryListItemForUser).mockResolvedValue(
        createMockGroceryListItem({ name: "Milk" }),
      );
      vi.mocked(storage.addGroceryItemToPantryAtomically).mockResolvedValue(
        undefined,
      );

      const res = await request(app)
        .post("/api/meal-plan/grocery-lists/1/items/1/add-to-pantry")
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(409);
      expect(res.body.code).toBe("CONFLICT");
    });

    it("returns 400 LIMIT_REACHED when the pantry is full", async () => {
      vi.mocked(storage.getSubscriptionStatus).mockResolvedValue({
        tier: "premium",
        expiresAt: null,
      });
      vi.mocked(storage.getEffectiveTierForUser).mockResolvedValue("premium");
      vi.mocked(storage.getGroceryListItemForUser).mockResolvedValue(
        createMockGroceryListItem({ name: "Milk" }),
      );
      vi.mocked(storage.addGroceryItemToPantryAtomically).mockResolvedValue(
        "limit_reached",
      );

      const res = await request(app)
        .post("/api/meal-plan/grocery-lists/1/items/1/add-to-pantry")
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(400);
      expect(res.body.code).toBe("LIMIT_REACHED");
    });

    it("returns 400 for invalid IDs", async () => {
      vi.mocked(storage.getSubscriptionStatus).mockResolvedValue({
        tier: "premium",
        expiresAt: null,
      });
      vi.mocked(storage.getEffectiveTierForUser).mockResolvedValue("premium");

      const res = await request(app)
        .post("/api/meal-plan/grocery-lists/abc/items/1/add-to-pantry")
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(400);
    });

    it("returns 404 when list not found", async () => {
      vi.mocked(storage.getSubscriptionStatus).mockResolvedValue({
        tier: "premium",
        expiresAt: null,
      });
      vi.mocked(storage.getEffectiveTierForUser).mockResolvedValue("premium");
      vi.mocked(storage.getGroceryListItemForUser).mockResolvedValue(undefined);

      const res = await request(app)
        .post("/api/meal-plan/grocery-lists/999/items/1/add-to-pantry")
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(404);
    });

    it("returns 404 when grocery item not found in list", async () => {
      vi.mocked(storage.getSubscriptionStatus).mockResolvedValue({
        tier: "premium",
        expiresAt: null,
      });
      vi.mocked(storage.getEffectiveTierForUser).mockResolvedValue("premium");
      vi.mocked(storage.getGroceryListItemForUser).mockResolvedValue(undefined);

      const res = await request(app)
        .post("/api/meal-plan/grocery-lists/1/items/999/add-to-pantry")
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(404);
    });

    it("returns 500 on storage error", async () => {
      vi.mocked(storage.getSubscriptionStatus).mockResolvedValue({
        tier: "premium",
        expiresAt: null,
      });
      vi.mocked(storage.getEffectiveTierForUser).mockResolvedValue("premium");
      vi.mocked(storage.getGroceryListItemForUser).mockResolvedValue(
        createMockGroceryListItem({ name: "Milk" }),
      );
      vi.mocked(storage.addGroceryItemToPantryAtomically).mockRejectedValue(
        new Error("DB error"),
      );

      const res = await request(app)
        .post("/api/meal-plan/grocery-lists/1/items/1/add-to-pantry")
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(500);
    });
  });
});
