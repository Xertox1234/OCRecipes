import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";

import { storage } from "../../storage";
import { register } from "../pantry";
import { createMockPantryItem } from "../../__tests__/factories";

vi.mock("../../storage", () => ({
  storage: {
    getSubscriptionStatus: vi.fn(),
    getEffectiveTierForUser: vi.fn(),
    getPantryItems: vi.fn(),
    createPantryItemsUnderCap: vi.fn(),
    updatePantryItem: vi.fn(),
    deletePantryItem: vi.fn(),
    getExpiringPantryItems: vi.fn(),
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

function mockPremium() {
  vi.mocked(storage.getSubscriptionStatus).mockResolvedValue({
    tier: "premium",
    expiresAt: null,
  });
  vi.mocked(storage.getEffectiveTierForUser).mockResolvedValue("premium");
}

const mockItem = createMockPantryItem({
  name: "Rice",
  quantity: "2",
  unit: "kg",
  category: "grains",
});

describe("Pantry Routes", () => {
  let app: express.Express;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(storage.getEffectiveTierForUser).mockResolvedValue("free");
    app = createApp();
  });

  describe("GET /api/pantry", () => {
    it("returns pantry items", async () => {
      mockPremium();
      vi.mocked(storage.getPantryItems).mockResolvedValue([mockItem]);

      const res = await request(app)
        .get("/api/pantry")
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(200);
      expect(res.body).toHaveLength(1);
    });

    it("is open to a free user", async () => {
      vi.mocked(storage.getSubscriptionStatus).mockResolvedValue(undefined);
      vi.mocked(storage.getEffectiveTierForUser).mockResolvedValue("free");
      vi.mocked(storage.getPantryItems).mockResolvedValue([
        createMockPantryItem(),
      ]);

      const res = await request(app)
        .get("/api/pantry")
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(200);
      expect(res.body).toHaveLength(1);
    });
  });

  describe("POST /api/pantry", () => {
    it("creates a pantry item", async () => {
      mockPremium();
      vi.mocked(storage.createPantryItemsUnderCap).mockResolvedValue({
        created: [mockItem],
        skipped: 0,
      });

      const res = await request(app)
        .post("/api/pantry")
        .set("Authorization", "Bearer token")
        .send({ name: "Rice", quantity: "2", unit: "kg", category: "grains" });

      expect(res.status).toBe(201);
      expect(res.body.name).toBe("Rice");
    });

    it("returns 400 LIMIT_REACHED when the pantry is full", async () => {
      mockPremium();
      vi.mocked(storage.createPantryItemsUnderCap).mockResolvedValue({
        created: [],
        skipped: 1,
      });

      const res = await request(app)
        .post("/api/pantry")
        .set("Authorization", "Bearer token")
        .send({ name: "Rice", quantity: "2" });

      expect(res.status).toBe(400);
      expect(res.body.code).toBe("LIMIT_REACHED");
    });

    it("returns 400 for missing name", async () => {
      mockPremium();

      const res = await request(app)
        .post("/api/pantry")
        .set("Authorization", "Bearer token")
        .send({ quantity: "2" });

      expect(res.status).toBe(400);
    });

    it("is open to a free user", async () => {
      vi.mocked(storage.getSubscriptionStatus).mockResolvedValue(undefined);
      vi.mocked(storage.getEffectiveTierForUser).mockResolvedValue("free");
      vi.mocked(storage.createPantryItemsUnderCap).mockResolvedValue({
        created: [createMockPantryItem({ name: "Rice" })],
        skipped: 0,
      });

      const res = await request(app)
        .post("/api/pantry")
        .set("Authorization", "Bearer token")
        .send({ name: "Rice" });

      expect(res.status).toBe(201);
    });
  });

  describe("PUT /api/pantry/:id", () => {
    it("updates a pantry item", async () => {
      mockPremium();
      vi.mocked(storage.updatePantryItem).mockResolvedValue(
        createMockPantryItem({
          name: "Brown Rice",
          quantity: "2",
          unit: "kg",
          category: "grains",
        }),
      );

      const res = await request(app)
        .put("/api/pantry/1")
        .set("Authorization", "Bearer token")
        .send({ name: "Brown Rice" });

      expect(res.status).toBe(200);
      expect(res.body.name).toBe("Brown Rice");
    });

    // zod 4 applies a field's .default() even inside .partial(), so a
    // name-only edit silently reset the stored category to "other".
    it("passes only the sent fields to storage (no defaulted category)", async () => {
      mockPremium();
      vi.mocked(storage.updatePantryItem).mockResolvedValue(
        createMockPantryItem({ name: "Brown Rice", category: "grains" }),
      );

      const res = await request(app)
        .put("/api/pantry/1")
        .set("Authorization", "Bearer token")
        .send({ name: "Brown Rice" });

      expect(res.status).toBe(200);
      expect(vi.mocked(storage.updatePantryItem).mock.calls[0][2]).toEqual({
        name: "Brown Rice",
      });
    });

    it("returns 404 when item not found", async () => {
      mockPremium();
      vi.mocked(storage.updatePantryItem).mockResolvedValue(undefined);

      const res = await request(app)
        .put("/api/pantry/999")
        .set("Authorization", "Bearer token")
        .send({ name: "Updated" });

      expect(res.status).toBe(404);
    });

    it("returns 400 for invalid ID", async () => {
      mockPremium();

      const res = await request(app)
        .put("/api/pantry/abc")
        .set("Authorization", "Bearer token")
        .send({ name: "Updated" });

      expect(res.status).toBe(400);
    });

    it("returns 400 for empty body", async () => {
      mockPremium();

      const res = await request(app)
        .put("/api/pantry/1")
        .set("Authorization", "Bearer token")
        .send({});

      expect(res.status).toBe(400);
    });
  });

  describe("DELETE /api/pantry/:id", () => {
    it("deletes a pantry item", async () => {
      mockPremium();
      vi.mocked(storage.deletePantryItem).mockResolvedValue(true);

      const res = await request(app)
        .delete("/api/pantry/1")
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(204);
    });

    it("returns 404 when item not found", async () => {
      mockPremium();
      vi.mocked(storage.deletePantryItem).mockResolvedValue(false);

      const res = await request(app)
        .delete("/api/pantry/999")
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(404);
    });

    it("returns 400 for invalid ID", async () => {
      mockPremium();

      const res = await request(app)
        .delete("/api/pantry/abc")
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(400);
    });
  });

  describe("GET /api/pantry/expiring", () => {
    it("returns expiring items", async () => {
      mockPremium();
      vi.mocked(storage.getExpiringPantryItems).mockResolvedValue([mockItem]);

      const res = await request(app)
        .get("/api/pantry/expiring")
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(200);
      expect(res.body).toHaveLength(1);
    });

    it("is open to a free user", async () => {
      vi.mocked(storage.getSubscriptionStatus).mockResolvedValue(undefined);
      vi.mocked(storage.getEffectiveTierForUser).mockResolvedValue("free");
      vi.mocked(storage.getExpiringPantryItems).mockResolvedValue([
        createMockPantryItem(),
      ]);

      const res = await request(app)
        .get("/api/pantry/expiring")
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(200);
    });
  });
});
