import { z } from "zod";
import { ErrorCode } from "@shared/constants/error-codes";
import { isValidCalendarDate } from "../utils/date-validation";
import {
  boundedNumericStringField,
  nullableNumericStringField,
  numericStringField,
} from "./_schemas";
import { NUTRITION_CAPS } from "@shared/constants/nutrition";
import { MEAL_AUDIENCES } from "@shared/types/family";
import { isOurRecipeImageUrl } from "../services/recipe-image-rehost";

/** YYYY-MM-DD format guard for meal-plan dates. */
const MEAL_PLAN_DATE_FORMAT = /^\d{4}-\d{2}-\d{2}$/;

// Zod schemas for meal plan endpoints
export const createMealPlanRecipeSchema = z.object({
  title: z.string().min(3).max(200),
  description: z.string().max(2000).optional().nullable(),
  cuisine: z.string().max(100).optional().nullable(),
  difficulty: z.string().max(50).optional().nullable(),
  servings: z.number().int().min(1).max(50).optional(),
  prepTimeMinutes: z.number().int().min(0).max(1440).optional().nullable(),
  cookTimeMinutes: z.number().int().min(0).max(1440).optional().nullable(),
  // Privacy audit M1: a recipe photo may only point at our own storage, so the
  // phone never loads one from another host. Any other URL is stored as null.
  // The transform sits inside .optional() so an absent key stays absent.
  imageUrl: z
    .string()
    .url()
    .max(2000)
    .refine(
      (url) => /^https?:\/\//.test(url),
      "Only http:// or https:// URLs allowed",
    )
    .transform((url) => (isOurRecipeImageUrl(url) ? url : null))
    .optional()
    .nullable(),
  instructions: z.array(z.string().max(2000)).max(100).optional(),
  dietTags: z.array(z.string().max(50)).max(20).optional(),
  caloriesPerServing: boundedNumericStringField(NUTRITION_CAPS.calories, {
    nullable: true,
  }),
  proteinPerServing: boundedNumericStringField(NUTRITION_CAPS.grams, {
    nullable: true,
  }),
  carbsPerServing: boundedNumericStringField(NUTRITION_CAPS.grams, {
    nullable: true,
  }),
  fatPerServing: boundedNumericStringField(NUTRITION_CAPS.grams, {
    nullable: true,
  }),
  sourceType: z
    .enum(["user_created", "quick_entry", "ai_suggestion", "photo_import"])
    .optional()
    .default("user_created"),
  ingredients: z
    .array(
      z.object({
        name: z.string().min(1).max(200),
        quantity: nullableNumericStringField,
        unit: z.string().max(50).optional().nullable(),
        category: z.string().max(50).optional(),
      }),
    )
    .max(200)
    .optional(),
  sourceCommunityRecipeId: z.int32().positive().optional().nullable(),
});

export const addMealPlanItemSchema = z
  .object({
    recipeId: z.int32().positive().optional().nullable(),
    scannedItemId: z.int32().positive().optional().nullable(),
    // Copied into the user's own recipes together with the plan item.
    communityRecipeId: z.int32().positive().optional().nullable(),
    // Inline recipe: created together with the plan item in one transaction.
    recipe: createMealPlanRecipeSchema
      .omit({ sourceCommunityRecipeId: true })
      .optional(),
    plannedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    mealType: z.enum(["breakfast", "lunch", "dinner", "snack"]),
    servings: boundedNumericStringField(NUTRITION_CAPS.servings),
    audience: z.enum(MEAL_AUDIENCES).default("self"),
    familyProfileId: z.int32().positive().nullable().default(null),
  })
  .refine(
    // Same rule as `mealAudienceInputSchema`: a profile id exactly for `profile`.
    (value) =>
      (value.audience === "profile") === (value.familyProfileId !== null),
    {
      message:
        "familyProfileId is required for a profile audience and not allowed otherwise",
      path: ["familyProfileId"],
    },
  );

/**
 * PUT /api/meal-plan/items/:id/recipe: `recipeId`, `scannedItemId` or `recipe`
 * and nothing else (`communityRecipeId` is for adding only). Strict, so a
 * client that sends a date, servings or an audience is told the change keeps
 * those, instead of having them dropped in silence.
 */
export const changeMealPlanItemSourceSchema = z.strictObject({
  recipeId: z.int32().positive().optional().nullable(),
  scannedItemId: z.int32().positive().optional().nullable(),
  recipe: createMealPlanRecipeSchema
    .omit({ sourceCommunityRecipeId: true })
    .optional(),
});

/**
 * PATCH /api/meal-plan/items/:id/date. Strict: a move keeps the meal of the day,
 * servings and audience, so a client that sends one is told.
 */
export const moveMealPlanItemSchema = z.strictObject({
  plannedDate: z
    .string()
    .regex(MEAL_PLAN_DATE_FORMAT)
    .refine(isValidCalendarDate, "Invalid calendar date"),
});

/** Maximum span (inclusive of both endpoints) allowed for a meal-plan query. */
const MEAL_PLAN_MAX_RANGE_DAYS = 90;

/**
 * Validate a meal-plan date range (GET /api/meal-plan `start`/`end` params).
 *
 * Exported so the validator is unit-tested against the real implementation
 * instead of a tautological re-implementation in the test body. The route
 * handler maps a failure to `sendError(res, 400, error, code)` — `code` is
 * `undefined` for the missing/format case (no machine code, preserving the
 * original response shape) and `ErrorCode.VALIDATION_ERROR` for the calendar,
 * ordering, and range-length cases.
 */
export function validateMealPlanDateRange(
  start: string | undefined,
  end: string | undefined,
):
  | { valid: true; start: string; end: string }
  | { valid: false; error: string; code?: ErrorCode } {
  if (
    !start ||
    !end ||
    !MEAL_PLAN_DATE_FORMAT.test(start) ||
    !MEAL_PLAN_DATE_FORMAT.test(end)
  ) {
    return {
      valid: false,
      error: "start and end query parameters required (YYYY-MM-DD)",
    };
  }

  if (!isValidCalendarDate(start) || !isValidCalendarDate(end)) {
    return {
      valid: false,
      error: "Invalid calendar date",
      code: ErrorCode.VALIDATION_ERROR,
    };
  }

  if (start > end) {
    return {
      valid: false,
      error: "start must be on or before end",
      code: ErrorCode.VALIDATION_ERROR,
    };
  }

  const startMs = new Date(start + "T00:00:00Z").getTime();
  const endMs = new Date(end + "T00:00:00Z").getTime();
  const diffDays = (endMs - startMs) / (1000 * 60 * 60 * 24);
  if (diffDays > MEAL_PLAN_MAX_RANGE_DAYS) {
    return {
      valid: false,
      error: "Date range must not exceed 90 days",
      code: ErrorCode.VALIDATION_ERROR,
    };
  }

  return { valid: true, start, end };
}

/**
 * Query for GET /api/meal-plan/recipes. `q` is a title search: trimmed, at most
 * 100 characters, and an empty (or blank) `q` means no search.
 */
export const mealPlanRecipesQuerySchema = z.object({
  q: z
    .string()
    .trim()
    .max(100)
    .optional()
    .transform((q) => (q ? q : undefined)),
});
