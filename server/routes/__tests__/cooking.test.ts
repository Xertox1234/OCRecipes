import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import express from "express";
import request from "supertest";

import { storage } from "../../storage";
import { logger } from "../../lib/logger";
import { register, MAX_PHOTOS_PER_SESSION } from "../cooking";
import {
  cookingSessionStore,
  COOKING_MAX_PER_USER,
  COOKING_MAX_GLOBAL,
} from "../../storage/sessions";
import { batchNutritionLookup } from "../../services/nutrition-lookup";
import type { NutritionData } from "../../services/nutrition-lookup";
import { generateRecipeContent } from "../../services/recipe-generation";
import { getSubstitutions } from "../../services/ingredient-substitution";
import {
  analyzeIngredientPhoto,
  IngredientAnalysisError,
} from "../../services/cooking-session";
import type {
  CookingSessionIngredient,
  RecipeContent,
  SubstitutionResult,
} from "@shared/types/cook-session";
import {
  createMockUserProfile,
  createMockNutritionData,
  createMockScannedItem,
} from "../../__tests__/factories";

vi.mock("../../storage", async () => {
  const sessions = await import("../../storage/sessions");
  return {
    storage: {
      getSubscriptionStatus: vi.fn(),
      getEffectiveTierForUser: vi.fn(),
      getUserProfile: vi.fn(),
      createScannedItemWithLog: vi.fn(),
      getDailyRecipeGenerationCount: vi.fn().mockResolvedValue(0),
      logRecipeGenerationWithLimitCheck: vi.fn().mockResolvedValue(true),
      incrementRecipePopularity: vi.fn().mockResolvedValue(undefined),
      cookingSessionStore: sessions.cookingSessionStore,
    },
  };
});

vi.mock("../../middleware/auth");

vi.mock("express-rate-limit");

vi.mock("../../lib/error-reporter", () => ({ reportError: vi.fn() }));

const { mockAiConfigured } = vi.hoisted(() => ({
  mockAiConfigured: { current: true },
}));

vi.mock("../../lib/openai", () => ({
  get isAiConfigured() {
    return mockAiConfigured.current;
  },
}));

// cooking-session (loaded for real below) imports aiChat; stub it so the
// partial lib/openai mock above is never asked for the `openai` client.
vi.mock("../../lib/ai-client", () => ({ aiChat: vi.fn() }));

// Mock only analyzeIngredientPhoto; let calculateSessionNutrition,
// and IngredientAnalysisError pass through to real
// implementations (nutrition functions use the mocked batchNutritionLookup
// and cooking-adjustment modules).
vi.mock("../../services/cooking-session", async () => {
  const actual = await vi.importActual("../../services/cooking-session");
  return {
    ...actual,
    analyzeIngredientPhoto: vi.fn(),
  };
});

vi.mock("../../services/nutrition-lookup", () => ({
  batchNutritionLookup: vi.fn(),
}));

vi.mock("../../services/cooking-adjustment", () => ({
  calculateCookedNutrition: vi.fn().mockReturnValue({
    calories: 150,
    protein: 25,
    carbs: 0,
    fat: 5,
    fiber: 0,
    sugar: 0,
    sodium: 60,
    adjustmentApplied: true,
  }),
  preparationToCookingMethod: vi.fn().mockReturnValue("grilled"),
}));

vi.mock("../../services/recipe-generation", () => ({
  generateRecipeContent: vi.fn(),
}));

vi.mock("../../services/ingredient-substitution", () => ({
  getSubstitutions: vi.fn(),
}));

const { mockFileBuffer, mockFilePresent } = vi.hoisted(() => ({
  mockFileBuffer: {
    current: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]),
  },
  // When false, the multer mock leaves req.file undefined — simulates a
  // request with no uploaded file. Reset to true in beforeEach (clearAllMocks
  // does NOT reset a hoisted plain object, so a leaked false would break
  // later photo tests).
  mockFilePresent: { current: true },
}));

vi.mock("multer", () => {
  const multerMock = () => ({
    single:
      () =>
      (
        req: express.Request,
        _res: express.Response,
        next: express.NextFunction,
      ) => {
        if (mockFilePresent.current) {
          req.file = {
            buffer: mockFileBuffer.current,
            mimetype: "image/jpeg",
            originalname: "test.jpg",
            size: mockFileBuffer.current.length,
          } as Express.Multer.File;
        }
        next();
      },
  });
  multerMock.memoryStorage = () => ({});
  return { default: multerMock };
});

function createApp() {
  const app = express();
  app.use(express.json());
  register(app);
  return app;
}

function setupPremiumMock() {
  vi.mocked(storage.getSubscriptionStatus).mockResolvedValue({
    tier: "premium" as const,
    expiresAt: null,
  });
  vi.mocked(storage.getEffectiveTierForUser).mockResolvedValue("premium");
}

function setupFreeMock() {
  vi.mocked(storage.getSubscriptionStatus).mockResolvedValue({
    tier: "free" as const,
    expiresAt: null,
  });
  vi.mocked(storage.getEffectiveTierForUser).mockResolvedValue("free");
}

const mockIngredient: CookingSessionIngredient = {
  id: "ing-1",
  name: "chicken breast",
  quantity: 200,
  unit: "g",
  confidence: 0.9,
  category: "protein",
  photoId: "photo-1",
  userEdited: false,
};

describe("Cooking Routes", () => {
  let app: express.Express;

  beforeEach(() => {
    vi.clearAllMocks();
    // Reset hoisted toggles — clearAllMocks does not reset a hoisted plain
    // object, so a leaked false would break later photo tests.
    mockFilePresent.current = true;
    mockAiConfigured.current = true;
    vi.mocked(storage.getEffectiveTierForUser).mockResolvedValue("free");
    cookingSessionStore._internals.store.clear();
    cookingSessionStore._internals.userCount.clear();
    // Clear any pending timeouts
    for (const [, timeout] of cookingSessionStore._internals.timeouts) {
      clearTimeout(timeout);
    }
    cookingSessionStore._internals.timeouts.clear();
    app = createApp();
  });

  afterEach(() => {
    // Clean up any timeouts created during tests to prevent leaks
    for (const [, timeout] of cookingSessionStore._internals.timeouts) {
      clearTimeout(timeout);
    }
    cookingSessionStore._internals.timeouts.clear();
  });

  describe("POST /api/cooking/sessions", () => {
    it("creates a cooking session for premium user", async () => {
      setupPremiumMock();

      const res = await request(app)
        .post("/api/cooking/sessions")
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(201);
      expect(res.body.id).toBeDefined();
      expect(res.body.ingredients).toEqual([]);
      expect(res.body.photos).toEqual([]);
      expect(res.body.createdAt).toBeDefined();
    });

    // The create route drops a body it can't parse instead of answering 400.
    // An id past the Postgres integer range used to be kept, then threw in
    // the popularity increment after the log.
    it("drops a sourceCommunityRecipeId past the Postgres integer range", async () => {
      setupPremiumMock();

      const res = await request(app)
        .post("/api/cooking/sessions")
        .set("Authorization", "Bearer token")
        .send({ sourceCommunityRecipeId: 2147483648 });

      expect(res.status).toBe(201);
      const session = cookingSessionStore._internals.store.get(res.body.id);
      expect(session?.sourceCommunityRecipeId).toBeUndefined();
    });

    it("returns 403 for free tier user", async () => {
      setupFreeMock();

      const res = await request(app)
        .post("/api/cooking/sessions")
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(403);
    });

    it("returns 429 when user session limit is reached", async () => {
      setupPremiumMock();

      // Fill up user sessions for userId "1" (set by auth mock)
      for (let i = 0; i < COOKING_MAX_PER_USER; i++) {
        cookingSessionStore._internals.store.set(`existing-${i}`, {
          id: `existing-${i}`,
          userId: "1",
          ingredients: [],
          photos: [],
          createdAt: Date.now(),
        });
      }
      cookingSessionStore._internals.userCount.set("1", COOKING_MAX_PER_USER);

      const res = await request(app)
        .post("/api/cooking/sessions")
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(429);
      expect(res.body.code).toBe("USER_SESSION_LIMIT");
    });

    it("returns 429 when global session limit is reached", async () => {
      setupPremiumMock();

      for (let i = 0; i < COOKING_MAX_GLOBAL; i++) {
        cookingSessionStore._internals.store.set(`global-${i}`, {
          id: `global-${i}`,
          userId: "other-user",
          ingredients: [],
          photos: [],
          createdAt: Date.now(),
        });
      }

      const res = await request(app)
        .post("/api/cooking/sessions")
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(429);
      expect(res.body.code).toBe("SESSION_LIMIT_REACHED");
    });
  });

  describe("GET /api/cooking/sessions/:id", () => {
    it("returns a session for the owning user", async () => {
      const sessionId = "test-session-1";
      cookingSessionStore._internals.store.set(sessionId, {
        id: sessionId,
        userId: "1", // matches __mocks__/auth.ts req.userId
        ingredients: [mockIngredient],
        photos: [{ id: "photo-1", addedAt: Date.now() }],
        createdAt: Date.now(),
      });

      const res = await request(app)
        .get(`/api/cooking/sessions/${sessionId}`)
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(200);
      expect(res.body.id).toBe(sessionId);
      expect(res.body.ingredients).toHaveLength(1);
      expect(res.body.photos).toHaveLength(1);
    });

    it("returns 404 for non-existent session", async () => {
      const res = await request(app)
        .get("/api/cooking/sessions/nonexistent")
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(404);
      expect(res.body.code).toBe("SESSION_NOT_FOUND");
    });

    it("returns 403 when session belongs to another user", async () => {
      const sessionId = "other-user-session";
      cookingSessionStore._internals.store.set(sessionId, {
        id: sessionId,
        userId: "other-user-id",
        ingredients: [],
        photos: [],
        createdAt: Date.now(),
      });

      const res = await request(app)
        .get(`/api/cooking/sessions/${sessionId}`)
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(404);
    });
  });

  describe("POST /api/cooking/sessions/:id/photos", () => {
    it("analyzes a photo and adds detected ingredients", async () => {
      const sessionId = "photo-session";
      cookingSessionStore._internals.store.set(sessionId, {
        id: sessionId,
        userId: "1",
        ingredients: [],
        photos: [],
        createdAt: Date.now(),
      });

      vi.mocked(analyzeIngredientPhoto).mockResolvedValue([
        {
          id: "detected-1",
          name: "chicken breast",
          quantity: 200,
          unit: "g",
          confidence: 0.9,
          category: "protein",
          photoId: "",
          userEdited: false,
        },
      ]);

      vi.mocked(storage.getUserProfile).mockResolvedValue(undefined);

      const res = await request(app)
        .post(`/api/cooking/sessions/${sessionId}/photos`)
        .set("Authorization", "Bearer token")
        .attach("photo", Buffer.from("fake"), "test.jpg");

      expect(res.status).toBe(200);
      expect(res.body.ingredients).toHaveLength(1);
      expect(res.body.ingredients[0].name).toBe("chicken breast");
      expect(res.body.newDetections).toBe(1);
      expect(res.body.photos).toHaveLength(1);
    });

    it("returns 404 for non-existent session", async () => {
      const res = await request(app)
        .post("/api/cooking/sessions/nonexistent/photos")
        .set("Authorization", "Bearer token")
        .attach("photo", Buffer.from("fake"), "test.jpg");

      expect(res.status).toBe(404);
    });

    it("returns 400 when max photos reached", async () => {
      const sessionId = "full-photos-session";
      const photos = Array.from({ length: MAX_PHOTOS_PER_SESSION }, (_, i) => ({
        id: `photo-${i}`,
        addedAt: Date.now(),
      }));
      cookingSessionStore._internals.store.set(sessionId, {
        id: sessionId,
        userId: "1",
        ingredients: [],
        photos,
        createdAt: Date.now(),
      });

      const res = await request(app)
        .post(`/api/cooking/sessions/${sessionId}/photos`)
        .set("Authorization", "Bearer token")
        .attach("photo", Buffer.from("fake"), "test.jpg");

      expect(res.status).toBe(400);
    });

    it("returns 503 (not 400) when file is missing and AI is unconfigured", async () => {
      // Intentional precedence: checkAiConfigured (503) runs before
      // requireValidImage (400). For the nonsensical "no file + AI offline"
      // request the service-availability guard wins. See
      // server/routes/cooking.ts photos handler comment.
      mockFilePresent.current = false;
      mockAiConfigured.current = false;

      const sessionId = "no-file-no-ai-session";
      cookingSessionStore._internals.store.set(sessionId, {
        id: sessionId,
        userId: "1",
        ingredients: [],
        photos: [],
        createdAt: Date.now(),
      });

      const res = await request(app)
        .post(`/api/cooking/sessions/${sessionId}/photos`)
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(503);
    });

    it("returns 400 when file is missing and AI is configured", async () => {
      // Pins the ordering: with AI configured, the missing-file guard is
      // reached and returns 400. Together with the 503 test above this proves
      // the guard order is 503-first, not 400-first.
      mockFilePresent.current = false;
      mockAiConfigured.current = true;

      const sessionId = "no-file-with-ai-session";
      cookingSessionStore._internals.store.set(sessionId, {
        id: sessionId,
        userId: "1",
        ingredients: [],
        photos: [],
        createdAt: Date.now(),
      });

      const res = await request(app)
        .post(`/api/cooking/sessions/${sessionId}/photos`)
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(400);
    });

    it("returns 500 when analysis returns no content", async () => {
      const sessionId = "no-content-session";
      cookingSessionStore._internals.store.set(sessionId, {
        id: sessionId,
        userId: "1",
        ingredients: [],
        photos: [],
        createdAt: Date.now(),
      });

      vi.mocked(analyzeIngredientPhoto).mockRejectedValue(
        new IngredientAnalysisError("No response from ingredient analysis"),
      );

      const res = await request(app)
        .post(`/api/cooking/sessions/${sessionId}/photos`)
        .set("Authorization", "Bearer token")
        .attach("photo", Buffer.from("fake"), "test.jpg");

      expect(res.status).toBe(500);
    });

    it("returns 500 when analysis returns invalid JSON", async () => {
      const sessionId = "bad-json-session";
      cookingSessionStore._internals.store.set(sessionId, {
        id: sessionId,
        userId: "1",
        ingredients: [],
        photos: [],
        createdAt: Date.now(),
      });

      vi.mocked(analyzeIngredientPhoto).mockRejectedValue(
        new IngredientAnalysisError("Invalid JSON from ingredient analysis"),
      );

      const res = await request(app)
        .post(`/api/cooking/sessions/${sessionId}/photos`)
        .set("Authorization", "Bearer token")
        .attach("photo", Buffer.from("fake"), "test.jpg");

      expect(res.status).toBe(500);
    });

    it("reports an analysis failure to Sentry and hides the internal message", async () => {
      const { reportError } = await import("../../lib/error-reporter");
      vi.mocked(reportError).mockClear();
      const sessionId = "report-analysis-session";
      cookingSessionStore._internals.store.set(sessionId, {
        id: sessionId,
        userId: "1",
        ingredients: [],
        photos: [],
        createdAt: Date.now(),
      });
      const error = new IngredientAnalysisError(
        "No response from ingredient analysis",
      );
      vi.mocked(analyzeIngredientPhoto).mockRejectedValue(error);

      const res = await request(app)
        .post(`/api/cooking/sessions/${sessionId}/photos`)
        .set("Authorization", "Bearer token")
        .attach("photo", Buffer.from("fake"), "test.jpg");

      expect(res.status).toBe(500);
      expect(res.body.error).toBe("Failed to add cooking photo");
      expect(reportError).toHaveBeenCalledWith(error, "add cooking photo");
    });

    it("returns allergen warnings when user has allergies", async () => {
      const sessionId = "allergen-session";
      cookingSessionStore._internals.store.set(sessionId, {
        id: sessionId,
        userId: "1",
        ingredients: [],
        photos: [],
        createdAt: Date.now(),
      });

      vi.mocked(analyzeIngredientPhoto).mockResolvedValue([
        {
          id: "detected-2",
          name: "peanut butter",
          quantity: 30,
          unit: "g",
          confidence: 0.95,
          category: "other",
          photoId: "",
          userEdited: false,
        },
      ]);

      vi.mocked(storage.getUserProfile).mockResolvedValue(
        createMockUserProfile({
          allergies: [{ name: "peanuts", severity: "severe" }],
        }),
      );

      const res = await request(app)
        .post(`/api/cooking/sessions/${sessionId}/photos`)
        .set("Authorization", "Bearer token")
        .attach("photo", Buffer.from("fake"), "test.jpg");

      expect(res.status).toBe(200);
      expect(res.body.allergenWarnings).toBeDefined();
      expect(res.body.allergenCheckFailed).toBe(false);
    });

    it("flags allergenCheckFailed and logs when the allergen check throws (not 'no allergens')", async () => {
      const sessionId = "allergen-fail-session";
      cookingSessionStore._internals.store.set(sessionId, {
        id: sessionId,
        userId: "1",
        ingredients: [],
        photos: [],
        createdAt: Date.now(),
      });
      vi.mocked(analyzeIngredientPhoto).mockResolvedValue([
        {
          id: "detected-3",
          name: "peanut butter",
          quantity: 30,
          unit: "g",
          confidence: 0.95,
          category: "other",
          photoId: "",
          userEdited: false,
        },
      ]);
      const dbError = new Error("connection terminated");
      vi.mocked(storage.getUserProfile).mockRejectedValue(dbError);
      const warnSpy = vi.spyOn(logger, "warn");

      const res = await request(app)
        .post(`/api/cooking/sessions/${sessionId}/photos`)
        .set("Authorization", "Bearer token")
        .attach("photo", Buffer.from("fake"), "test.jpg");

      // The session still works, but the empty list must not read as
      // "no allergens found".
      expect(res.status).toBe(200);
      expect(res.body.allergenWarnings).toEqual([]);
      expect(res.body.allergenCheckFailed).toBe(true);
      expect(warnSpy).toHaveBeenCalledWith(
        expect.objectContaining({ err: dbError }),
        expect.stringContaining("allergen"),
      );
      warnSpy.mockRestore();
    });
  });

  describe("PATCH /api/cooking/sessions/:id/ingredients/:ingredientId", () => {
    it("edits an ingredient name", async () => {
      const sessionId = "edit-session";
      cookingSessionStore._internals.store.set(sessionId, {
        id: sessionId,
        userId: "1",
        ingredients: [{ ...mockIngredient }],
        photos: [],
        createdAt: Date.now(),
      });

      const res = await request(app)
        .patch(`/api/cooking/sessions/${sessionId}/ingredients/ing-1`)
        .set("Authorization", "Bearer token")
        .send({ name: "grilled chicken" });

      expect(res.status).toBe(200);
      expect(res.body.ingredient.name).toBe("grilled chicken");
      expect(res.body.ingredient.userEdited).toBe(true);
    });

    it("edits ingredient quantity and unit", async () => {
      const sessionId = "edit-qty-session";
      cookingSessionStore._internals.store.set(sessionId, {
        id: sessionId,
        userId: "1",
        ingredients: [{ ...mockIngredient }],
        photos: [],
        createdAt: Date.now(),
      });

      const res = await request(app)
        .patch(`/api/cooking/sessions/${sessionId}/ingredients/ing-1`)
        .set("Authorization", "Bearer token")
        .send({ quantity: 300, unit: "g" });

      expect(res.status).toBe(200);
      expect(res.body.ingredient.quantity).toBe(300);
      expect(res.body.ingredient.unit).toBe("g");
    });

    it("returns 404 for non-existent ingredient", async () => {
      const sessionId = "edit-notfound-session";
      cookingSessionStore._internals.store.set(sessionId, {
        id: sessionId,
        userId: "1",
        ingredients: [{ ...mockIngredient }],
        photos: [],
        createdAt: Date.now(),
      });

      const res = await request(app)
        .patch(`/api/cooking/sessions/${sessionId}/ingredients/nonexistent`)
        .set("Authorization", "Bearer token")
        .send({ name: "new name" });

      expect(res.status).toBe(404);
      expect(res.body.code).toBe("INGREDIENT_NOT_FOUND");
    });

    it("returns 400 for invalid edit data", async () => {
      const sessionId = "edit-invalid-session";
      cookingSessionStore._internals.store.set(sessionId, {
        id: sessionId,
        userId: "1",
        ingredients: [{ ...mockIngredient }],
        photos: [],
        createdAt: Date.now(),
      });

      const res = await request(app)
        .patch(`/api/cooking/sessions/${sessionId}/ingredients/ing-1`)
        .set("Authorization", "Bearer token")
        .send({ quantity: -5 }); // must be positive

      expect(res.status).toBe(400);
    });

    it("returns 404 for non-existent session", async () => {
      const res = await request(app)
        .patch("/api/cooking/sessions/nonexistent/ingredients/ing-1")
        .set("Authorization", "Bearer token")
        .send({ name: "test" });

      expect(res.status).toBe(404);
    });
  });

  describe("DELETE /api/cooking/sessions/:id/ingredients/:ingredientId", () => {
    it("deletes an ingredient from the session", async () => {
      const sessionId = "delete-ing-session";
      cookingSessionStore._internals.store.set(sessionId, {
        id: sessionId,
        userId: "1",
        ingredients: [
          { ...mockIngredient },
          { ...mockIngredient, id: "ing-2", name: "rice" },
        ],
        photos: [],
        createdAt: Date.now(),
      });

      const res = await request(app)
        .delete(`/api/cooking/sessions/${sessionId}/ingredients/ing-1`)
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(200);
      expect(res.body.ingredients).toHaveLength(1);
      expect(res.body.ingredients[0].name).toBe("rice");
    });

    it("returns 404 for non-existent ingredient", async () => {
      const sessionId = "delete-notfound-session";
      cookingSessionStore._internals.store.set(sessionId, {
        id: sessionId,
        userId: "1",
        ingredients: [{ ...mockIngredient }],
        photos: [],
        createdAt: Date.now(),
      });

      const res = await request(app)
        .delete(`/api/cooking/sessions/${sessionId}/ingredients/nonexistent`)
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(404);
      expect(res.body.code).toBe("INGREDIENT_NOT_FOUND");
    });

    it("returns 404 for non-existent session", async () => {
      const res = await request(app)
        .delete("/api/cooking/sessions/nonexistent/ingredients/ing-1")
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(404);
    });
  });

  describe("POST /api/cooking/sessions/:id/nutrition", () => {
    it("returns nutrition summary for session ingredients", async () => {
      const sessionId = "nutrition-session";
      cookingSessionStore._internals.store.set(sessionId, {
        id: sessionId,
        userId: "1",
        ingredients: [{ ...mockIngredient }],
        photos: [],
        createdAt: Date.now(),
      });

      vi.mocked(batchNutritionLookup).mockResolvedValue(
        new Map<string, NutritionData | null>([
          [
            "chicken breast",
            // per 100 g; the 200 g ingredient is twice this
            createMockNutritionData({
              calories: 165,
              protein: 31,
              carbs: 0,
              fat: 3.6,
              fiber: 0,
              sugar: 0,
              sodium: 60,
            }),
          ],
        ]),
      );

      const res = await request(app)
        .post(`/api/cooking/sessions/${sessionId}/nutrition`)
        .set("Authorization", "Bearer token")
        .send({});

      expect(res.status).toBe(200);
      expect(res.body.total).toBeDefined();
      expect(res.body.total.calories).toBe(330);
      expect(res.body.items).toHaveLength(1);
      expect(res.body.items[0].name).toBe("chicken breast");
    });

    it("returns 400 when session has no ingredients", async () => {
      const sessionId = "empty-nutrition-session";
      cookingSessionStore._internals.store.set(sessionId, {
        id: sessionId,
        userId: "1",
        ingredients: [],
        photos: [],
        createdAt: Date.now(),
      });

      const res = await request(app)
        .post(`/api/cooking/sessions/${sessionId}/nutrition`)
        .set("Authorization", "Bearer token")
        .send({});

      expect(res.status).toBe(400);
    });

    it("handles ingredients with no nutrition data", async () => {
      const sessionId = "no-nutrition-session";
      cookingSessionStore._internals.store.set(sessionId, {
        id: sessionId,
        userId: "1",
        ingredients: [{ ...mockIngredient }],
        photos: [],
        createdAt: Date.now(),
      });

      vi.mocked(batchNutritionLookup).mockResolvedValue(
        new Map<string, NutritionData | null>(),
      );

      const res = await request(app)
        .post(`/api/cooking/sessions/${sessionId}/nutrition`)
        .set("Authorization", "Bearer token")
        .send({});

      expect(res.status).toBe(200);
      expect(res.body.total.calories).toBe(0);
      expect(res.body.items[0].calories).toBe(0);
    });

    it("applies cooking method adjustments", async () => {
      const sessionId = "cooking-method-session";
      cookingSessionStore._internals.store.set(sessionId, {
        id: sessionId,
        userId: "1",
        ingredients: [{ ...mockIngredient }],
        photos: [],
        createdAt: Date.now(),
      });

      vi.mocked(batchNutritionLookup).mockResolvedValue(
        new Map<string, NutritionData | null>([
          [
            "chicken breast",
            // per 100 g; the 200 g ingredient is twice this
            createMockNutritionData({
              calories: 165,
              protein: 31,
              carbs: 0,
              fat: 3.6,
              fiber: 0,
              sugar: 0,
              sodium: 60,
            }),
          ],
        ]),
      );

      const res = await request(app)
        .post(`/api/cooking/sessions/${sessionId}/nutrition`)
        .set("Authorization", "Bearer token")
        .send({ cookingMethod: "grilled" });

      expect(res.status).toBe(200);
      // cookingMethod was applied, so values come from the mock
      expect(res.body.items[0].cookingMethodApplied).toBe("grilled");
    });

    it("returns 404 for non-existent session", async () => {
      const res = await request(app)
        .post("/api/cooking/sessions/nonexistent/nutrition")
        .set("Authorization", "Bearer token")
        .send({});

      expect(res.status).toBe(404);
    });
  });

  describe("POST /api/cooking/sessions/:id/log", () => {
    it("logs a meal and clears the session", async () => {
      const sessionId = "log-session";
      cookingSessionStore._internals.store.set(sessionId, {
        id: sessionId,
        userId: "1",
        ingredients: [{ ...mockIngredient }],
        photos: [],
        createdAt: Date.now(),
      });

      vi.mocked(batchNutritionLookup).mockResolvedValue(
        new Map<string, NutritionData | null>([
          [
            "chicken breast",
            // per 100 g; the 200 g ingredient is twice this
            createMockNutritionData({
              calories: 165,
              protein: 31,
              carbs: 0,
              fat: 3.6,
            }),
          ],
        ]),
      );

      const mockItem = createMockScannedItem({
        id: 42,
        userId: "1",
        productName: "chicken breast",
        calories: "330",
        protein: "62",
        carbs: "0",
        fat: "7",
        sourceType: "cook_session",
      });

      vi.mocked(storage.createScannedItemWithLog).mockResolvedValue(mockItem);

      const res = await request(app)
        .post(`/api/cooking/sessions/${sessionId}/log`)
        .set("Authorization", "Bearer token")
        .send({ mealType: "dinner" });

      expect(res.status).toBe(201);
      expect(res.body.sourceType).toBe("cook_session");
      expect(storage.createScannedItemWithLog).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: "1",
          sourceType: "cook_session",
          calories: "330",
          protein: "62",
          fat: "7.2",
        }),
        expect.objectContaining({ mealType: "dinner" }),
      );
      // Session should be cleared
      expect(cookingSessionStore._internals.store.has(sessionId)).toBe(false);
    });

    it("logs once when a double tap sends two overlapping requests", async () => {
      const sessionId = "double-tap-session";
      cookingSessionStore._internals.store.set(sessionId, {
        id: sessionId,
        userId: "1",
        ingredients: [{ ...mockIngredient }],
        photos: [],
        createdAt: Date.now(),
      });
      // Hold the nutrition lookup open so the second tap arrives mid-flight.
      const pendingLookups: (() => void)[] = [];
      const releaseLookups = () => pendingLookups.forEach((go) => go());
      vi.mocked(batchNutritionLookup).mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            pendingLookups.push(() =>
              resolve(
                new Map<string, NutritionData | null>([
                  [
                    "chicken breast",
                    createMockNutritionData({ calories: 165 }),
                  ],
                ]),
              ),
            );
          }),
      );
      vi.mocked(storage.createScannedItemWithLog).mockResolvedValue(
        createMockScannedItem({
          id: 43,
          userId: "1",
          sourceType: "cook_session",
        }),
      );

      const first = request(app)
        .post(`/api/cooking/sessions/${sessionId}/log`)
        .set("Authorization", "Bearer token")
        .send({ mealType: "dinner" })
        .then((r) => r);
      await vi.waitFor(() => expect(pendingLookups).toHaveLength(1));
      const secondRequest = request(app)
        .post(`/api/cooking/sessions/${sessionId}/log`)
        .set("Authorization", "Bearer token")
        .send({ mealType: "dinner" })
        .then((r) => r);
      // Unfixed, the second tap also reaches the lookup; release whatever
      // is pending once it has had the chance to.
      await new Promise((r) => setTimeout(r, 50));
      releaseLookups();
      const second = await secondRequest;
      releaseLookups();

      expect(second.status).toBe(409);
      expect((await first).status).toBe(201);
      expect(storage.createScannedItemWithLog).toHaveBeenCalledTimes(1);
    });

    // The summary applies each ingredient's preparation method; the log used
    // the raw totals, so the stored meal differed from the one the user saw
    // (audit 2026-10-29 M-data-4).
    it("logs the same totals the nutrition summary showed", async () => {
      const sessionId = "log-cooked-session";
      cookingSessionStore._internals.store.set(sessionId, {
        id: sessionId,
        userId: "1",
        ingredients: [{ ...mockIngredient, preparationMethod: "grilled" }],
        photos: [],
        createdAt: Date.now(),
      });
      vi.mocked(batchNutritionLookup).mockResolvedValue(
        new Map<string, NutritionData | null>([
          [
            "chicken breast",
            createMockNutritionData({
              calories: 165,
              protein: 31,
              carbs: 0,
              fat: 3.6,
            }),
          ],
        ]),
      );
      vi.mocked(storage.createScannedItemWithLog).mockResolvedValue(
        createMockScannedItem({ id: 43, userId: "1" }),
      );

      const summary = await request(app)
        .post(`/api/cooking/sessions/${sessionId}/nutrition`)
        .set("Authorization", "Bearer token")
        .send({});
      expect(summary.status).toBe(200);

      await request(app)
        .post(`/api/cooking/sessions/${sessionId}/log`)
        .set("Authorization", "Bearer token")
        .send({ mealType: "dinner" });

      expect(storage.createScannedItemWithLog).toHaveBeenCalledWith(
        expect.objectContaining({
          calories: String(summary.body.total.calories),
          protein: String(summary.body.total.protein),
          carbs: String(summary.body.total.carbs),
          fat: String(summary.body.total.fat),
        }),
        expect.anything(),
      );
    });

    it("returns 400 when session has no ingredients", async () => {
      const sessionId = "empty-log-session";
      cookingSessionStore._internals.store.set(sessionId, {
        id: sessionId,
        userId: "1",
        ingredients: [],
        photos: [],
        createdAt: Date.now(),
      });

      const res = await request(app)
        .post(`/api/cooking/sessions/${sessionId}/log`)
        .set("Authorization", "Bearer token")
        .send({});

      expect(res.status).toBe(400);
    });

    it("returns 404 for non-existent session", async () => {
      const res = await request(app)
        .post("/api/cooking/sessions/nonexistent/log")
        .set("Authorization", "Bearer token")
        .send({});

      expect(res.status).toBe(404);
    });

    it("asks for confirmation before logging a count unit counted as 100 g", async () => {
      cookingSessionStore._internals.store.set("unweighed", {
        id: "unweighed",
        userId: "1",
        ingredients: [
          {
            ...mockIngredient,
            id: "ing-egg",
            name: "egg",
            quantity: 6,
            unit: "piece",
          },
        ],
        photos: [],
        createdAt: Date.now(),
      });
      vi.mocked(batchNutritionLookup).mockResolvedValue(
        new Map<string, NutritionData | null>([
          ["egg", createMockNutritionData({ calories: 143 })],
        ]),
      );
      vi.mocked(storage.createScannedItemWithLog).mockResolvedValue(
        createMockScannedItem(),
      );

      const refused = await request(app)
        .post("/api/cooking/sessions/unweighed/log")
        .set("Authorization", "Bearer token")
        .send({});
      expect(refused.status).toBe(409);
      expect(refused.body.unweighedIngredients).toEqual(["egg"]);
      expect(storage.createScannedItemWithLog).not.toHaveBeenCalled();

      const confirmed = await request(app)
        .post("/api/cooking/sessions/unweighed/log")
        .set("Authorization", "Bearer token")
        .send({ confirmMissedLookups: true });
      expect(confirmed.status).toBe(201);
    });

    describe("missed nutrition lookups", () => {
      const addSession = (id: string, names: string[]) => {
        cookingSessionStore._internals.store.set(id, {
          id,
          userId: "1",
          ingredients: names.map((name, n) => ({
            ...mockIngredient,
            id: `ing-${n}`,
            name,
          })),
          photos: [],
          createdAt: Date.now(),
        });
      };

      it("asks for confirmation and logs nothing when every lookup missed", async () => {
        addSession("all-miss", ["mystery a", "mystery b"]);
        vi.mocked(batchNutritionLookup).mockResolvedValue(
          new Map<string, NutritionData | null>(),
        );

        const res = await request(app)
          .post("/api/cooking/sessions/all-miss/log")
          .set("Authorization", "Bearer token")
          .send({});

        expect(res.status).toBe(409);
        expect(res.body.missedLookups).toEqual(["mystery a", "mystery b"]);
        expect(storage.createScannedItemWithLog).not.toHaveBeenCalled();
        expect(cookingSessionStore._internals.store.has("all-miss")).toBe(true);
      });

      it("names only the missed ingredient on a partial miss", async () => {
        addSession("partial-miss", ["chicken breast", "mystery"]);
        vi.mocked(batchNutritionLookup).mockResolvedValue(
          new Map<string, NutritionData | null>([
            ["chicken breast", createMockNutritionData({ calories: 165 })],
          ]),
        );

        const res = await request(app)
          .post("/api/cooking/sessions/partial-miss/log")
          .set("Authorization", "Bearer token")
          .send({});

        expect(res.status).toBe(409);
        expect(res.body.missedLookups).toEqual(["mystery"]);
        expect(storage.createScannedItemWithLog).not.toHaveBeenCalled();
      });

      it("logs once the user confirmed the missed ingredients", async () => {
        addSession("confirmed-miss", ["mystery"]);
        vi.mocked(batchNutritionLookup).mockResolvedValue(
          new Map<string, NutritionData | null>(),
        );
        vi.mocked(storage.createScannedItemWithLog).mockResolvedValue(
          createMockScannedItem(),
        );

        const res = await request(app)
          .post("/api/cooking/sessions/confirmed-miss/log")
          .set("Authorization", "Bearer token")
          .send({ confirmMissedLookups: true });

        expect(res.status).toBe(201);
        expect(storage.createScannedItemWithLog).toHaveBeenCalledTimes(1);
      });
    });

    it("returns 500 when database transaction fails", async () => {
      const sessionId = "log-error-session";
      cookingSessionStore._internals.store.set(sessionId, {
        id: sessionId,
        userId: "1",
        ingredients: [{ ...mockIngredient }],
        photos: [],
        createdAt: Date.now(),
      });

      vi.mocked(batchNutritionLookup).mockResolvedValue(
        new Map<string, NutritionData | null>(),
      );
      vi.mocked(storage.createScannedItemWithLog).mockRejectedValue(
        new Error("DB error"),
      );

      const res = await request(app)
        .post(`/api/cooking/sessions/${sessionId}/log`)
        .set("Authorization", "Bearer token")
        .send({ confirmMissedLookups: true });

      expect(res.status).toBe(500);
    });
  });

  describe("POST /api/cooking/sessions/:id/recipe", () => {
    it("generates a recipe from session ingredients", async () => {
      setupPremiumMock();

      const sessionId = "recipe-session";
      cookingSessionStore._internals.store.set(sessionId, {
        id: sessionId,
        userId: "1",
        ingredients: [{ ...mockIngredient }],
        photos: [],
        createdAt: Date.now(),
      });

      vi.mocked(storage.getUserProfile).mockResolvedValue(undefined);
      vi.mocked(generateRecipeContent).mockResolvedValue({
        title: "Grilled Chicken",
        description: "Simple grilled chicken breast",
        difficulty: "Easy",
        timeEstimate: "20 minutes",
        ingredients: [{ name: "chicken breast", quantity: "2", unit: "" }],
        instructions: ["Season and grill"],
        dietTags: [],
      } satisfies RecipeContent);

      const res = await request(app)
        .post(`/api/cooking/sessions/${sessionId}/recipe`)
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(200);
      expect(res.body.title).toBe("Grilled Chicken");
    });

    it("returns 403 for free tier user", async () => {
      setupFreeMock();

      const sessionId = "recipe-free-session";
      cookingSessionStore._internals.store.set(sessionId, {
        id: sessionId,
        userId: "1",
        ingredients: [{ ...mockIngredient }],
        photos: [],
        createdAt: Date.now(),
      });

      const res = await request(app)
        .post(`/api/cooking/sessions/${sessionId}/recipe`)
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(403);
    });

    it("returns 400 when session has no ingredients", async () => {
      setupPremiumMock();

      const sessionId = "recipe-empty-session";
      cookingSessionStore._internals.store.set(sessionId, {
        id: sessionId,
        userId: "1",
        ingredients: [],
        photos: [],
        createdAt: Date.now(),
      });

      const res = await request(app)
        .post(`/api/cooking/sessions/${sessionId}/recipe`)
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(400);
    });

    it("returns 429 when daily recipe generation limit is reached (early check)", async () => {
      setupPremiumMock();
      vi.mocked(storage.getDailyRecipeGenerationCount).mockResolvedValue(20);

      const sessionId = "recipe-limit-session";
      cookingSessionStore._internals.store.set(sessionId, {
        id: sessionId,
        userId: "1",
        ingredients: [{ ...mockIngredient }],
        photos: [],
        createdAt: Date.now(),
      });

      const res = await request(app)
        .post(`/api/cooking/sessions/${sessionId}/recipe`)
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(429);
    });

    it("returns 429 when atomic quota check fails (TOCTOU race)", async () => {
      setupPremiumMock();
      vi.mocked(storage.getDailyRecipeGenerationCount).mockResolvedValue(0);
      vi.mocked(storage.logRecipeGenerationWithLimitCheck).mockResolvedValue(
        false,
      );

      const sessionId = "recipe-race-session";
      cookingSessionStore._internals.store.set(sessionId, {
        id: sessionId,
        userId: "1",
        ingredients: [{ ...mockIngredient }],
        photos: [],
        createdAt: Date.now(),
      });

      vi.mocked(storage.getUserProfile).mockResolvedValue(undefined);
      vi.mocked(generateRecipeContent).mockResolvedValue({
        title: "Grilled Chicken",
        description: "Simple grilled chicken breast",
        difficulty: "Easy",
        timeEstimate: "20 minutes",
        ingredients: [{ name: "chicken breast", quantity: "2", unit: "" }],
        instructions: ["Season and grill"],
        dietTags: [],
      } satisfies RecipeContent);

      const res = await request(app)
        .post(`/api/cooking/sessions/${sessionId}/recipe`)
        .set("Authorization", "Bearer token");

      expect(generateRecipeContent).toHaveBeenCalledOnce();
      expect(res.status).toBe(429);
    });

    it("returns 500 when recipe generation fails", async () => {
      setupPremiumMock();

      const sessionId = "recipe-error-session";
      cookingSessionStore._internals.store.set(sessionId, {
        id: sessionId,
        userId: "1",
        ingredients: [{ ...mockIngredient }],
        photos: [],
        createdAt: Date.now(),
      });

      vi.mocked(storage.getUserProfile).mockResolvedValue(undefined);
      vi.mocked(generateRecipeContent).mockRejectedValue(new Error("AI error"));

      const res = await request(app)
        .post(`/api/cooking/sessions/${sessionId}/recipe`)
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(500);
    });
  });

  describe("POST /api/cooking/sessions/:id/substitutions", () => {
    it("returns substitution suggestions for session ingredients", async () => {
      const sessionId = "sub-session";
      cookingSessionStore._internals.store.set(sessionId, {
        id: sessionId,
        userId: "1",
        ingredients: [{ ...mockIngredient }],
        photos: [],
        createdAt: Date.now(),
      });

      vi.mocked(storage.getUserProfile).mockResolvedValue(undefined);
      vi.mocked(getSubstitutions).mockResolvedValue({
        suggestions: [
          {
            originalIngredientId: "ing-1",
            substitute: "tofu",
            reason: "Plant-based alternative",
            ratio: "1:1",
            macroDelta: { calories: -50, protein: -10, carbs: 2, fat: -3 },
            confidence: 0.8,
          },
        ],
        dietaryProfileSummary: "No dietary restrictions",
      } satisfies SubstitutionResult);

      const res = await request(app)
        .post(`/api/cooking/sessions/${sessionId}/substitutions`)
        .set("Authorization", "Bearer token")
        .send({});

      expect(res.status).toBe(200);
      expect(res.body.suggestions).toHaveLength(1);
      expect(res.body.suggestions[0].substitute).toBe("tofu");
    });

    it("returns 400 when session has no ingredients", async () => {
      const sessionId = "sub-empty-session";
      cookingSessionStore._internals.store.set(sessionId, {
        id: sessionId,
        userId: "1",
        ingredients: [],
        photos: [],
        createdAt: Date.now(),
      });

      const res = await request(app)
        .post(`/api/cooking/sessions/${sessionId}/substitutions`)
        .set("Authorization", "Bearer token")
        .send({});

      expect(res.status).toBe(400);
    });

    it("returns 400 when specified ingredientIds match no ingredients", async () => {
      const sessionId = "sub-nomatch-session";
      cookingSessionStore._internals.store.set(sessionId, {
        id: sessionId,
        userId: "1",
        ingredients: [{ ...mockIngredient }],
        photos: [],
        createdAt: Date.now(),
      });

      const res = await request(app)
        .post(`/api/cooking/sessions/${sessionId}/substitutions`)
        .set("Authorization", "Bearer token")
        .send({
          ingredientIds: ["550e8400-e29b-41d4-a716-446655440000"],
        });

      expect(res.status).toBe(400);
    });

    it("returns 404 for non-existent session", async () => {
      const res = await request(app)
        .post("/api/cooking/sessions/nonexistent/substitutions")
        .set("Authorization", "Bearer token")
        .send({});

      expect(res.status).toBe(404);
    });

    it("returns 500 when substitution service fails", async () => {
      const sessionId = "sub-error-session";
      cookingSessionStore._internals.store.set(sessionId, {
        id: sessionId,
        userId: "1",
        ingredients: [{ ...mockIngredient }],
        photos: [],
        createdAt: Date.now(),
      });

      vi.mocked(storage.getUserProfile).mockResolvedValue(undefined);
      vi.mocked(getSubstitutions).mockRejectedValue(new Error("AI error"));

      const res = await request(app)
        .post(`/api/cooking/sessions/${sessionId}/substitutions`)
        .set("Authorization", "Bearer token")
        .send({});

      expect(res.status).toBe(500);
    });
  });

  describe("POST /api/cooking/sessions — sourceCommunityRecipeId", () => {
    beforeEach(() => {
      vi.mocked(storage.getSubscriptionStatus).mockResolvedValue({
        tier: "premium" as const,
        expiresAt: null,
      });
      vi.mocked(storage.getEffectiveTierForUser).mockResolvedValue("premium");
    });

    it("stores sourceCommunityRecipeId on the session when provided", async () => {
      const res = await request(app)
        .post("/api/cooking/sessions")
        .set("Authorization", "Bearer token")
        .send({ sourceCommunityRecipeId: 42 });

      expect(res.status).toBe(201);

      const sessionId = res.body.id;
      const session = cookingSessionStore.get(sessionId);
      expect(session?.sourceCommunityRecipeId).toBe(42);
    });

    it("creates session successfully with no body (backwards compatible)", async () => {
      const res = await request(app)
        .post("/api/cooking/sessions")
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(201);
      const sessionId = res.body.id;
      const session = cookingSessionStore.get(sessionId);
      expect(session?.sourceCommunityRecipeId).toBeUndefined();
    });
  });

  describe("POST /api/cooking/sessions/:id/log — popularity", () => {
    it("increments recipe popularity when sourceCommunityRecipeId is set", async () => {
      const result = cookingSessionStore.createIfAllowed({
        id: "",
        userId: "1",
        ingredients: [mockIngredient],
        photos: [],
        createdAt: Date.now(),
        sourceCommunityRecipeId: 55,
      });
      expect(result.ok).toBe(true);
      if (!result.ok) return;

      vi.mocked(storage.createScannedItemWithLog).mockResolvedValue(
        createMockScannedItem(),
      );

      await request(app)
        .post(`/api/cooking/sessions/${result.id}/log`)
        .set("Authorization", "Bearer token")
        .send({ mealType: "dinner", confirmMissedLookups: true });

      expect(vi.mocked(storage.incrementRecipePopularity)).toHaveBeenCalledWith(
        55,
        "cookSession",
        "1",
      );
    });

    it("does not increment popularity when no source recipe", async () => {
      const result = cookingSessionStore.createIfAllowed({
        id: "",
        userId: "1",
        ingredients: [mockIngredient],
        photos: [],
        createdAt: Date.now(),
      });
      expect(result.ok).toBe(true);
      if (!result.ok) return;

      vi.mocked(storage.createScannedItemWithLog).mockResolvedValue(
        createMockScannedItem(),
      );

      await request(app)
        .post(`/api/cooking/sessions/${result.id}/log`)
        .set("Authorization", "Bearer token")
        .send({ mealType: "dinner", confirmMissedLookups: true });

      expect(
        vi.mocked(storage.incrementRecipePopularity),
      ).not.toHaveBeenCalled();
    });
  });

  describe("Session internals", () => {
    it("clearCookSession removes session and decrements user count", () => {
      const sessionId = "clear-test";
      const userId = "user-123";
      cookingSessionStore._internals.store.set(sessionId, {
        id: sessionId,
        userId,
        ingredients: [],
        photos: [],
        createdAt: Date.now(),
      });
      cookingSessionStore._internals.userCount.set(userId, 2);

      cookingSessionStore.clear(sessionId);

      expect(cookingSessionStore._internals.store.has(sessionId)).toBe(false);
      expect(cookingSessionStore._internals.userCount.get(userId)).toBe(1);
    });

    it("clearCookSession removes user count entry when it reaches 0", () => {
      const sessionId = "clear-last";
      const userId = "user-456";
      cookingSessionStore._internals.store.set(sessionId, {
        id: sessionId,
        userId,
        ingredients: [],
        photos: [],
        createdAt: Date.now(),
      });
      cookingSessionStore._internals.userCount.set(userId, 1);

      cookingSessionStore.clear(sessionId);

      expect(cookingSessionStore._internals.userCount.has(userId)).toBe(false);
    });

    it("clearCookSession clears associated timeout", () => {
      const sessionId = "clear-timeout";
      const userId = "user-789";
      cookingSessionStore._internals.store.set(sessionId, {
        id: sessionId,
        userId,
        ingredients: [],
        photos: [],
        createdAt: Date.now(),
      });
      cookingSessionStore._internals.userCount.set(userId, 1);

      // Set up a timeout
      cookingSessionStore.resetTimeout(sessionId);
      expect(cookingSessionStore._internals.timeouts.has(sessionId)).toBe(true);

      cookingSessionStore.clear(sessionId);

      expect(cookingSessionStore._internals.timeouts.has(sessionId)).toBe(
        false,
      );
    });

    it("clearCookSession handles non-existent session gracefully", () => {
      expect(() => {
        cookingSessionStore.clear("nonexistent");
      }).not.toThrow();
    });
  });
});
