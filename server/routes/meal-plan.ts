import type { Express, Response } from "express";
import { z } from "zod";
import { storage } from "../storage";
import {
  afterRecipeCreated,
  prepareMealPlanRecipe,
} from "../services/meal-plan-recipe-prepare";
import { rejectOverlapping } from "../lib/in-flight";
import { fireAndForget } from "../lib/fire-and-forget";
import { requireAuth, type AuthenticatedRequest } from "../middleware/auth";
import { sendError } from "../lib/api-errors";
import { ErrorCode } from "@shared/constants/error-codes";
import { isValidCalendarDate } from "../utils/date-validation";
import {
  mealPlanRateLimit,
  mealConfirmRateLimit,
  pantryMealPlanRateLimit,
  crudRateLimit,
} from "./_rate-limiters";
import {
  checkAiConfigured,
  checkAiSharing,
  checkPremiumFeature,
  formatZodError,
  getPremiumFeatures,
  handleRouteError,
  parsePositiveIntParam,
  parseQueryString,
} from "./_helpers";

import { plannedCommunityCopy } from "../services/community-recipe-copy";
import { getFamilyContext } from "../services/family-context";
import {
  mealAudienceInputSchema,
  type MealAudience,
} from "@shared/types/family";
import { logger, toError } from "../lib/logger";
import { isUniqueViolation } from "../lib/db-errors";
import {
  buildPantryMealPlanForUser,
  EmptyPantryError,
} from "../services/pantry-meal-plan";
import { inferMealTypes } from "../services/meal-type-inference";
import { normalizeRecipeFields } from "../lib/recipe-normalization";

import {
  addMealPlanItemSchema,
  changeMealPlanItemSourceSchema,
  createMealPlanRecipeSchema,
  mealPlanRecipesQuerySchema,
  moveMealPlanItemSchema,
  validateMealPlanDateRange,
} from "./_meal-plan-schemas";
import { NUTRITION_CAPS } from "@shared/constants/nutrition";

export { validateMealPlanDateRange };

/**
 * Gate for writing a non-`self` audience, shared by POST and PATCH so they
 * cannot drift. Sends the error and returns false when refused: 403 without the
 * premium flag, 409 when only the user's switch is off, 404 for a profile that
 * is not theirs. `self` skips every lookup.
 */
async function audienceAllowed(
  req: AuthenticatedRequest,
  res: Response,
  audience: MealAudience,
  familyProfileId: number | null,
): Promise<boolean> {
  if (audience === "self") return true;
  const features = await getPremiumFeatures(req);
  if (!features.familyProfiles) {
    sendError(
      res,
      403,
      "Family meal planning requires a premium subscription",
      ErrorCode.PREMIUM_REQUIRED,
    );
    return false;
  }
  const context = await getFamilyContext(req.userId, features);
  if (!context.active) {
    sendError(
      res,
      409,
      "Family meal planning is turned off",
      ErrorCode.FAMILY_PLANNING_OFF,
    );
    return false;
  }
  if (audience === "profile" && familyProfileId !== null) {
    const profile = await storage.getFamilyProfile(familyProfileId, req.userId);
    if (!profile) {
      sendError(res, 404, "Profile not found", ErrorCode.NOT_FOUND);
      return false;
    }
  }
  return true;
}

type InlineRecipeInput = NonNullable<
  z.infer<typeof addMealPlanItemSchema>["recipe"]
>;

/**
 * An inline recipe made ready to store, for the add route and the change
 * route alike: quality gate, shared dish picture, meal types, normalized
 * text. `after` starts the picture for a recipe that has none; the caller
 * runs it once the recipe is stored.
 */
async function readyInlineRecipe(
  inlineRecipe: InlineRecipeInput,
  userId: string,
) {
  const prepared = await prepareMealPlanRecipe(inlineRecipe, userId);
  if (!prepared.ok) return prepared;
  const { recipeData, ingredients, sourceType, mealTypes } = prepared;
  const shared = { key: prepared.imageKey, url: prepared.sharedImageUrl };
  const normalized = normalizeRecipeFields({
    title: recipeData.title,
    description: recipeData.description,
    difficulty: recipeData.difficulty,
    instructions: recipeData.instructions,
  });
  return {
    ok: true as const,
    recipe: {
      ...recipeData,
      ...(shared.url ? { imageUrl: shared.url } : {}),
      title: normalized.title ?? recipeData.title,
      description: normalized.description,
      difficulty: normalized.difficulty,
      instructions: normalized.instructions ?? recipeData.instructions,
      userId,
      sourceType,
      mealTypes,
    },
    ingredients: (ingredients ?? []).map((ing, idx) => ({
      name: ing.name,
      quantity: ing.quantity ?? null,
      unit: ing.unit ?? null,
      category: ing.category,
      displayOrder: idx,
    })),
    after: (recipeId: number) =>
      afterRecipeCreated({
        recipe: {
          id: recipeId,
          title: recipeData.title,
          cuisine: recipeData.cuisine ?? null,
          mealTypes,
        },
        userId,
        imageKey: shared.key,
        hasImage: !!recipeData.imageUrl || !!shared.url,
      }),
  };
}

export function register(app: Express): void {
  // GET /api/meal-plan/recipes - Get user's meal plan recipes (optional ?q= title search)
  app.get(
    "/api/meal-plan/recipes",
    requireAuth,
    crudRateLimit,
    async (req: AuthenticatedRequest, res: Response): Promise<void> => {
      try {
        const parsed = mealPlanRecipesQuerySchema.safeParse(req.query);
        if (!parsed.success) {
          sendError(
            res,
            400,
            formatZodError(parsed.error),
            ErrorCode.VALIDATION_ERROR,
          );
          return;
        }
        const recipes = await storage.getUserMealPlanRecipes(
          req.userId,
          undefined,
          undefined,
          parsed.data.q,
        );
        res.json(recipes);
      } catch (error) {
        handleRouteError(res, error, "fetch recipes");
      }
    },
  );

  // GET /api/meal-plan/recipes/:id - Get a specific recipe with ingredients
  app.get(
    "/api/meal-plan/recipes/:id",
    requireAuth,
    crudRateLimit,
    async (req: AuthenticatedRequest, res: Response): Promise<void> => {
      try {
        const id = parsePositiveIntParam(req.params.id);
        if (!id) {
          sendError(res, 400, "Invalid recipe ID", ErrorCode.VALIDATION_ERROR);
          return;
        }

        const recipe = await storage.getMealPlanRecipeWithIngredients(
          id,
          req.userId,
        );
        if (!recipe) {
          sendError(res, 404, "Recipe not found", ErrorCode.NOT_FOUND);
          return;
        }

        res.json(recipe);
      } catch (error) {
        handleRouteError(res, error, "fetch recipe");
      }
    },
  );

  // POST /api/meal-plan/recipes - Create a meal plan recipe
  app.post(
    "/api/meal-plan/recipes",
    requireAuth,
    mealPlanRateLimit,
    async (req: AuthenticatedRequest, res: Response): Promise<void> => {
      try {
        const parsed = createMealPlanRecipeSchema.safeParse(req.body);
        if (!parsed.success) {
          sendError(
            res,
            400,
            formatZodError(parsed.error),
            ErrorCode.VALIDATION_ERROR,
          );
          return;
        }

        const { sourceCommunityRecipeId, ...recipeInput } = parsed.data;

        const prepared = await prepareMealPlanRecipe(recipeInput, req.userId);
        if (!prepared.ok) {
          sendError(res, 400, prepared.reason, ErrorCode.VALIDATION_ERROR);
          return;
        }
        const { recipeData, ingredients, sourceType, mealTypes } = prepared;

        const recipe = await storage.createMealPlanRecipe(
          {
            ...recipeData,
            ...(prepared.sharedImageUrl
              ? { imageUrl: prepared.sharedImageUrl }
              : {}),
            userId: req.userId,
            sourceType,
            mealTypes,
          },
          ingredients?.map((ing) => ({
            ...ing,
            recipeId: 0,
          })),
        );

        // Increment popularity counter for community recipe source (fire-and-forget)
        if (sourceCommunityRecipeId) {
          fireAndForget(
            "meal plan recipe popularity increment",
            storage.incrementRecipePopularity(
              sourceCommunityRecipeId,
              "mealPlan",
              req.userId,
            ),
          );
        }

        // Auto-generate image if none provided (async, non-blocking)
        afterRecipeCreated({
          recipe,
          userId: req.userId,
          imageKey: prepared.imageKey,
          hasImage: !!recipe.imageUrl,
        });

        res.status(201).json(recipe);
      } catch (error) {
        handleRouteError(res, error, "create recipe");
      }
    },
  );

  // PUT /api/meal-plan/recipes/:id - Update a recipe
  app.put(
    "/api/meal-plan/recipes/:id",
    requireAuth,
    mealPlanRateLimit,
    async (req: AuthenticatedRequest, res: Response): Promise<void> => {
      try {
        const id = parsePositiveIntParam(req.params.id);
        if (!id) {
          sendError(res, 400, "Invalid recipe ID", ErrorCode.VALIDATION_ERROR);
          return;
        }

        // zod 4 applies .default() even inside .partial(): unwrap the
        // create-time sourceType default, or every edit resets it.
        const updateSchema = createMealPlanRecipeSchema
          .omit({ ingredients: true })
          .extend({
            sourceType: createMealPlanRecipeSchema.shape.sourceType.unwrap(),
          })
          .partial();
        const parsed = updateSchema.safeParse(req.body);
        if (!parsed.success) {
          sendError(
            res,
            400,
            formatZodError(parsed.error),
            ErrorCode.VALIDATION_ERROR,
          );
          return;
        }

        const recipe = await storage.updateMealPlanRecipe(
          id,
          req.userId,
          parsed.data,
        );
        if (!recipe) {
          sendError(res, 404, "Recipe not found", ErrorCode.NOT_FOUND);
          return;
        }

        res.json(recipe);
      } catch (error) {
        handleRouteError(res, error, "update recipe");
      }
    },
  );

  // DELETE /api/meal-plan/recipes/:id - Delete a recipe
  app.delete(
    "/api/meal-plan/recipes/:id",
    requireAuth,
    mealPlanRateLimit,
    async (req: AuthenticatedRequest, res: Response): Promise<void> => {
      try {
        const id = parsePositiveIntParam(req.params.id);
        if (!id) {
          sendError(res, 400, "Invalid recipe ID", ErrorCode.VALIDATION_ERROR);
          return;
        }

        const deleted = await storage.deleteMealPlanRecipe(id, req.userId);
        if (!deleted) {
          sendError(res, 404, "Recipe not found", ErrorCode.NOT_FOUND);
          return;
        }

        res.status(204).send();
      } catch (error) {
        handleRouteError(res, error, "delete recipe");
      }
    },
  );

  // GET /api/meal-plan - Get meal plan items for a date range
  app.get(
    "/api/meal-plan",
    requireAuth,
    crudRateLimit,
    async (req: AuthenticatedRequest, res: Response): Promise<void> => {
      try {
        const start = parseQueryString(req.query.start);
        const end = parseQueryString(req.query.end);

        const validation = validateMealPlanDateRange(start, end);
        if (!validation.valid) {
          sendError(res, 400, validation.error, validation.code);
          return;
        }

        const features = await getPremiumFeatures(req);
        const familyContext = await getFamilyContext(req.userId, features);
        const items = await storage.getMealPlanItems(
          req.userId,
          validation.start,
          validation.end,
          { includeProfileMeals: familyContext.active },
        );
        res.json(items);
      } catch (error) {
        handleRouteError(res, error, "fetch meal plan");
      }
    },
  );

  // POST /api/meal-plan/items - Add item to meal plan
  app.post(
    "/api/meal-plan/items",
    requireAuth,
    mealPlanRateLimit,
    // The whole request is the key: only a double tap of the same add matches.
    rejectOverlapping(
      (req) => `plan-item-add:${req.userId}:${JSON.stringify(req.body)}`,
    ),
    async (req: AuthenticatedRequest, res: Response): Promise<void> => {
      try {
        const parsed = addMealPlanItemSchema.safeParse(req.body);
        if (!parsed.success) {
          sendError(
            res,
            400,
            formatZodError(parsed.error),
            ErrorCode.VALIDATION_ERROR,
          );
          return;
        }

        const {
          recipe: inlineRecipe,
          communityRecipeId,
          ...itemData
        } = parsed.data;
        const sources = [
          itemData.recipeId,
          communityRecipeId,
          itemData.scannedItemId,
          inlineRecipe,
        ].filter(Boolean).length;
        if (sources !== 1) {
          sendError(
            res,
            400,
            "Provide exactly one of recipeId, communityRecipeId, scannedItemId or recipe",
            ErrorCode.VALIDATION_ERROR,
          );
          return;
        }

        if (
          !(await audienceAllowed(
            req,
            res,
            itemData.audience,
            itemData.familyProfileId,
          ))
        ) {
          return;
        }

        const planItem = {
          userId: req.userId,
          plannedDate: itemData.plannedDate,
          mealType: itemData.mealType,
          servings: itemData.servings,
          audience: itemData.audience,
          familyProfileId: itemData.familyProfileId,
        };

        if (communityRecipeId) {
          // Public, or the user's own (IDOR).
          const [source] = await storage.getVisibleCommunityRecipesByIds(
            [communityRecipeId],
            req.userId,
          );
          if (!source) {
            sendError(res, 404, "Recipe not found", ErrorCode.NOT_FOUND);
            return;
          }
          const [created] = await storage.createMealPlanFromSuggestions([
            plannedCommunityCopy(source, planItem),
          ]);
          fireAndForget(
            "planned community recipe popularity increment",
            storage.incrementRecipePopularity(
              communityRecipeId,
              "mealPlan",
              req.userId,
            ),
          );
          res.status(201).json({
            id: created.mealPlanItemId,
            recipeId: created.recipeId,
            plannedDate: itemData.plannedDate,
            mealType: itemData.mealType,
          });
          return;
        }

        if (inlineRecipe) {
          const ready = await readyInlineRecipe(inlineRecipe, req.userId);
          if (!ready.ok) {
            sendError(res, 400, ready.reason, ErrorCode.VALIDATION_ERROR);
            return;
          }
          // Recipe + plan item in ONE transaction (a failed item insert leaves
          // no orphan recipe). Both rows are owned by req.userId only.
          const [created] = await storage.createMealPlanFromSuggestions([
            {
              recipe: ready.recipe,
              ingredients: ready.ingredients,
              planItem,
            },
          ]);
          ready.after(created.recipeId);
          res.status(201).json({
            id: created.mealPlanItemId,
            recipeId: created.recipeId,
            plannedDate: itemData.plannedDate,
            mealType: itemData.mealType,
          });
          return;
        }

        // IDOR: verify recipe or scanned item belongs to user
        if (parsed.data.recipeId) {
          const recipe = await storage.getMealPlanRecipe(
            parsed.data.recipeId,
            req.userId,
          );
          if (!recipe) {
            sendError(res, 404, "Recipe not found", ErrorCode.NOT_FOUND);
            return;
          }
        }
        if (parsed.data.scannedItemId) {
          const item = await storage.getScannedItem(
            parsed.data.scannedItemId,
            req.userId,
          );
          if (!item) {
            sendError(res, 404, "Scanned item not found", ErrorCode.NOT_FOUND);
            return;
          }
        }

        const mealPlanItem = await storage.addMealPlanItem({
          ...itemData,
          userId: req.userId,
        });
        // The recipe was deleted between the check above and the write.
        if (!mealPlanItem) {
          sendError(res, 404, "Recipe not found", ErrorCode.NOT_FOUND);
          return;
        }

        res.status(201).json(mealPlanItem);
      } catch (error) {
        handleRouteError(res, error, "add item to plan");
      }
    },
  );

  // PATCH /api/meal-plan/items/:id - Change who a planned meal is for.
  // Literal `/reorder` is a different path depth than `/items/:id`, so neither
  // route can shadow the other.
  app.patch(
    "/api/meal-plan/items/:id",
    requireAuth,
    mealPlanRateLimit,
    async (req: AuthenticatedRequest, res: Response): Promise<void> => {
      try {
        const id = parsePositiveIntParam(req.params.id);
        if (!id) {
          sendError(res, 400, "Invalid item ID", ErrorCode.VALIDATION_ERROR);
          return;
        }
        const parsed = mealAudienceInputSchema.safeParse(req.body);
        if (!parsed.success) {
          sendError(
            res,
            400,
            formatZodError(parsed.error),
            ErrorCode.VALIDATION_ERROR,
          );
          return;
        }
        const { audience, familyProfileId } = parsed.data;
        if (!(await audienceAllowed(req, res, audience, familyProfileId))) {
          return;
        }
        // Storage refuses a confirmed meal becoming a profile's, under a row
        // lock shared with the confirm route (a race-free check).
        const updated = await storage.updateMealPlanItemAudience(
          id,
          req.userId,
          audience,
          familyProfileId,
        );
        if (updated === "confirmed") {
          sendError(
            res,
            409,
            "Meal plan item already confirmed",
            ErrorCode.ALREADY_CONFIRMED,
          );
          return;
        }
        if (!updated) {
          sendError(res, 404, "Item not found", ErrorCode.NOT_FOUND);
          return;
        }
        res.json(updated);
      } catch (error) {
        handleRouteError(res, error, "update item audience");
      }
    },
  );

  // PUT /api/meal-plan/items/:id/recipe - Change what a planned meal is.
  // Swaps the recipe or scanned item in place; the date, meal, servings,
  // audience and order stay. One more path segment than `/items/:id`, so
  // neither route can shadow the other.
  app.put(
    "/api/meal-plan/items/:id/recipe",
    requireAuth,
    mealPlanRateLimit,
    async (req: AuthenticatedRequest, res: Response): Promise<void> => {
      try {
        const id = parsePositiveIntParam(req.params.id);
        if (!id) {
          sendError(res, 400, "Invalid item ID", ErrorCode.VALIDATION_ERROR);
          return;
        }
        const parsed = changeMealPlanItemSourceSchema.safeParse(req.body);
        if (!parsed.success) {
          sendError(
            res,
            400,
            formatZodError(parsed.error),
            ErrorCode.VALIDATION_ERROR,
          );
          return;
        }
        const { recipeId, scannedItemId, recipe: inlineRecipe } = parsed.data;
        if (
          [recipeId, scannedItemId, inlineRecipe].filter(Boolean).length !== 1
        ) {
          sendError(
            res,
            400,
            "Provide exactly one of recipeId, scannedItemId or recipe",
            ErrorCode.VALIDATION_ERROR,
          );
          return;
        }

        const ready = inlineRecipe
          ? await readyInlineRecipe(inlineRecipe, req.userId)
          : null;
        if (ready && !ready.ok) {
          sendError(res, 400, ready.reason, ErrorCode.VALIDATION_ERROR);
          return;
        }

        // Storage scopes the item and the new source to the user (IDOR) and
        // refuses a confirmed meal, all under the item's row lock; a new
        // recipe is saved in the same transaction.
        const result = await storage.changeMealPlanItemSource(
          id,
          req.userId,
          ready
            ? { recipe: ready.recipe, ingredients: ready.ingredients }
            : recipeId
              ? { recipeId }
              : { scannedItemId: scannedItemId! },
        );
        if (result.status === "not_found") {
          sendError(res, 404, "Item not found", ErrorCode.NOT_FOUND);
          return;
        }
        if (result.status === "confirmed") {
          sendError(
            res,
            409,
            "Meal plan item already confirmed",
            ErrorCode.ALREADY_CONFIRMED,
          );
          return;
        }
        if (result.status === "source_not_found") {
          sendError(
            res,
            404,
            scannedItemId ? "Scanned item not found" : "Recipe not found",
            ErrorCode.NOT_FOUND,
          );
          return;
        }
        if (ready && result.createdRecipe) ready.after(result.createdRecipe.id);
        res.json(result.item);
      } catch (error) {
        handleRouteError(res, error, "change item recipe");
      }
    },
  );

  // PATCH /api/meal-plan/items/:id/date - Move a planned meal to another day.
  // Every plan: moving a meal makes no AI call.
  app.patch(
    "/api/meal-plan/items/:id/date",
    requireAuth,
    mealPlanRateLimit,
    async (req: AuthenticatedRequest, res: Response): Promise<void> => {
      try {
        const id = parsePositiveIntParam(req.params.id);
        if (!id) {
          sendError(res, 400, "Invalid item ID", ErrorCode.VALIDATION_ERROR);
          return;
        }
        const parsed = moveMealPlanItemSchema.safeParse(req.body);
        if (!parsed.success) {
          sendError(
            res,
            400,
            formatZodError(parsed.error),
            ErrorCode.VALIDATION_ERROR,
          );
          return;
        }

        const result = await storage.moveMealPlanItem(
          id,
          req.userId,
          parsed.data.plannedDate,
        );
        if (result.status === "not_found") {
          sendError(res, 404, "Item not found", ErrorCode.NOT_FOUND);
          return;
        }
        if (result.status === "confirmed") {
          sendError(
            res,
            409,
            "Meal plan item already confirmed",
            ErrorCode.ALREADY_CONFIRMED,
          );
          return;
        }
        res.json(result.item);
      } catch (error) {
        handleRouteError(res, error, "move item");
      }
    },
  );

  // DELETE /api/meal-plan/items/:id - Remove item from meal plan
  app.delete(
    "/api/meal-plan/items/:id",
    requireAuth,
    crudRateLimit,
    async (req: AuthenticatedRequest, res: Response): Promise<void> => {
      try {
        const id = parsePositiveIntParam(req.params.id);
        if (!id) {
          sendError(res, 400, "Invalid item ID", ErrorCode.VALIDATION_ERROR);
          return;
        }

        const removed = await storage.removeMealPlanItem(id, req.userId);
        if (!removed) {
          sendError(res, 404, "Item not found", ErrorCode.NOT_FOUND);
          return;
        }

        res.status(204).send();
      } catch (error) {
        handleRouteError(res, error, "remove item");
      }
    },
  );

  // PATCH /api/meal-plan/reorder - Reorder meal plan items
  app.patch(
    "/api/meal-plan/reorder",
    requireAuth,
    mealPlanRateLimit,
    async (req: AuthenticatedRequest, res: Response): Promise<void> => {
      try {
        const schema = z.object({
          items: z
            .array(
              z.object({
                id: z.int32().positive(),
                sortOrder: z.number().int().min(0),
              }),
            )
            .max(100),
        });

        const { items } = schema.parse(req.body);

        await storage.reorderMealPlanItems(req.userId, items);

        res.status(200).json({ success: true });
      } catch (error) {
        handleRouteError(res, error, "reorder items");
      }
    },
  );

  // ============================================================================
  // MEAL CONFIRMATION
  // ============================================================================

  // POST /api/meal-plan/items/:id/confirm — Confirm a meal plan item as eaten
  app.post(
    "/api/meal-plan/items/:id/confirm",
    requireAuth,
    mealConfirmRateLimit,
    async (req: AuthenticatedRequest, res: Response): Promise<void> => {
      try {
        const features = await checkPremiumFeature(
          req,
          res,
          "mealConfirmation",
          "Meal confirmation",
        );
        if (!features) return;

        const id = parsePositiveIntParam(req.params.id);
        if (!id) {
          sendError(
            res,
            400,
            "Invalid meal plan item ID",
            ErrorCode.VALIDATION_ERROR,
          );
          return;
        }

        // Storage scopes the item to the user (IDOR) and refuses a profile's
        // meal under a row lock shared with the audience change. No duplicate
        // pre-check: the unique index `daily_logs_unique_meal_plan_confirm`
        // (user_id, meal_plan_item_id) is the guarantee, and the catch below
        // maps its violation to 409.
        const result = await storage.createMealPlanConfirmLog(id, req.userId);
        if (result.status === "not_found") {
          sendError(res, 404, "Meal plan item not found", ErrorCode.NOT_FOUND);
          return;
        }
        // A profile's own meal is never the user's intake.
        if (result.status === "profile") {
          sendError(
            res,
            400,
            "A meal planned for a family profile cannot be confirmed",
            ErrorCode.VALIDATION_ERROR,
          );
          return;
        }

        res.status(201).json(result.log);
      } catch (error) {
        // Catch unique constraint violation from concurrent confirms
        if (isUniqueViolation(error)) {
          sendError(
            res,
            409,
            "Meal plan item already confirmed",
            ErrorCode.ALREADY_CONFIRMED,
          );
          return;
        }
        handleRouteError(res, error, "confirm meal");
      }
    },
  );

  // DELETE /api/meal-plan/items/:id/confirm — Undo "Log it". No plan check:
  // whoever has the log can take it back.
  app.delete(
    "/api/meal-plan/items/:id/confirm",
    requireAuth,
    mealConfirmRateLimit,
    async (req: AuthenticatedRequest, res: Response): Promise<void> => {
      try {
        const id = parsePositiveIntParam(req.params.id);
        if (!id) {
          sendError(
            res,
            400,
            "Invalid meal plan item ID",
            ErrorCode.VALIDATION_ERROR,
          );
          return;
        }
        if (!(await storage.deleteMealPlanConfirmLog(id, req.userId))) {
          sendError(res, 404, "Logged meal not found", ErrorCode.NOT_FOUND);
          return;
        }
        res.status(204).send();
      } catch (error) {
        handleRouteError(res, error, "undo confirmed meal");
      }
    },
  );

  // ============================================================================
  // PANTRY → MEAL PLAN GENERATION
  // ============================================================================

  // POST /api/meal-plan/generate-from-pantry — Generate a meal plan from pantry items
  app.post(
    "/api/meal-plan/generate-from-pantry",
    requireAuth,
    pantryMealPlanRateLimit,
    async (req: AuthenticatedRequest, res: Response): Promise<void> => {
      try {
        if (!checkAiConfigured(res)) return;
        if (!(await checkAiSharing(req, res))) return;

        const features = await checkPremiumFeature(
          req,
          res,
          "aiMealSuggestions",
          "AI meal plan generation",
        );
        if (!features) return;

        const schema = z.object({
          days: z.number().int().min(1).max(7),
          startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        });

        const parsed = schema.safeParse(req.body);
        if (!parsed.success) {
          sendError(
            res,
            400,
            formatZodError(parsed.error),
            ErrorCode.VALIDATION_ERROR,
          );
          return;
        }

        if (!isValidCalendarDate(parsed.data.startDate)) {
          sendError(
            res,
            400,
            "Invalid calendar date",
            ErrorCode.VALIDATION_ERROR,
          );
          return;
        }

        const plan = await buildPantryMealPlanForUser(
          req.userId,
          parsed.data.days,
          features,
        );

        res.json(plan);
      } catch (error) {
        // Explicit catch: maps EmptyPantryError → 400 before the generic 500
        // path. Not using handleRouteError here because aiResponseSchema
        // parse failures inside the service must stay 500 (server-side AI
        // failure), not be re-mapped to 400 by handleRouteError's ZodError arm.
        if (error instanceof EmptyPantryError) {
          sendError(res, 400, error.message, ErrorCode.VALIDATION_ERROR);
          return;
        }
        logger.error(
          { err: toError(error) },
          "generate meal plan from pantry failed",
        );
        sendError(
          res,
          500,
          "Failed to generate meal plan",
          ErrorCode.INTERNAL_ERROR,
        );
      }
    },
  );

  // POST /api/meal-plan/save-generated — Batch-save a generated meal plan
  app.post(
    "/api/meal-plan/save-generated",
    requireAuth,
    mealPlanRateLimit,
    async (req: AuthenticatedRequest, res: Response): Promise<void> => {
      try {
        const mealSchema = z.object({
          mealType: z.enum(["breakfast", "lunch", "dinner", "snack"]),
          title: z.string().min(1).max(200),
          description: z.string().max(2000).optional(),
          servings: z.number().int().min(1).max(50),
          prepTimeMinutes: z.number().int().min(0).max(1440),
          cookTimeMinutes: z.number().int().min(0).max(1440),
          difficulty: z.string().max(50).optional(),
          ingredients: z
            .array(
              z.object({
                name: z.string().min(1).max(200),
                quantity: z.coerce.string().optional().nullable(),
                unit: z.string().max(50).optional().nullable(),
              }),
            )
            .max(200),
          instructions: z.array(z.string().max(2000)).max(100).optional(),
          dietTags: z.array(z.string().max(50)).max(20).optional(),
          // Bounded like every other nutrition boundary: an unbounded value
          // stringifies to "1e+21" and fails the numeric(10,2) insert.
          caloriesPerServing: z.number().min(0).max(NUTRITION_CAPS.calories),
          proteinPerServing: z.number().min(0).max(NUTRITION_CAPS.grams),
          carbsPerServing: z.number().min(0).max(NUTRITION_CAPS.grams),
          fatPerServing: z.number().min(0).max(NUTRITION_CAPS.grams),
          plannedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        });

        const schema = z.object({
          meals: z.array(mealSchema).min(1).max(50),
        });

        const parsed = schema.safeParse(req.body);
        if (!parsed.success) {
          sendError(
            res,
            400,
            formatZodError(parsed.error),
            ErrorCode.VALIDATION_ERROR,
          );
          return;
        }

        // Validate all dates
        for (const meal of parsed.data.meals) {
          if (!isValidCalendarDate(meal.plannedDate)) {
            sendError(
              res,
              400,
              `Invalid calendar date: ${meal.plannedDate}`,
              ErrorCode.VALIDATION_ERROR,
            );
            return;
          }
        }

        // With family planning on and at least one profile, a generated plan
        // is cooked for everyone: each item is a shared meal at the user's own
        // portion of 1. The recipe keeps the AI's yield.
        const features = await getPremiumFeatures(req);
        const family = await getFamilyContext(req.userId, features);
        const forFamily = family.active && family.profileCount > 0;

        // Create all recipes and plan items atomically
        const meals = parsed.data.meals.map((meal) => {
          const mealTypes = inferMealTypes(
            meal.title,
            meal.ingredients.map((i) => i.name),
          );

          return {
            recipe: {
              userId: req.userId,
              title: meal.title,
              description: meal.description ?? null,
              difficulty: meal.difficulty ?? null,
              servings: meal.servings,
              prepTimeMinutes: meal.prepTimeMinutes,
              cookTimeMinutes: meal.cookTimeMinutes,
              instructions: meal.instructions ?? undefined,
              dietTags: meal.dietTags ?? [],
              caloriesPerServing: String(meal.caloriesPerServing),
              proteinPerServing: String(meal.proteinPerServing),
              carbsPerServing: String(meal.carbsPerServing),
              fatPerServing: String(meal.fatPerServing),
              sourceType: "ai_suggestion" as const,
              mealTypes,
            },
            ingredients: meal.ingredients.map((ing, idx) => ({
              name: ing.name,
              quantity: ing.quantity ?? null,
              unit: ing.unit ?? null,
              displayOrder: idx,
            })),
            planItem: {
              userId: req.userId,
              plannedDate: meal.plannedDate,
              mealType: meal.mealType,
              servings: forFamily ? "1" : String(meal.servings),
              ...(forFamily ? { audience: "shared" as const } : {}),
            },
          };
        });

        const createdItems = await storage.createMealPlanFromSuggestions(meals);

        res.status(201).json({
          saved: createdItems.length,
          items: createdItems,
        });
      } catch (error) {
        handleRouteError(res, error, "save meal plan");
      }
    },
  );
}
