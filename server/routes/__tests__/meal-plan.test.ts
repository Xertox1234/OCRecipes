import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { AI_DAILY_CAPS } from "@shared/types/premium";
import { generateRecipeImage } from "../../services/recipe-generation";
import express from "express";
import request from "supertest";

import { storage } from "../../storage";
import { register } from "../meal-plan";
import { autoGenerateRecipeImage } from "../../services/recipe-auto-image";
import { dishImageKey } from "../../lib/dish-image-key";
import {
  createMockCommunityRecipe,
  createMockMealPlanRecipe,
  createMockMealPlanItem,
  createMockScannedItem,
  createMockDailyLog,
} from "../../__tests__/factories";

import {
  buildPantryMealPlanForUser,
  EmptyPantryError,
  type GeneratedMealPlan,
} from "../../services/pantry-meal-plan";
import { fullRecipeSchema } from "@shared/schemas/full-recipe";
import { expectResponseToMatch } from "../../../test/utils/expect-response-schema";

vi.mock("../../storage", () => ({
  storage: {
    claimDailyAiCall: vi.fn(),
    getSubscriptionStatus: vi.fn(),
    getEffectiveTierForUser: vi.fn(),
    getUserMealPlanRecipes: vi.fn(),
    getMealPlanRecipeWithIngredients: vi.fn(),
    getMealPlanRecipe: vi.fn(),
    createMealPlanRecipe: vi.fn(),
    updateMealPlanRecipe: vi.fn(),
    deleteMealPlanRecipe: vi.fn(),
    getMealPlanItems: vi.fn(),
    addMealPlanItem: vi.fn(),
    getScannedItem: vi.fn(),
    removeMealPlanItem: vi.fn(),
    getConfirmedMealPlanItemIds: vi.fn(),
    createMealPlanConfirmLog: vi.fn(),
    deleteMealPlanConfirmLog: vi.fn(),
    getPantryItems: vi.fn(),
    getUserProfile: vi.fn(),
    getUser: vi.fn(),
    reorderMealPlanItems: vi.fn(),
    updateMealPlanItemAudience: vi.fn(),
    changeMealPlanItemSource: vi.fn(),
    moveMealPlanItem: vi.fn(),
    getFamilyProfile: vi.fn(),
    countFamilyProfiles: vi.fn(),
    createMealPlanFromSuggestions: vi.fn(),
    getDishImageUrl: vi.fn(),
    recordDishImage: vi.fn(),
    getVisibleCommunityRecipesByIds: vi.fn(),
    incrementRecipePopularity: vi.fn().mockResolvedValue(undefined),
  },
}));

vi.mock("../../services/meal-type-inference", () => ({
  inferMealTypes: vi.fn().mockReturnValue(["lunch"]),
}));

vi.mock("../../middleware/auth");

vi.mock("express-rate-limit");

vi.mock("../../lib/error-reporter", () => ({ reportError: vi.fn() }));

vi.mock("../../services/pantry-meal-plan", async () => {
  const actual = await vi.importActual<
    typeof import("../../services/pantry-meal-plan")
  >("../../services/pantry-meal-plan");
  return {
    buildPantryMealPlanForUser: vi.fn(),
    EmptyPantryError: actual.EmptyPantryError,
  };
});

// POST /api/meal-plan/recipes fires `generateRecipeImage` as a fire-and-forget
// background promise whenever the created recipe has no imageUrl (the factory
// default). Without this mock the *real* service runs after the test finishes —
// it pulls in lib/openai + lib/runware, may make network calls, and resolves
// onto the microtask queue, polluting the shared `storage.updateMealPlanRecipe`
// mock for whatever route test runs next in the same Vitest worker. That is the
// source of the non-deterministic cross-file flakiness.
vi.mock("../../services/recipe-generation", () => ({
  generateRecipeImage: vi.fn().mockResolvedValue(null),
}));

// A spy over the real background step, so the shared-picture tests can read
// what the route hands it while every other test keeps the real behaviour.
vi.mock("../../services/recipe-auto-image", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../../services/recipe-auto-image")>();
  return {
    ...actual,
    autoGenerateRecipeImage: vi.fn(actual.autoGenerateRecipeImage),
  };
});

// The generate-from-pantry AI gate, pinned so the result does not depend on
// whether the machine running the tests has an AI route configured (CI has none).
vi.mock("../../lib/openai", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../lib/openai")>()),
  isAiConfigured: true,
}));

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

/** Premium tier plus the user's own family-planning switch. */
function mockFamily({ premium = true, switchOn = true } = {}) {
  vi.mocked(storage.getEffectiveTierForUser).mockResolvedValue(
    premium ? "premium" : "free",
  );
  vi.mocked(storage.getUserProfile).mockResolvedValue({
    familyPlanningEnabled: switchOn,
  } as Awaited<ReturnType<typeof storage.getUserProfile>>);
  vi.mocked(storage.countFamilyProfiles).mockResolvedValue(0);
}

const mockRecipe = createMockMealPlanRecipe({
  title: "Chicken Salad",
  sourceType: "user_created",
});

describe("Meal Plan Routes", () => {
  let app: express.Express;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(storage.claimDailyAiCall).mockResolvedValue(true);
    vi.mocked(storage.getEffectiveTierForUser).mockResolvedValue("free");
    app = createApp();
  });

  describe("GET /api/meal-plan/recipes", () => {
    it("returns user recipes", async () => {
      vi.mocked(storage.getUserMealPlanRecipes).mockResolvedValue({
        items: [mockRecipe],
        total: 1,
      });

      const res = await request(app)
        .get("/api/meal-plan/recipes")
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(200);
      expect(res.body.items).toHaveLength(1);
    });
  });

  describe("GET /api/meal-plan/recipes?q= (title search)", () => {
    beforeEach(() => {
      vi.mocked(storage.getUserMealPlanRecipes).mockResolvedValue({
        items: [mockRecipe],
        total: 1,
      });
    });

    it("passes the trimmed search word to storage with the caller's id", async () => {
      const res = await request(app)
        .get("/api/meal-plan/recipes?q=%20salad%20")
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(200);
      expect(storage.getUserMealPlanRecipes).toHaveBeenCalledWith(
        "1",
        undefined,
        undefined,
        "salad",
      );
    });

    it("returns the filtered set's items and total (a match past the newest 50)", async () => {
      vi.mocked(storage.getUserMealPlanRecipes).mockResolvedValue({
        items: [mockRecipe],
        total: 1,
      });

      const res = await request(app)
        .get("/api/meal-plan/recipes?q=chicken")
        .set("Authorization", "Bearer token");

      expect(res.body).toEqual(
        expect.objectContaining({ total: 1, items: expect.any(Array) }),
      );
      expect(res.body.items).toHaveLength(1);
    });

    it("returns an empty list when nothing matches", async () => {
      vi.mocked(storage.getUserMealPlanRecipes).mockResolvedValue({
        items: [],
        total: 0,
      });

      const res = await request(app)
        .get("/api/meal-plan/recipes?q=zzz")
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ items: [], total: 0 });
    });

    it("hands LIKE wildcards to storage untouched (storage escapes them)", async () => {
      await request(app)
        .get("/api/meal-plan/recipes?q=100%25_")
        .set("Authorization", "Bearer token");

      expect(storage.getUserMealPlanRecipes).toHaveBeenCalledWith(
        "1",
        undefined,
        undefined,
        "100%_",
      );
    });

    it("treats an empty or blank q like no q", async () => {
      await request(app)
        .get("/api/meal-plan/recipes?q=%20%20")
        .set("Authorization", "Bearer token");

      expect(storage.getUserMealPlanRecipes).toHaveBeenCalledWith(
        "1",
        undefined,
        undefined,
        undefined,
      );
    });

    it("rejects a q longer than 100 characters", async () => {
      const res = await request(app)
        .get(`/api/meal-plan/recipes?q=${"a".repeat(101)}`)
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(400);
      expect(storage.getUserMealPlanRecipes).not.toHaveBeenCalled();
    });

    it("rejects a repeated q", async () => {
      const res = await request(app)
        .get("/api/meal-plan/recipes?q=a&q=b")
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(400);
    });
  });

  describe("GET /api/meal-plan/recipes/:id", () => {
    it("returns recipe with ingredients", async () => {
      vi.mocked(storage.getMealPlanRecipeWithIngredients).mockResolvedValue({
        ...mockRecipe,
        ingredients: [],
      });

      const res = await request(app)
        .get("/api/meal-plan/recipes/1")
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(200);
      expect(res.body.title).toBe("Chicken Salad");
      expectResponseToMatch(res.body, fullRecipeSchema);
    });

    it("returns 404 for other user's recipe", async () => {
      // Storage now enforces userId — returns undefined when recipe not owned
      vi.mocked(storage.getMealPlanRecipeWithIngredients).mockResolvedValue(
        undefined,
      );

      const res = await request(app)
        .get("/api/meal-plan/recipes/1")
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(404);
    });

    it("returns 400 for invalid ID", async () => {
      const res = await request(app)
        .get("/api/meal-plan/recipes/abc")
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(400);
    });
  });

  // Privacy audit M1: a saved recipe photo may only be ours (R2 or our disk
  // path), so the phone never loads a recipe photo from another host.
  describe("recipe photo URL (privacy audit M1)", () => {
    const R2 = "https://cdn.ocrecipes.test";
    let savedBase: string | undefined;
    beforeEach(() => {
      savedBase = process.env.R2_PUBLIC_BASE_URL;
      process.env.R2_PUBLIC_BASE_URL = R2;
      vi.mocked(storage.createMealPlanRecipe).mockResolvedValue(mockRecipe);
      vi.mocked(storage.updateMealPlanRecipe).mockResolvedValue(mockRecipe);
    });
    afterEach(() => {
      if (savedBase === undefined) delete process.env.R2_PUBLIC_BASE_URL;
      else process.env.R2_PUBLIC_BASE_URL = savedBase;
    });

    it("stores no photo for a URL on another host", async () => {
      await request(app)
        .post("/api/meal-plan/recipes")
        .set("Authorization", "Bearer token")
        .send({
          title: "Soup",
          ingredients: [{ name: "Leek", quantity: "1", unit: null }],
          imageUrl: "https://tracker.example/p.jpg",
        });

      expect(vi.mocked(storage.createMealPlanRecipe).mock.calls[0][0]).toEqual(
        expect.objectContaining({ imageUrl: null }),
      );
    });

    it("keeps a photo on our storage", async () => {
      const ours = `${R2}/recipe-images/recipe-1.jpg`;
      await request(app)
        .post("/api/meal-plan/recipes")
        .set("Authorization", "Bearer token")
        .send({
          title: "Soup",
          ingredients: [{ name: "Leek", quantity: "1", unit: null }],
          imageUrl: ours,
        });

      expect(vi.mocked(storage.createMealPlanRecipe).mock.calls[0][0]).toEqual(
        expect.objectContaining({ imageUrl: ours }),
      );
    });

    it("drops another host's photo on update too", async () => {
      await request(app)
        .put("/api/meal-plan/recipes/1")
        .set("Authorization", "Bearer token")
        .send({ imageUrl: "https://tracker.example/p.jpg" });

      expect(vi.mocked(storage.updateMealPlanRecipe).mock.calls[0][2]).toEqual({
        imageUrl: null,
      });
    });
  });

  describe("POST /api/meal-plan/recipes", () => {
    // Security audit 2026-11-12, L8.
    it.each([
      ["a step past the length cap", { instructions: ["x".repeat(2001)] }],
      [
        "more ingredients than a recipe holds",
        {
          ingredients: Array.from({ length: 201 }, () => ({ name: "Salt" })),
        },
      ],
    ])("returns 400 for %s, and saves nothing", async (_label, override) => {
      const res = await request(app)
        .post("/api/meal-plan/recipes")
        .set("Authorization", "Bearer token")
        .send({ title: "Chicken Salad", ...override });

      expect(res.status).toBe(400);
      expect(storage.createMealPlanRecipe).not.toHaveBeenCalled();
    });

    // An id past the Postgres integer range threw in the popularity
    // increment after the save.
    it("returns 400 for a sourceCommunityRecipeId past the Postgres integer range, and saves nothing", async () => {
      vi.mocked(storage.createMealPlanRecipe).mockResolvedValue(mockRecipe);

      const res = await request(app)
        .post("/api/meal-plan/recipes")
        .set("Authorization", "Bearer token")
        .send({
          title: "Chicken Salad",
          ingredients: [{ name: "Chicken", quantity: "200", unit: "g" }],
          sourceCommunityRecipeId: 2147483648,
        });

      expect(res.status).toBe(400);
      expect(storage.createMealPlanRecipe).not.toHaveBeenCalled();
    });

    it("generates an auto-image for a premium user only until the daily cap is claimed", async () => {
      mockPremium();
      let used = 0;
      vi.mocked(storage.claimDailyAiCall).mockImplementation(
        async () => ++used <= 2,
      );
      vi.mocked(storage.createMealPlanRecipe).mockResolvedValue(mockRecipe);

      for (let i = 0; i < 3; i++) {
        const res = await request(app)
          .post("/api/meal-plan/recipes")
          .set("Authorization", "Bearer token")
          .send({
            title: "Chicken Salad",
            ingredients: [{ name: "Chicken", quantity: "200", unit: "g" }],
          });
        // The save itself is never refused by the image cap.
        expect(res.status).toBe(201);
      }

      await vi.waitFor(() => {
        expect(storage.claimDailyAiCall).toHaveBeenCalledTimes(3);
      });
      expect(generateRecipeImage).toHaveBeenCalledTimes(2);
      expect(storage.claimDailyAiCall).toHaveBeenCalledWith(
        "1",
        "recipeAutoImage",
        AI_DAILY_CAPS.recipeAutoImage,
      );
    });

    it("makes no image call and claims nothing for a free user", async () => {
      vi.mocked(storage.createMealPlanRecipe).mockResolvedValue(mockRecipe);

      const res = await request(app)
        .post("/api/meal-plan/recipes")
        .set("Authorization", "Bearer token")
        .send({
          title: "Chicken Salad",
          ingredients: [{ name: "Chicken", quantity: "200", unit: "g" }],
        });
      expect(res.status).toBe(201);

      // Let the fire-and-forget body settle before asserting a non-event.
      await new Promise((resolve) => setTimeout(resolve, 25));
      expect(storage.claimDailyAiCall).not.toHaveBeenCalled();
      expect(generateRecipeImage).not.toHaveBeenCalled();
    });

    it("creates a recipe", async () => {
      vi.mocked(storage.createMealPlanRecipe).mockResolvedValue(mockRecipe);

      const res = await request(app)
        .post("/api/meal-plan/recipes")
        .set("Authorization", "Bearer token")
        .send({
          title: "Chicken Salad",
          ingredients: [{ name: "Chicken", quantity: "200", unit: "g" }],
        });

      expect(res.status).toBe(201);
    });

    it("creates a recipe with sourceType quick_entry", async () => {
      vi.mocked(storage.createMealPlanRecipe).mockResolvedValue(
        createMockMealPlanRecipe({
          title: "Chicken Salad",
          sourceType: "quick_entry",
        }),
      );

      const res = await request(app)
        .post("/api/meal-plan/recipes")
        .set("Authorization", "Bearer token")
        .send({
          title: "Chicken Stir Fry",
          sourceType: "quick_entry",
          caloriesPerServing: "350",
          ingredients: [{ name: "Chicken", quantity: "200", unit: "g" }],
        });

      expect(res.status).toBe(201);
      expect(vi.mocked(storage.createMealPlanRecipe)).toHaveBeenCalledWith(
        expect.objectContaining({ sourceType: "quick_entry" }),
        expect.any(Array),
      );
    });

    // The exact body SimpleEntrySheet sends: a dish name and the nutrition
    // estimate, with no ingredients and no instructions.
    it("creates a quick_entry recipe from a title and nutrition alone", async () => {
      vi.mocked(storage.createMealPlanRecipe).mockResolvedValue(
        createMockMealPlanRecipe({
          title: "Bacon and eggs",
          sourceType: "quick_entry",
        }),
      );

      const res = await request(app)
        .post("/api/meal-plan/recipes")
        .set("Authorization", "Bearer token")
        .send({
          title: "Bacon and eggs",
          sourceType: "quick_entry",
          caloriesPerServing: "420",
          proteinPerServing: "25",
          carbsPerServing: "2",
          fatPerServing: "34",
          servings: 1,
        });

      expect(res.status).toBe(201);
    });

    it("still rejects a title-only recipe that is not a quick entry", async () => {
      const res = await request(app)
        .post("/api/meal-plan/recipes")
        .set("Authorization", "Bearer token")
        .send({ title: "Bacon and eggs", caloriesPerServing: "420" });

      expect(res.status).toBe(400);
      expect(storage.createMealPlanRecipe).not.toHaveBeenCalled();
    });

    it("defaults sourceType to user_created when omitted", async () => {
      vi.mocked(storage.createMealPlanRecipe).mockResolvedValue(mockRecipe);

      await request(app)
        .post("/api/meal-plan/recipes")
        .set("Authorization", "Bearer token")
        .send({
          title: "Test Recipe",
          ingredients: [{ name: "Flour", quantity: "1", unit: "cup" }],
        });

      expect(vi.mocked(storage.createMealPlanRecipe)).toHaveBeenCalledWith(
        expect.objectContaining({ sourceType: "user_created" }),
        expect.any(Array),
      );
    });

    it("creates a recipe with sourceType ai_suggestion", async () => {
      vi.mocked(storage.createMealPlanRecipe).mockResolvedValue(
        createMockMealPlanRecipe({
          title: "Chicken Salad",
          sourceType: "ai_suggestion",
        }),
      );

      const res = await request(app)
        .post("/api/meal-plan/recipes")
        .set("Authorization", "Bearer token")
        .send({
          title: "AI Suggested Oatmeal",
          sourceType: "ai_suggestion",
          caloriesPerServing: "300",
          ingredients: [{ name: "Oats", quantity: "0.5", unit: "cup" }],
        });

      expect(res.status).toBe(201);
      expect(vi.mocked(storage.createMealPlanRecipe)).toHaveBeenCalledWith(
        expect.objectContaining({ sourceType: "ai_suggestion" }),
        expect.any(Array),
      );
    });

    it("returns 400 for invalid sourceType", async () => {
      const res = await request(app)
        .post("/api/meal-plan/recipes")
        .set("Authorization", "Bearer token")
        .send({ title: "Test", sourceType: "invalid" });

      expect(res.status).toBe(400);
    });

    it("returns 400 for missing title", async () => {
      const res = await request(app)
        .post("/api/meal-plan/recipes")
        .set("Authorization", "Bearer token")
        .send({});

      expect(res.status).toBe(400);
    });

    it("increments popularity when sourceCommunityRecipeId is provided", async () => {
      vi.mocked(storage.createMealPlanRecipe).mockResolvedValue(mockRecipe);

      await request(app)
        .post("/api/meal-plan/recipes")
        .set("Authorization", "Bearer token")
        .send({
          title: "Chicken Salad",
          sourceCommunityRecipeId: 99,
          ingredients: [{ name: "Chicken", quantity: "200", unit: "g" }],
        });

      expect(vi.mocked(storage.incrementRecipePopularity)).toHaveBeenCalledWith(
        99,
        "mealPlan",
        "1",
      );
    });

    it("does not increment popularity when sourceCommunityRecipeId is absent", async () => {
      vi.mocked(storage.createMealPlanRecipe).mockResolvedValue(mockRecipe);

      await request(app)
        .post("/api/meal-plan/recipes")
        .set("Authorization", "Bearer token")
        .send({
          title: "Chicken Salad",
          ingredients: [{ name: "Chicken", quantity: "200", unit: "g" }],
        });

      expect(
        vi.mocked(storage.incrementRecipePopularity),
      ).not.toHaveBeenCalled();
    });
  });

  describe("shared dish picture on POST /api/meal-plan/recipes", () => {
    const SHARED = "https://cdn.example.test/recipe-images/shared.jpg";
    const quickEntryBody = {
      title: "Bacon and Eggs",
      sourceType: "quick_entry",
      caloriesPerServing: "410",
    };

    it("creates a quick entry with the shared picture and makes no image call", async () => {
      vi.mocked(storage.getDishImageUrl).mockResolvedValue(SHARED);
      vi.mocked(storage.createMealPlanRecipe).mockResolvedValue(
        createMockMealPlanRecipe({
          title: "Bacon and Eggs",
          sourceType: "quick_entry",
          imageUrl: SHARED,
        }),
      );

      const res = await request(app)
        .post("/api/meal-plan/recipes")
        .set("Authorization", "Bearer token")
        .send(quickEntryBody);

      expect(res.status).toBe(201);
      expect(storage.getDishImageUrl).toHaveBeenCalledWith(
        dishImageKey("bacon and eggs"),
      );
      expect(storage.createMealPlanRecipe).toHaveBeenCalledWith(
        expect.objectContaining({ imageUrl: SHARED }),
        undefined,
      );
      expect(autoGenerateRecipeImage).not.toHaveBeenCalled();
    });

    it("hands the key to the image step when no shared picture exists", async () => {
      vi.mocked(storage.getDishImageUrl).mockResolvedValue(null);
      vi.mocked(storage.createMealPlanRecipe).mockResolvedValue(
        createMockMealPlanRecipe({
          title: "Bacon and Eggs",
          sourceType: "quick_entry",
        }),
      );

      const res = await request(app)
        .post("/api/meal-plan/recipes")
        .set("Authorization", "Bearer token")
        .send(quickEntryBody);

      expect(res.status).toBe(201);
      expect(autoGenerateRecipeImage).toHaveBeenCalledWith(
        expect.objectContaining({ title: "Bacon and Eggs" }),
        "1",
        dishImageKey("bacon and eggs"),
      );
    });

    it("leaves a user_created recipe out of sharing", async () => {
      vi.mocked(storage.createMealPlanRecipe).mockResolvedValue(mockRecipe);

      const res = await request(app)
        .post("/api/meal-plan/recipes")
        .set("Authorization", "Bearer token")
        .send({
          title: "Chicken Salad",
          instructions: ["Toss it all together"],
          ingredients: [{ name: "Chicken", quantity: "200", unit: "g" }],
        });

      expect(res.status).toBe(201);
      expect(storage.getDishImageUrl).not.toHaveBeenCalled();
      expect(autoGenerateRecipeImage).toHaveBeenCalledWith(
        expect.anything(),
        "1",
        null,
      );
    });

    it("never looks up or shares a quick entry that came with its own picture", async () => {
      // Only a photo on our own storage survives validation (audit M1).
      vi.stubEnv("R2_PUBLIC_BASE_URL", "https://cdn.example.test");
      const own = "https://cdn.example.test/recipe-images/own.jpg";
      vi.mocked(storage.createMealPlanRecipe).mockResolvedValue(
        createMockMealPlanRecipe({
          title: "Bacon and Eggs",
          sourceType: "quick_entry",
          imageUrl: own,
        }),
      );

      const res = await request(app)
        .post("/api/meal-plan/recipes")
        .set("Authorization", "Bearer token")
        .send({ ...quickEntryBody, imageUrl: own });
      vi.unstubAllEnvs();

      expect(res.status).toBe(201);
      expect(storage.createMealPlanRecipe).toHaveBeenCalledWith(
        expect.objectContaining({ imageUrl: own }),
        undefined,
      );
      expect(storage.getDishImageUrl).not.toHaveBeenCalled();
      expect(autoGenerateRecipeImage).not.toHaveBeenCalled();
    });
  });

  describe("PUT /api/meal-plan/recipes/:id", () => {
    it("updates a recipe", async () => {
      vi.mocked(storage.updateMealPlanRecipe).mockResolvedValue(
        createMockMealPlanRecipe({ title: "Updated" }),
      );

      const res = await request(app)
        .put("/api/meal-plan/recipes/1")
        .set("Authorization", "Bearer token")
        .send({ title: "Updated" });

      expect(res.status).toBe(200);
    });

    // zod 4 applies a field's .default() even inside .partial(), so a
    // title-only edit silently reset sourceType to "user_created".
    it("passes only the sent fields to storage (no defaulted sourceType)", async () => {
      vi.mocked(storage.updateMealPlanRecipe).mockResolvedValue(
        createMockMealPlanRecipe({ title: "Updated" }),
      );

      const res = await request(app)
        .put("/api/meal-plan/recipes/1")
        .set("Authorization", "Bearer token")
        .send({ title: "Updated" });

      expect(res.status).toBe(200);
      expect(vi.mocked(storage.updateMealPlanRecipe).mock.calls[0][2]).toEqual({
        title: "Updated",
      });
    });

    it("returns 404 for not found", async () => {
      vi.mocked(storage.updateMealPlanRecipe).mockResolvedValue(undefined);

      const res = await request(app)
        .put("/api/meal-plan/recipes/999")
        .set("Authorization", "Bearer token")
        .send({ title: "Updated" });

      expect(res.status).toBe(404);
    });
  });

  describe("DELETE /api/meal-plan/recipes/:id", () => {
    it("deletes a recipe", async () => {
      vi.mocked(storage.deleteMealPlanRecipe).mockResolvedValue(true);

      const res = await request(app)
        .delete("/api/meal-plan/recipes/1")
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(204);
    });

    it("returns 404 when not found", async () => {
      vi.mocked(storage.deleteMealPlanRecipe).mockResolvedValue(false);

      const res = await request(app)
        .delete("/api/meal-plan/recipes/999")
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(404);
    });
  });

  describe("GET /api/meal-plan", () => {
    it("returns meal plan items for date range", async () => {
      vi.mocked(storage.getMealPlanItems).mockResolvedValue([]);

      const res = await request(app)
        .get("/api/meal-plan?start=2025-01-01&end=2025-01-07")
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(200);
    });

    it.each([
      ["active", { premium: true, switchOn: true }, true],
      ["switch off", { premium: true, switchOn: false }, false],
      ["free", { premium: false, switchOn: true }, false],
    ])("passes includeProfileMeals for %s", async (_n, opts, expected) => {
      mockFamily(opts);
      vi.mocked(storage.getMealPlanItems).mockResolvedValue([]);
      await request(app)
        .get("/api/meal-plan?start=2025-01-01&end=2025-01-07")
        .set("Authorization", "Bearer token");
      expect(storage.getMealPlanItems).toHaveBeenCalledWith(
        expect.any(String),
        "2025-01-01",
        "2025-01-07",
        { includeProfileMeals: expected },
      );
    });

    it("returns 400 for missing dates", async () => {
      const res = await request(app)
        .get("/api/meal-plan")
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(400);
    });

    it("returns 400 when start after end", async () => {
      const res = await request(app)
        .get("/api/meal-plan?start=2025-01-10&end=2025-01-01")
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(400);
    });

    it("returns 400 for range exceeding 90 days", async () => {
      const res = await request(app)
        .get("/api/meal-plan?start=2025-01-01&end=2025-12-31")
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(400);
    });
  });

  describe("POST /api/meal-plan/items", () => {
    it("adds recipe to meal plan", async () => {
      vi.mocked(storage.getMealPlanRecipe).mockResolvedValue(mockRecipe);
      vi.mocked(storage.addMealPlanItem).mockResolvedValue(
        createMockMealPlanItem({
          mealType: "dinner",
          plannedDate: "2025-01-01",
        }),
      );

      const res = await request(app)
        .post("/api/meal-plan/items")
        .set("Authorization", "Bearer token")
        .send({
          recipeId: 1,
          plannedDate: "2025-01-01",
          mealType: "dinner",
        });

      expect(res.status).toBe(201);
    });

    it("returns 400 without recipeId or scannedItemId", async () => {
      const res = await request(app)
        .post("/api/meal-plan/items")
        .set("Authorization", "Bearer token")
        .send({
          plannedDate: "2025-01-01",
          mealType: "dinner",
        });

      expect(res.status).toBe(400);
    });

    // An id past the Postgres integer range threw in the query (500).
    it.each([
      ["recipeId", { recipeId: 2147483648 }],
      ["scannedItemId", { scannedItemId: 2147483648 }],
      [
        "familyProfileId",
        { recipeId: 1, audience: "profile", familyProfileId: 2147483648 },
      ],
    ])(
      "returns 400 for a %s past the Postgres integer range",
      async (_label, ids) => {
        vi.mocked(storage.getMealPlanRecipe).mockResolvedValue(mockRecipe);
        const res = await request(app)
          .post("/api/meal-plan/items")
          .set("Authorization", "Bearer token")
          .send({ plannedDate: "2025-01-01", mealType: "dinner", ...ids });

        expect(res.status).toBe(400);
        expect(storage.addMealPlanItem).not.toHaveBeenCalled();
      },
    );

    it("returns 400 with both recipeId and scannedItemId", async () => {
      const res = await request(app)
        .post("/api/meal-plan/items")
        .set("Authorization", "Bearer token")
        .send({
          recipeId: 1,
          scannedItemId: 1,
          plannedDate: "2025-01-01",
          mealType: "dinner",
        });

      expect(res.status).toBe(400);
      // Guard must short-circuit before any storage ownership lookup
      expect(vi.mocked(storage.getMealPlanRecipe)).not.toHaveBeenCalled();
      expect(vi.mocked(storage.getScannedItem)).not.toHaveBeenCalled();
      expect(vi.mocked(storage.addMealPlanItem)).not.toHaveBeenCalled();
    });

    it("returns 404 for recipe not owned by user", async () => {
      // Storage now enforces userId — returns undefined when recipe not owned
      vi.mocked(storage.getMealPlanRecipe).mockResolvedValue(undefined);

      const res = await request(app)
        .post("/api/meal-plan/items")
        .set("Authorization", "Bearer token")
        .send({
          recipeId: 1,
          plannedDate: "2025-01-01",
          mealType: "dinner",
        });

      expect(res.status).toBe(404);
    });

    describe("audience", () => {
      const base = {
        recipeId: 1,
        plannedDate: "2025-01-01",
        mealType: "dinner",
      };
      beforeEach(() => {
        vi.mocked(storage.getMealPlanRecipe).mockResolvedValue(mockRecipe);
        vi.mocked(storage.addMealPlanItem).mockResolvedValue(
          createMockMealPlanItem(),
        );
      });
      const post = (body: object) =>
        request(app)
          .post("/api/meal-plan/items")
          .set("Authorization", "Bearer token")
          .send(body);

      it("defaults to self without any family lookup", async () => {
        const res = await post(base);
        expect(res.status).toBe(201);
        expect(storage.addMealPlanItem).toHaveBeenCalledWith(
          expect.objectContaining({ audience: "self", familyProfileId: null }),
        );
        expect(storage.getUserProfile).not.toHaveBeenCalled();
        expect(storage.getFamilyProfile).not.toHaveBeenCalled();
      });

      it("accepts shared when family planning is active", async () => {
        mockFamily();
        const res = await post({ ...base, audience: "shared" });
        expect(res.status).toBe(201);
        expect(storage.addMealPlanItem).toHaveBeenCalledWith(
          expect.objectContaining({ audience: "shared" }),
        );
      });

      it("403 PREMIUM_REQUIRED for shared on a free plan", async () => {
        mockFamily({ premium: false });
        const res = await post({ ...base, audience: "shared" });
        expect(res.status).toBe(403);
        expect(res.body.code).toBe("PREMIUM_REQUIRED");
        expect(storage.addMealPlanItem).not.toHaveBeenCalled();
      });

      it("409 FAMILY_PLANNING_OFF when only the switch is off", async () => {
        mockFamily({ switchOn: false });
        const res = await post({ ...base, audience: "shared" });
        expect(res.status).toBe(409);
        expect(res.body.code).toBe("FAMILY_PLANNING_OFF");
        expect(storage.addMealPlanItem).not.toHaveBeenCalled();
      });

      it("404 when the profile is not the user's", async () => {
        mockFamily();
        vi.mocked(storage.getFamilyProfile).mockResolvedValue(undefined);
        const res = await post({
          ...base,
          audience: "profile",
          familyProfileId: 7,
        });
        expect(res.status).toBe(404);
        expect(storage.getFamilyProfile).toHaveBeenCalledWith(
          7,
          expect.any(String),
        );
        expect(storage.addMealPlanItem).not.toHaveBeenCalled();
      });

      it("stores a profile meal for an owned profile", async () => {
        mockFamily();
        vi.mocked(storage.getFamilyProfile).mockResolvedValue({
          id: 7,
        } as Awaited<ReturnType<typeof storage.getFamilyProfile>>);
        const res = await post({
          ...base,
          audience: "profile",
          familyProfileId: 7,
        });
        expect(res.status).toBe(201);
        expect(storage.addMealPlanItem).toHaveBeenCalledWith(
          expect.objectContaining({ audience: "profile", familyProfileId: 7 }),
        );
      });

      it.each([
        ["profile without an id", { audience: "profile" }],
        ["shared with an id", { audience: "shared", familyProfileId: 7 }],
        ["self with an id", { audience: "self", familyProfileId: 7 }],
      ])("400 for %s", async (_n, extra) => {
        mockFamily();
        const res = await post({ ...base, ...extra });
        expect(res.status).toBe(400);
        expect(storage.addMealPlanItem).not.toHaveBeenCalled();
      });

      it("carries the audience through the inline-recipe path", async () => {
        mockFamily();
        vi.mocked(storage.createMealPlanFromSuggestions).mockResolvedValue([
          { recipeId: 5, mealPlanItemId: 6 },
        ]);
        const res = await post({
          recipe: {
            title: "Overnight oats",
            instructions: ["Soak the oats overnight"],
            ingredients: [{ name: "oats", quantity: "1", unit: "cup" }],
          },
          plannedDate: "2025-01-01",
          mealType: "dinner",
          audience: "shared",
        });
        expect(res.status).toBe(201);
        expect(storage.createMealPlanFromSuggestions).toHaveBeenCalledWith([
          expect.objectContaining({
            planItem: expect.objectContaining({
              audience: "shared",
              familyProfileId: null,
            }),
          }),
        ]);
      });
    });

    describe("community recipe (copied and planned)", () => {
      const body = {
        communityRecipeId: 44,
        plannedDate: "2025-01-01",
        mealType: "dinner",
      };
      const post = (over: object = {}) =>
        request(app)
          .post("/api/meal-plan/items")
          .set("Authorization", "Bearer token")
          .send({ ...body, ...over });

      it("copies the recipe into the caller's own and plans it in one storage call", async () => {
        vi.mocked(storage.getVisibleCommunityRecipesByIds).mockResolvedValue([
          createMockCommunityRecipe({
            id: 44,
            authorId: "someone-else",
            title: "Lentil stew",
            caloriesPerServing: "410",
            ingredients: [{ name: "lentils", quantity: "", unit: "cup" }],
          }),
        ]);
        vi.mocked(storage.createMealPlanFromSuggestions).mockResolvedValue([
          { recipeId: 31, mealPlanItemId: 7 },
        ]);

        const res = await post({ servings: "3", userId: "attacker" });

        expect(res.status).toBe(201);
        expect(res.body).toEqual({
          id: 7,
          recipeId: 31,
          plannedDate: "2025-01-01",
          mealType: "dinner",
        });
        expect(storage.getVisibleCommunityRecipesByIds).toHaveBeenCalledWith(
          [44],
          "1",
        );
        expect(storage.createMealPlanFromSuggestions).toHaveBeenCalledWith([
          {
            recipe: expect.objectContaining({
              userId: "1",
              title: "Lentil stew",
              caloriesPerServing: "410",
              mealTypes: ["dinner"],
              sourceType: "community_copy",
            }),
            ingredients: [
              expect.objectContaining({
                name: "lentils",
                quantity: null,
                unit: "cup",
                displayOrder: 0,
              }),
            ],
            planItem: {
              userId: "1",
              plannedDate: "2025-01-01",
              mealType: "dinner",
              servings: "3",
              audience: "self",
              familyProfileId: null,
            },
          },
        ]);
        expect(storage.incrementRecipePopularity).toHaveBeenCalledWith(
          44,
          "mealPlan",
          "1",
        );
        expect(autoGenerateRecipeImage).not.toHaveBeenCalled();
      });

      it("404 for a recipe the caller can't see, and saves nothing", async () => {
        vi.mocked(storage.getVisibleCommunityRecipesByIds).mockResolvedValue(
          [],
        );
        const res = await post();
        expect(res.status).toBe(404);
        expect(storage.createMealPlanFromSuggestions).not.toHaveBeenCalled();
        expect(storage.addMealPlanItem).not.toHaveBeenCalled();
      });

      it.each([
        ["another source", { recipeId: 1 }],
        [
          "an id past the Postgres integer range",
          { communityRecipeId: 2 ** 31 },
        ],
      ])("400 with %s", async (_, over) => {
        const res = await post(over);
        expect(res.status).toBe(400);
        expect(storage.getVisibleCommunityRecipesByIds).not.toHaveBeenCalled();
      });

      it("saves one copy when a double tap sends two overlapping requests, and lets a different meal through", async () => {
        vi.mocked(storage.getVisibleCommunityRecipesByIds).mockResolvedValue([
          createMockCommunityRecipe({ id: 44 }),
        ]);
        vi.mocked(storage.createMealPlanFromSuggestions).mockResolvedValue([
          { recipeId: 32, mealPlanItemId: 8 },
        ]);
        const pending: (() => void)[] = [];
        vi.mocked(storage.createMealPlanFromSuggestions).mockImplementationOnce(
          () =>
            new Promise((resolve) => {
              pending.push(() =>
                resolve([{ recipeId: 31, mealPlanItemId: 7 }]),
              );
            }),
        );

        const first = post().then((r) => r);
        await vi.waitFor(() => expect(pending).toHaveLength(1));
        const second = await post();
        const lunch = await post({ mealType: "lunch" });
        pending.splice(0).forEach((go) => go());

        expect(second.status).toBe(409);
        expect(second.body.code).toBe("REQUEST_IN_FLIGHT");
        expect(lunch.status).toBe(201);
        expect((await first).status).toBe(201);
        expect(storage.createMealPlanFromSuggestions).toHaveBeenCalledTimes(2);
      });

      it("checks who the meal is for before copying", async () => {
        mockFamily({ premium: false });
        const res = await post({ audience: "shared" });
        expect(res.status).toBe(403);
        expect(storage.createMealPlanFromSuggestions).not.toHaveBeenCalled();
      });
    });

    describe("inline recipe (atomic create + plan)", () => {
      const inlineBody = {
        recipe: {
          title: "Overnight oats",
          instructions: ["Soak the oats overnight"],
          sourceType: "ai_suggestion",
          ingredients: [{ name: "oats", quantity: "1", unit: "cup" }],
        },
        plannedDate: "2025-01-01",
        mealType: "breakfast",
      };

      it("creates recipe and plan item in one storage call, scoped to the caller", async () => {
        vi.mocked(storage.createMealPlanFromSuggestions).mockResolvedValue([
          { recipeId: 31, mealPlanItemId: 7 },
        ]);

        const res = await request(app)
          .post("/api/meal-plan/items")
          .set("Authorization", "Bearer token")
          .send({
            ...inlineBody,
            userId: "attacker",
            recipe: { ...inlineBody.recipe, userId: "attacker" },
          });

        expect(res.status).toBe(201);
        expect(res.body).toMatchObject({ id: 7, recipeId: 31 });
        expect(storage.createMealPlanFromSuggestions).toHaveBeenCalledOnce();
        const [meals] = vi.mocked(storage.createMealPlanFromSuggestions).mock
          .calls[0];
        expect(meals).toHaveLength(1);
        expect(meals[0].recipe.userId).toBe("1");
        expect(meals[0].planItem.userId).toBe("1");
        expect(meals[0].recipe.sourceType).toBe("ai_suggestion");
        expect(storage.createMealPlanRecipe).not.toHaveBeenCalled();
        expect(storage.addMealPlanItem).not.toHaveBeenCalled();
        expect(storage.getMealPlanRecipe).not.toHaveBeenCalled();
      });

      // A popular pick sent without its recipe (ingredients and steps both
      // empty) is refused; the client must send the real recipe instead.
      it("refuses an ai_suggestion recipe with no ingredients and no steps", async () => {
        const res = await request(app)
          .post("/api/meal-plan/items")
          .set("Authorization", "Bearer token")
          .send({
            ...inlineBody,
            recipe: {
              title: "Overnight oats",
              sourceType: "ai_suggestion",
              ingredients: [],
              instructions: [],
            },
          });

        expect(res.status).toBe(400);
        expect(storage.createMealPlanFromSuggestions).not.toHaveBeenCalled();
      });

      describe("shared dish picture", () => {
        const SHARED = "https://cdn.example.test/recipe-images/shared.jpg";
        const quickBody = {
          recipe: {
            title: "Bacon and Eggs",
            sourceType: "quick_entry",
            caloriesPerServing: "410",
          },
          plannedDate: "2025-01-01",
          mealType: "breakfast",
        };

        beforeEach(() => {
          vi.mocked(storage.createMealPlanFromSuggestions).mockResolvedValue([
            { recipeId: 31, mealPlanItemId: 7 },
          ]);
        });

        it("creates the quick entry with the shared picture and makes no image call", async () => {
          vi.mocked(storage.getDishImageUrl).mockResolvedValue(SHARED);

          const res = await request(app)
            .post("/api/meal-plan/items")
            .set("Authorization", "Bearer token")
            .send(quickBody);

          expect(res.status).toBe(201);
          const [meals] = vi.mocked(storage.createMealPlanFromSuggestions).mock
            .calls[0];
          expect(meals[0].recipe.imageUrl).toBe(SHARED);
          expect(autoGenerateRecipeImage).not.toHaveBeenCalled();
        });

        it("hands the key to the image step when no shared picture exists", async () => {
          vi.mocked(storage.getDishImageUrl).mockResolvedValue(null);

          const res = await request(app)
            .post("/api/meal-plan/items")
            .set("Authorization", "Bearer token")
            .send(quickBody);

          expect(res.status).toBe(201);
          expect(autoGenerateRecipeImage).toHaveBeenCalledWith(
            expect.objectContaining({ id: 31 }),
            "1",
            dishImageKey("bacon and eggs"),
          );
        });

        it("leaves any other inline recipe out of sharing", async () => {
          const res = await request(app)
            .post("/api/meal-plan/items")
            .set("Authorization", "Bearer token")
            .send(inlineBody);

          expect(res.status).toBe(201);
          expect(storage.getDishImageUrl).not.toHaveBeenCalled();
          expect(autoGenerateRecipeImage).toHaveBeenCalledWith(
            expect.anything(),
            "1",
            null,
          );
        });
      });

      it("returns 400 when recipe is combined with recipeId", async () => {
        const res = await request(app)
          .post("/api/meal-plan/items")
          .set("Authorization", "Bearer token")
          .send({ ...inlineBody, recipeId: 1 });

        expect(res.status).toBe(400);
        expect(storage.createMealPlanFromSuggestions).not.toHaveBeenCalled();
      });

      it("returns 400 when the recipe fails the quality gate", async () => {
        const res = await request(app)
          .post("/api/meal-plan/items")
          .set("Authorization", "Bearer token")
          .send({
            ...inlineBody,
            recipe: { title: "Oats", sourceType: "ai_suggestion" },
          });

        expect(res.status).toBe(400);
        expect(storage.createMealPlanFromSuggestions).not.toHaveBeenCalled();
      });

      it("returns 500 and creates nothing else when the transaction fails", async () => {
        vi.mocked(storage.createMealPlanFromSuggestions).mockRejectedValue(
          new Error("db down"),
        );

        const res = await request(app)
          .post("/api/meal-plan/items")
          .set("Authorization", "Bearer token")
          .send(inlineBody);

        expect(res.status).toBe(500);
        expect(storage.createMealPlanRecipe).not.toHaveBeenCalled();
        expect(storage.addMealPlanItem).not.toHaveBeenCalled();
      });
    });
  });

  describe("PATCH /api/meal-plan/items/:id", () => {
    const patch = (id: string, body: object) =>
      request(app)
        .patch(`/api/meal-plan/items/${id}`)
        .set("Authorization", "Bearer token")
        .send(body);

    it("updates the audience (200)", async () => {
      mockFamily();
      vi.mocked(storage.updateMealPlanItemAudience).mockResolvedValue(
        createMockMealPlanItem({ audience: "shared" }),
      );
      const res = await patch("3", {
        audience: "shared",
        familyProfileId: null,
      });
      expect(res.status).toBe(200);
      expect(res.body.audience).toBe("shared");
      expect(storage.updateMealPlanItemAudience).toHaveBeenCalledWith(
        3,
        expect.any(String),
        "shared",
        null,
      );
    });

    it("404 for an unknown item", async () => {
      mockFamily();
      vi.mocked(storage.updateMealPlanItemAudience).mockResolvedValue(
        undefined,
      );
      const res = await patch("3", {
        audience: "shared",
        familyProfileId: null,
      });
      expect(res.status).toBe(404);
    });

    it("400 for an invalid pair and for a bad id", async () => {
      mockFamily();
      expect(
        (await patch("3", { audience: "profile", familyProfileId: null }))
          .status,
      ).toBe(400);
      expect(
        (await patch("abc", { audience: "self", familyProfileId: null }))
          .status,
      ).toBe(400);
      expect(storage.updateMealPlanItemAudience).not.toHaveBeenCalled();
    });

    it("self skips family lookups", async () => {
      vi.mocked(storage.updateMealPlanItemAudience).mockResolvedValue(
        createMockMealPlanItem(),
      );
      const res = await patch("3", { audience: "self", familyProfileId: null });
      expect(res.status).toBe(200);
      expect(storage.getUserProfile).not.toHaveBeenCalled();
    });

    it("403 on a free plan and 409 with the switch off", async () => {
      mockFamily({ premium: false });
      const free = await patch("3", {
        audience: "shared",
        familyProfileId: null,
      });
      expect(free.status).toBe(403);
      expect(free.body.code).toBe("PREMIUM_REQUIRED");
      mockFamily({ switchOn: false });
      const off = await patch("3", {
        audience: "shared",
        familyProfileId: null,
      });
      expect(off.status).toBe(409);
      expect(off.body.code).toBe("FAMILY_PLANNING_OFF");
      expect(storage.updateMealPlanItemAudience).not.toHaveBeenCalled();
    });

    it("404 for a profile that is not the user's", async () => {
      mockFamily();
      vi.mocked(storage.getFamilyProfile).mockResolvedValue(undefined);
      const res = await patch("3", { audience: "profile", familyProfileId: 7 });
      expect(res.status).toBe(404);
      expect(storage.updateMealPlanItemAudience).not.toHaveBeenCalled();
    });

    it("409 ALREADY_CONFIRMED when moving a confirmed meal to a profile", async () => {
      mockFamily();
      vi.mocked(storage.getFamilyProfile).mockResolvedValue({
        id: 7,
      } as Awaited<ReturnType<typeof storage.getFamilyProfile>>);
      vi.mocked(storage.updateMealPlanItemAudience).mockResolvedValue(
        "confirmed",
      );
      const res = await patch("3", { audience: "profile", familyProfileId: 7 });
      expect(res.status).toBe(409);
      expect(res.body.code).toBe("ALREADY_CONFIRMED");
    });

    // An id past the Postgres integer range threw in the update (500).
    it("reorder returns 400 for an item id past the Postgres integer range", async () => {
      const res = await request(app)
        .patch("/api/meal-plan/reorder")
        .set("Authorization", "Bearer token")
        .send({ items: [{ id: 2147483648, sortOrder: 0 }] });
      expect(res.status).toBe(400);
      expect(storage.reorderMealPlanItems).not.toHaveBeenCalled();
    });

    it("is not shadowed by the reorder route", async () => {
      vi.mocked(storage.reorderMealPlanItems).mockResolvedValue(undefined);
      const res = await request(app)
        .patch("/api/meal-plan/reorder")
        .set("Authorization", "Bearer token")
        .send({ items: [{ id: 1, sortOrder: 0 }] });
      expect(res.status).toBe(200);
      expect(storage.updateMealPlanItemAudience).not.toHaveBeenCalled();
    });
  });

  describe("PATCH /api/meal-plan/items/:id/date", () => {
    const move = (id: string, body: object) =>
      request(app)
        .patch(`/api/meal-plan/items/${id}/date`)
        .set("Authorization", "Bearer token")
        .send(body);

    it("moves the meal, on any plan (200)", async () => {
      vi.mocked(storage.moveMealPlanItem).mockResolvedValue({
        status: "moved",
        item: createMockMealPlanItem({ id: 3, plannedDate: "2026-05-15" }),
      });
      const res = await move("3", { plannedDate: "2026-05-15" });
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ id: 3, plannedDate: "2026-05-15" });
      expect(storage.moveMealPlanItem).toHaveBeenCalledWith(
        3,
        expect.any(String),
        "2026-05-15",
      );
      expect(storage.updateMealPlanItemAudience).not.toHaveBeenCalled();
    });

    it("400 for a bad id, a bad date or anything besides the date", async () => {
      expect((await move("abc", { plannedDate: "2026-05-15" })).status).toBe(
        400,
      );
      for (const body of [
        {},
        { plannedDate: "15-05-2026" },
        { plannedDate: "2026-02-30" },
        { plannedDate: "0000-01-01" },
        { plannedDate: "2026-05-15", mealType: "lunch" },
      ]) {
        expect((await move("3", body)).status).toBe(400);
      }
      expect(storage.moveMealPlanItem).not.toHaveBeenCalled();
    });

    it("404 for a meal that is not the caller's", async () => {
      vi.mocked(storage.moveMealPlanItem).mockResolvedValue({
        status: "not_found",
      });
      const res = await move("3", { plannedDate: "2026-05-15" });
      expect(res.status).toBe(404);
      expect(res.body.code).toBe("NOT_FOUND");
    });

    it("409 for a meal already logged", async () => {
      vi.mocked(storage.moveMealPlanItem).mockResolvedValue({
        status: "confirmed",
      });
      const res = await move("3", { plannedDate: "2026-05-15" });
      expect(res.status).toBe(409);
      expect(res.body.code).toBe("ALREADY_CONFIRMED");
    });
  });

  describe("PUT /api/meal-plan/items/:id/recipe", () => {
    const put = (id: string, body: object) =>
      request(app)
        .put(`/api/meal-plan/items/${id}/recipe`)
        .set("Authorization", "Bearer token")
        .send(body);
    const changed = (overrides = {}) => ({
      status: "changed" as const,
      item: createMockMealPlanItem({ id: 3, recipeId: 9, ...overrides }),
      createdRecipe: null,
    });

    it("changes the meal to a saved recipe (200)", async () => {
      vi.mocked(storage.changeMealPlanItemSource).mockResolvedValue(changed());
      const res = await put("3", { recipeId: 9 });
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ id: 3, recipeId: 9 });
      expect(storage.changeMealPlanItemSource).toHaveBeenCalledWith(
        3,
        expect.any(String),
        { recipeId: 9 },
      );
    });

    it("changes the meal to a scanned item (200)", async () => {
      vi.mocked(storage.changeMealPlanItemSource).mockResolvedValue(
        changed({ recipeId: null, scannedItemId: 5 }),
      );
      const res = await put("3", { scannedItemId: 5 });
      expect(res.status).toBe(200);
      expect(storage.changeMealPlanItemSource).toHaveBeenCalledWith(
        3,
        expect.any(String),
        { scannedItemId: 5 },
      );
    });

    it("saves an inline recipe with the change, owned by the caller", async () => {
      vi.mocked(storage.changeMealPlanItemSource).mockResolvedValue({
        ...changed({ recipeId: 44 }),
        createdRecipe: createMockMealPlanRecipe({
          id: 44,
          title: "Two eggs on toast",
        }),
      });
      const res = await put("3", {
        recipe: {
          title: "Two eggs on toast",
          sourceType: "quick_entry",
          caloriesPerServing: "320",
          servings: 1,
        },
      });
      expect(res.status).toBe(200);
      expect(res.body.recipeId).toBe(44);
      const [, , source] = vi.mocked(storage.changeMealPlanItemSource).mock
        .calls[0];
      expect(source).toMatchObject({
        recipe: {
          // Normalized as on an add.
          title: "Two Eggs on Toast",
          sourceType: "quick_entry",
          userId: expect.any(String),
          mealTypes: ["lunch"],
        },
        ingredients: [],
      });
      // A new recipe with no picture gets one made, as on an add.
      expect(autoGenerateRecipeImage).toHaveBeenCalledWith(
        expect.objectContaining({ id: 44 }),
        expect.any(String),
        expect.anything(),
      );
    });

    it("makes no picture when the change is refused", async () => {
      vi.mocked(storage.changeMealPlanItemSource).mockResolvedValue({
        status: "confirmed",
      });
      const res = await put("3", {
        recipe: { title: "Two eggs on toast", sourceType: "quick_entry" },
      });
      expect(res.status).toBe(409);
      expect(autoGenerateRecipeImage).not.toHaveBeenCalled();
    });

    it("400 for an inline recipe that fails the quality check", async () => {
      const res = await put("3", {
        recipe: { title: "Bare recipe", sourceType: "user_created" },
      });
      expect(res.status).toBe(400);
      expect(storage.changeMealPlanItemSource).not.toHaveBeenCalled();
    });

    it("400 unless exactly one source is given, and for a bad id", async () => {
      expect((await put("3", {})).status).toBe(400);
      expect((await put("3", { recipeId: 9, scannedItemId: 5 })).status).toBe(
        400,
      );
      expect((await put("abc", { recipeId: 9 })).status).toBe(400);
      expect(storage.changeMealPlanItemSource).not.toHaveBeenCalled();
    });

    it("refuses fields that a change must keep (400)", async () => {
      const res = await put("3", { recipeId: 9, servings: "4" });
      expect(res.status).toBe(400);
      expect(storage.changeMealPlanItemSource).not.toHaveBeenCalled();
    });

    it("404 for an item that is not the caller's", async () => {
      vi.mocked(storage.changeMealPlanItemSource).mockResolvedValue({
        status: "not_found",
      });
      const res = await put("3", { recipeId: 9 });
      expect(res.status).toBe(404);
      expect(res.body.error).toBe("Item not found");
    });

    it("404 for a recipe or scanned item that is not the caller's", async () => {
      vi.mocked(storage.changeMealPlanItemSource).mockResolvedValue({
        status: "source_not_found",
      });
      const recipe = await put("3", { recipeId: 9 });
      expect(recipe.status).toBe(404);
      expect(recipe.body.error).toBe("Recipe not found");
      const scanned = await put("3", { scannedItemId: 5 });
      expect(scanned.status).toBe(404);
      expect(scanned.body.error).toBe("Scanned item not found");
    });

    it("409 for a meal already confirmed as eaten", async () => {
      vi.mocked(storage.changeMealPlanItemSource).mockResolvedValue({
        status: "confirmed",
      });
      const res = await put("3", { recipeId: 9 });
      expect(res.status).toBe(409);
      expect(res.body.code).toBe("ALREADY_CONFIRMED");
    });
  });

  describe("DELETE /api/meal-plan/items/:id", () => {
    it("removes item from plan", async () => {
      vi.mocked(storage.removeMealPlanItem).mockResolvedValue(true);

      const res = await request(app)
        .delete("/api/meal-plan/items/1")
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(204);
    });

    it("returns 404 when not found", async () => {
      vi.mocked(storage.removeMealPlanItem).mockResolvedValue(false);

      const res = await request(app)
        .delete("/api/meal-plan/items/999")
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(404);
    });
  });

  describe("Error paths", () => {
    it("GET /api/meal-plan/recipes returns 500 on storage error", async () => {
      vi.mocked(storage.getUserMealPlanRecipes).mockRejectedValue(
        new Error("DB error"),
      );

      const res = await request(app)
        .get("/api/meal-plan/recipes")
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(500);
    });

    it("GET /api/meal-plan/recipes/:id returns 500 on storage error", async () => {
      vi.mocked(storage.getMealPlanRecipeWithIngredients).mockRejectedValue(
        new Error("DB error"),
      );

      const res = await request(app)
        .get("/api/meal-plan/recipes/1")
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(500);
    });

    it("POST /api/meal-plan/recipes returns 500 on storage error", async () => {
      vi.mocked(storage.createMealPlanRecipe).mockRejectedValue(
        new Error("DB error"),
      );

      const res = await request(app)
        .post("/api/meal-plan/recipes")
        .set("Authorization", "Bearer token")
        .send({
          title: "Test Recipe",
          ingredients: [{ name: "Flour", quantity: "1", unit: "cup" }],
        });

      expect(res.status).toBe(500);
    });

    it("PUT /api/meal-plan/recipes/:id returns 400 for invalid ID", async () => {
      const res = await request(app)
        .put("/api/meal-plan/recipes/abc")
        .set("Authorization", "Bearer token")
        .send({ title: "Updated" });

      expect(res.status).toBe(400);
    });

    it("PUT /api/meal-plan/recipes/:id returns 500 on storage error", async () => {
      vi.mocked(storage.updateMealPlanRecipe).mockRejectedValue(
        new Error("DB error"),
      );

      const res = await request(app)
        .put("/api/meal-plan/recipes/1")
        .set("Authorization", "Bearer token")
        .send({ title: "Updated" });

      expect(res.status).toBe(500);
    });

    it("DELETE /api/meal-plan/recipes/:id returns 400 for invalid ID", async () => {
      const res = await request(app)
        .delete("/api/meal-plan/recipes/abc")
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(400);
    });

    it("DELETE /api/meal-plan/recipes/:id returns 500 on storage error", async () => {
      vi.mocked(storage.deleteMealPlanRecipe).mockRejectedValue(
        new Error("DB error"),
      );

      const res = await request(app)
        .delete("/api/meal-plan/recipes/1")
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(500);
    });

    it("GET /api/meal-plan returns 500 on storage error", async () => {
      vi.mocked(storage.getMealPlanItems).mockRejectedValue(
        new Error("DB error"),
      );

      const res = await request(app)
        .get("/api/meal-plan?start=2025-01-01&end=2025-01-07")
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(500);
    });

    it("GET /api/meal-plan returns 400 for invalid calendar date", async () => {
      const res = await request(app)
        .get("/api/meal-plan?start=2025-02-30&end=2025-03-01")
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(400);
    });

    it("POST /api/meal-plan/items returns 400 for invalid date format", async () => {
      const res = await request(app)
        .post("/api/meal-plan/items")
        .set("Authorization", "Bearer token")
        .send({
          recipeId: 1,
          plannedDate: "not-a-date",
          mealType: "dinner",
        });

      expect(res.status).toBe(400);
    });

    it("POST /api/meal-plan/items adds scanned item to plan", async () => {
      vi.mocked(storage.getScannedItem).mockResolvedValue(
        createMockScannedItem(),
      );
      vi.mocked(storage.addMealPlanItem).mockResolvedValue(
        createMockMealPlanItem({
          mealType: "snack",
          plannedDate: "2025-01-01",
        }),
      );

      const res = await request(app)
        .post("/api/meal-plan/items")
        .set("Authorization", "Bearer token")
        .send({
          scannedItemId: 1,
          plannedDate: "2025-01-01",
          mealType: "snack",
        });

      expect(res.status).toBe(201);
    });

    it("POST /api/meal-plan/items returns 404 for scanned item not owned by user", async () => {
      // Storage layer now filters by userId, so mismatched user returns undefined
      vi.mocked(storage.getScannedItem).mockResolvedValue(undefined);

      const res = await request(app)
        .post("/api/meal-plan/items")
        .set("Authorization", "Bearer token")
        .send({
          scannedItemId: 1,
          plannedDate: "2025-01-01",
          mealType: "snack",
        });

      expect(res.status).toBe(404);
    });

    it("POST /api/meal-plan/items returns 500 on storage error", async () => {
      vi.mocked(storage.getMealPlanRecipe).mockResolvedValue(mockRecipe);
      vi.mocked(storage.addMealPlanItem).mockRejectedValue(
        new Error("DB error"),
      );

      const res = await request(app)
        .post("/api/meal-plan/items")
        .set("Authorization", "Bearer token")
        .send({
          recipeId: 1,
          plannedDate: "2025-01-01",
          mealType: "dinner",
        });

      expect(res.status).toBe(500);
    });

    it("DELETE /api/meal-plan/items/:id returns 400 for invalid ID", async () => {
      const res = await request(app)
        .delete("/api/meal-plan/items/abc")
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(400);
    });

    it("DELETE /api/meal-plan/items/:id returns 500 on storage error", async () => {
      vi.mocked(storage.removeMealPlanItem).mockRejectedValue(
        new Error("DB error"),
      );

      const res = await request(app)
        .delete("/api/meal-plan/items/1")
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(500);
    });
  });

  describe("POST /api/meal-plan/items/:id/confirm", () => {
    it("400 for a meal planned for a family profile", async () => {
      mockPremium();
      vi.mocked(storage.createMealPlanConfirmLog).mockResolvedValue({
        status: "profile",
      });
      const res = await request(app)
        .post("/api/meal-plan/items/1/confirm")
        .set("Authorization", "Bearer token");
      expect(res.status).toBe(400);
      expect(res.body.code).toBe("VALIDATION_ERROR");
    });
    it("confirms a meal plan item", async () => {
      mockPremium();
      const log = createMockDailyLog();
      vi.mocked(storage.createMealPlanConfirmLog).mockResolvedValue({
        status: "created",
        log,
      });

      const res = await request(app)
        .post("/api/meal-plan/items/1/confirm")
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(201);
      expect(res.body.id).toBe(log.id);
      expect(storage.createMealPlanConfirmLog).toHaveBeenCalledWith(1, "1");
    });

    it("returns 409 when the unique index rejects a duplicate confirm", async () => {
      mockPremium();
      vi.mocked(storage.createMealPlanConfirmLog).mockRejectedValue(
        Object.assign(new Error("duplicate key"), { code: "23505" }),
      );

      const res = await request(app)
        .post("/api/meal-plan/items/1/confirm")
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(409);
      expect(res.body.code).toBe("ALREADY_CONFIRMED");
    });

    it("returns 404 when item not found", async () => {
      mockPremium();
      vi.mocked(storage.createMealPlanConfirmLog).mockResolvedValue({
        status: "not_found",
      });

      const res = await request(app)
        .post("/api/meal-plan/items/999/confirm")
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(404);
    });

    it("is open to a free user", async () => {
      vi.mocked(storage.getSubscriptionStatus).mockResolvedValue(undefined);
      vi.mocked(storage.getEffectiveTierForUser).mockResolvedValue("free");
      vi.mocked(storage.createMealPlanConfirmLog).mockResolvedValue({
        status: "created",
        log: createMockDailyLog(),
      });

      const res = await request(app)
        .post("/api/meal-plan/items/1/confirm")
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(201);
    });

    it("returns 400 for invalid ID", async () => {
      mockPremium();

      const res = await request(app)
        .post("/api/meal-plan/items/abc/confirm")
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(400);
    });

    it("returns 500 on storage error", async () => {
      mockPremium();
      vi.mocked(storage.createMealPlanConfirmLog).mockRejectedValue(
        new Error("DB error"),
      );

      const res = await request(app)
        .post("/api/meal-plan/items/1/confirm")
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(500);
    });

    it("reports a non-conflict 500 to Sentry via handleRouteError", async () => {
      const { reportError } = await import("../../lib/error-reporter");
      vi.mocked(reportError).mockClear();
      mockPremium();
      const error = new Error("DB error");
      vi.mocked(storage.createMealPlanConfirmLog).mockRejectedValue(error);

      const res = await request(app)
        .post("/api/meal-plan/items/1/confirm")
        .set("Authorization", "Bearer token");

      expect(res.status).toBe(500);
      expect(res.body.error).toBe("Failed to confirm meal");
      expect(reportError).toHaveBeenCalledWith(error, "confirm meal");
    });
  });

  describe("DELETE /api/meal-plan/items/:id/confirm", () => {
    const undo = (id: string) =>
      request(app)
        .delete(`/api/meal-plan/items/${id}/confirm`)
        .set("Authorization", "Bearer token");

    it("takes back the user's own Log it, on any plan", async () => {
      vi.mocked(storage.getEffectiveTierForUser).mockResolvedValue("free");
      vi.mocked(storage.deleteMealPlanConfirmLog).mockResolvedValue(true);
      const res = await undo("5");
      expect(res.status).toBe(204);
      expect(storage.deleteMealPlanConfirmLog).toHaveBeenCalledWith(5, "1");
    });

    it("is a 404 when the meal has no log to take back", async () => {
      vi.mocked(storage.deleteMealPlanConfirmLog).mockResolvedValue(false);
      expect((await undo("5")).status).toBe(404);
    });

    it("is a 400 for an id that isn't one", async () => {
      expect((await undo("abc")).status).toBe(400);
    });

    it("is a 500 when storage fails", async () => {
      vi.mocked(storage.deleteMealPlanConfirmLog).mockRejectedValue(
        new Error("DB error"),
      );
      expect((await undo("5")).status).toBe(500);
    });
  });

  // ============================================================================
  // PANTRY → MEAL PLAN GENERATION
  // ============================================================================

  describe("POST /api/meal-plan/generate-from-pantry", () => {
    const mockPlan: GeneratedMealPlan = {
      days: [
        {
          dayNumber: 1,
          meals: [
            {
              mealType: "lunch",
              title: "Chicken Rice",
              description: "Simple dish",
              servings: 1,
              prepTimeMinutes: 10,
              cookTimeMinutes: 20,
              difficulty: "Easy",
              ingredients: [{ name: "Chicken", quantity: "1", unit: "lb" }],
              instructions: ["Cook it"],
              dietTags: [],
              caloriesPerServing: 450,
              proteinPerServing: 40,
              carbsPerServing: 50,
              fatPerServing: 10,
            },
          ],
        },
      ],
    };

    it("returns 403 for free users", async () => {
      vi.mocked(storage.getSubscriptionStatus).mockResolvedValue({
        tier: "free",
        expiresAt: null,
      });
      vi.mocked(storage.getEffectiveTierForUser).mockResolvedValue("free");

      const res = await request(app)
        .post("/api/meal-plan/generate-from-pantry")
        .set("Authorization", "Bearer token")
        .send({ days: 3, startDate: "2026-03-15" });

      expect(res.status).toBe(403);
    });

    it("returns 400 for invalid days", async () => {
      mockPremium();

      const res = await request(app)
        .post("/api/meal-plan/generate-from-pantry")
        .set("Authorization", "Bearer token")
        .send({ days: 10, startDate: "2026-03-15" });

      expect(res.status).toBe(400);
    });

    it("returns 400 when pantry is empty", async () => {
      mockPremium();
      vi.mocked(buildPantryMealPlanForUser).mockRejectedValue(
        new EmptyPantryError(),
      );

      const res = await request(app)
        .post("/api/meal-plan/generate-from-pantry")
        .set("Authorization", "Bearer token")
        .send({ days: 3, startDate: "2026-03-15" });

      expect(res.status).toBe(400);
      expect(res.body.error).toContain("No pantry items");
    });

    it("generates meal plan successfully", async () => {
      mockPremium();
      vi.mocked(buildPantryMealPlanForUser).mockResolvedValue(mockPlan);

      const res = await request(app)
        .post("/api/meal-plan/generate-from-pantry")
        .set("Authorization", "Bearer token")
        .send({ days: 3, startDate: "2026-03-15" });

      expect(res.status).toBe(200);
      expect(res.body.days).toHaveLength(1);
      expect(buildPantryMealPlanForUser).toHaveBeenCalledTimes(1);
      expect(buildPantryMealPlanForUser).toHaveBeenCalledWith(
        expect.any(String),
        3,
        expect.objectContaining({ aiMealSuggestions: true }),
      );
    });

    it("returns 500 when plan generation fails", async () => {
      mockPremium();
      vi.mocked(buildPantryMealPlanForUser).mockRejectedValue(
        new Error("AI unavailable"),
      );

      const res = await request(app)
        .post("/api/meal-plan/generate-from-pantry")
        .set("Authorization", "Bearer token")
        .send({ days: 3, startDate: "2026-03-15" });

      expect(res.status).toBe(500);
      expect(res.body.error).toBe("Failed to generate meal plan");
    });

    it("returns 400 for invalid date format", async () => {
      mockPremium();

      const res = await request(app)
        .post("/api/meal-plan/generate-from-pantry")
        .set("Authorization", "Bearer token")
        .send({ days: 3, startDate: "March 15" });

      expect(res.status).toBe(400);
    });
  });

  describe("POST /api/meal-plan/save-generated", () => {
    const validMeal = {
      mealType: "lunch",
      title: "Chicken Rice",
      description: "Simple dish",
      servings: 1,
      prepTimeMinutes: 10,
      cookTimeMinutes: 20,
      difficulty: "Easy",
      ingredients: [{ name: "Chicken", quantity: "1", unit: "lb" }],
      instructions: ["Cook it"],
      dietTags: [],
      caloriesPerServing: 450,
      proteinPerServing: 40,
      carbsPerServing: 50,
      fatPerServing: 10,
      plannedDate: "2026-03-15",
    };

    // Security audit 2026-11-12, L8.
    it.each([
      ["a step past the length cap", { instructions: ["x".repeat(2001)] }],
      [
        "more ingredients than a recipe holds",
        {
          ingredients: Array.from({ length: 201 }, () => ({ name: "Salt" })),
        },
      ],
    ])("returns 400 for %s, and saves nothing", async (_label, override) => {
      const res = await request(app)
        .post("/api/meal-plan/save-generated")
        .set("Authorization", "Bearer token")
        .send({ meals: [{ ...validMeal, ...override }] });

      expect(res.status).toBe(400);
      expect(storage.createMealPlanFromSuggestions).not.toHaveBeenCalled();
    });

    it("creates recipes and plan items", async () => {
      vi.mocked(storage.createMealPlanFromSuggestions).mockResolvedValue([
        { recipeId: 10, mealPlanItemId: 20 },
      ]);

      const res = await request(app)
        .post("/api/meal-plan/save-generated")
        .set("Authorization", "Bearer token")
        .send({ meals: [validMeal] });

      expect(res.status).toBe(201);
      expect(res.body.saved).toBe(1);
      expect(res.body.items).toHaveLength(1);
      expect(res.body.items[0].recipeId).toBe(10);
      expect(res.body.items[0].mealPlanItemId).toBe(20);

      // Verify storage was called with correctly shaped data
      expect(storage.createMealPlanFromSuggestions).toHaveBeenCalledWith(
        expect.arrayContaining([
          expect.objectContaining({
            recipe: expect.objectContaining({
              userId: "1",
              title: "Chicken Rice",
              sourceType: "ai_suggestion",
            }),
            ingredients: expect.arrayContaining([
              expect.objectContaining({ name: "Chicken" }),
            ]),
            planItem: expect.objectContaining({
              userId: "1",
              plannedDate: "2026-03-15",
              mealType: "lunch",
            }),
          }),
        ]),
      );
    });

    describe("family headcount", () => {
      const clientMeal = { ...validMeal, servings: 4 };

      async function save() {
        vi.mocked(storage.createMealPlanFromSuggestions).mockResolvedValue([
          { recipeId: 10, mealPlanItemId: 20 },
        ]);
        const res = await request(app)
          .post("/api/meal-plan/save-generated")
          .set("Authorization", "Bearer token")
          .send({ meals: [clientMeal] });
        expect(res.status).toBe(201);
        return vi.mocked(storage.createMealPlanFromSuggestions).mock
          .calls[0][0][0];
      }

      it("saves shared meals with servings 1 when active with profiles", async () => {
        mockFamily();
        vi.mocked(storage.countFamilyProfiles).mockResolvedValue(1);
        const saved = await save();
        expect(saved.planItem).toEqual(
          expect.objectContaining({ audience: "shared", servings: "1" }),
        );
        expect(saved.recipe.servings).toBe(4);
      });

      it.each([
        ["inactive (switch off)", { switchOn: false }, 1],
        ["not premium", { premium: false }, 1],
        ["active with no profiles", {}, 0],
      ])(
        "keeps self and the client servings when %s",
        async (_l, opts, profileCount) => {
          mockFamily(opts);
          vi.mocked(storage.countFamilyProfiles).mockResolvedValue(
            profileCount,
          );
          const saved = await save();
          expect(saved.planItem.servings).toBe("4");
          expect(saved.planItem.audience ?? "self").toBe("self");
        },
      );
    });

    it.each([
      { caloriesPerServing: 1e21 },
      { caloriesPerServing: 50_001 },
      { proteinPerServing: 5_001 },
    ])("returns 400 for an out-of-range %o", async (nutrition) => {
      const res = await request(app)
        .post("/api/meal-plan/save-generated")
        .set("Authorization", "Bearer token")
        .send({ meals: [{ ...validMeal, ...nutrition }] });

      expect(res.status).toBe(400);
      expect(storage.createMealPlanFromSuggestions).not.toHaveBeenCalled();
    });

    it("returns 400 for empty meals array", async () => {
      const res = await request(app)
        .post("/api/meal-plan/save-generated")
        .set("Authorization", "Bearer token")
        .send({ meals: [] });

      expect(res.status).toBe(400);
    });

    it("returns 400 for invalid date", async () => {
      const res = await request(app)
        .post("/api/meal-plan/save-generated")
        .set("Authorization", "Bearer token")
        .send({
          meals: [{ ...validMeal, plannedDate: "2026-02-30" }],
        });

      expect(res.status).toBe(400);
    });

    it("returns 400 for invalid meal type", async () => {
      const res = await request(app)
        .post("/api/meal-plan/save-generated")
        .set("Authorization", "Bearer token")
        .send({
          meals: [{ ...validMeal, mealType: "brunch" }],
        });

      expect(res.status).toBe(400);
    });
  });
});
