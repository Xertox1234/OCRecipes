import { aiChat } from "../lib/ai-client";
import { sentWithProfile } from "../lib/ai-sent-kinds";
import { z } from "zod";
import type { AiSentKind } from "@shared/lib/ai-sends";
import type { PantryItem, UserProfile } from "@shared/schema";
import { OPENAI_TIMEOUT_HEAVY_MS } from "../lib/openai";
import { sanitizeUserInput, SYSTEM_PROMPT_BOUNDARY } from "../lib/ai-safety";
import { buildDietaryContext } from "../lib/dietary-context";
import { createServiceLogger, toError } from "../lib/logger";
import type { PremiumFeatures } from "@shared/types/premium";
import { storage } from "../storage";
import { getFamilyContext } from "./family-context";

const log = createServiceLogger("pantry-meal-plan");

/**
 * Thrown by `buildPantryMealPlanForUser` when the user has no pantry items.
 * The route layer maps this to a 400 response.
 */
export class EmptyPantryError extends Error {
  constructor() {
    super("No pantry items available. Add items to your pantry first.");
    this.name = "EmptyPantryError";
  }
}

// Default daily nutrition targets used when the user has not set goals.
const DEFAULT_DAILY_TARGETS = {
  calories: 2000,
  protein: 150,
  carbs: 250,
  fat: 67,
} as const;

// Default household size used when the user profile has none set.
const DEFAULT_HOUSEHOLD_SIZE = 1;

// ============================================================================
// TYPES
// ============================================================================

export interface PantryMealPlanInput {
  pantryItems: PantryItem[];
  userProfile: UserProfile | null;
  dailyTargets: {
    calories: number;
    protein: number;
    carbs: number;
    fat: number;
  };
  days: number;
  householdSize: number;
}

export interface GeneratedMeal {
  mealType: "breakfast" | "lunch" | "dinner" | "snack";
  title: string;
  description: string;
  servings: number;
  prepTimeMinutes: number;
  cookTimeMinutes: number;
  difficulty: "Easy" | "Medium" | "Hard";
  ingredients: { name: string; quantity: string; unit: string }[];
  instructions: string[];
  dietTags: string[];
  caloriesPerServing: number;
  proteinPerServing: number;
  carbsPerServing: number;
  fatPerServing: number;
}

export interface GeneratedDay {
  dayNumber: number;
  meals: GeneratedMeal[];
}

export interface GeneratedMealPlan {
  days: GeneratedDay[];
}

// ============================================================================
// ZOD SCHEMAS
// ============================================================================

// Gemini (the Vertex backup) capitalises these differently ("Breakfast",
// "easy"); normalise the case, still reject unknown values.
const caseless = (fix: (s: string) => string) => (v: unknown) =>
  typeof v === "string" ? fix(v.trim()) : v;

const generatedMealSchema = z.object({
  mealType: z.preprocess(
    caseless((s) => s.toLowerCase()),
    z.enum(["breakfast", "lunch", "dinner", "snack"]),
  ),
  title: z.string().min(1).max(200),
  description: z.string().min(1).max(500),
  servings: z.number().int().min(1).max(20),
  prepTimeMinutes: z.number().int().min(0).max(1440),
  cookTimeMinutes: z.number().int().min(0).max(1440),
  difficulty: z.preprocess(
    caseless((s) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase()),
    z.enum(["Easy", "Medium", "Hard"]),
  ),
  ingredients: z.array(
    z.object({
      name: z.string().min(1),
      quantity: z.coerce.string(),
      unit: z.coerce.string(),
    }),
  ),
  instructions: z
    .union([z.string(), z.array(z.string())])
    .transform((val): string[] =>
      Array.isArray(val)
        ? val.filter((s) => s.length > 0)
        : val
            .split("\n")
            .map((s) => s.trim())
            .filter((s) => s.length > 0),
    ),
  dietTags: z.array(z.string()).default([]),
  caloriesPerServing: z.number().min(0),
  proteinPerServing: z.number().min(0),
  carbsPerServing: z.number().min(0),
  fatPerServing: z.number().min(0),
});

const generatedDaySchema = z.object({
  dayNumber: z.number().int().min(1),
  meals: z.array(generatedMealSchema).min(1),
});

const aiResponseSchema = z.object({
  days: z.array(generatedDaySchema).min(1),
});

export { generatedMealSchema, aiResponseSchema };

// ============================================================================
// HELPERS
// ============================================================================

/**
 * Format pantry items for the AI prompt, prioritizing items expiring soonest.
 */
function formatPantryItems(items: PantryItem[]): string {
  const now = new Date();

  // Sort by expiration: soonest-expiring first, then items without expiry
  const sorted = [...items].sort((a, b) => {
    if (!a.expiresAt && !b.expiresAt) return 0;
    if (!a.expiresAt) return 1;
    if (!b.expiresAt) return -1;
    return new Date(a.expiresAt).getTime() - new Date(b.expiresAt).getTime();
  });

  return sorted
    .map((item) => {
      const parts = [`- ${sanitizeUserInput(item.name)}`];
      if (item.quantity) {
        const quantity = Number(item.quantity);
        if (Number.isFinite(quantity)) parts[0] += `: ${quantity}`;
      }
      if (item.unit) parts[0] += ` ${sanitizeUserInput(item.unit)}`;
      if (item.category && item.category !== "other") {
        parts[0] += ` (${sanitizeUserInput(item.category)})`;
      }
      if (item.expiresAt) {
        const daysLeft = Math.ceil(
          (new Date(item.expiresAt).getTime() - now.getTime()) /
            (1000 * 60 * 60 * 24),
        );
        if (daysLeft <= 3) {
          parts[0] += ` ⚠️ EXPIRES IN ${daysLeft} DAY${daysLeft !== 1 ? "S" : ""}`;
        } else if (daysLeft <= 7) {
          parts[0] += ` (expires in ${daysLeft} days)`;
        }
      }
      return parts[0];
    })
    .join("\n");
}

// ============================================================================
// MAIN FUNCTION
// ============================================================================

/**
 * Generate a multi-day meal plan based on the user's pantry items and dietary
 * profile. Uses GPT-4o to create practical recipes that maximize usage of
 * available ingredients, prioritizing items that are expiring soon.
 */
export async function generateMealPlanFromPantry(
  input: PantryMealPlanInput,
): Promise<GeneratedMealPlan> {
  if (input.pantryItems.length === 0) {
    throw new Error("No pantry items available to generate a meal plan");
  }

  const dietaryContext = buildDietaryContext(input.userProfile);
  const pantryList = formatPantryItems(input.pantryItems);

  const systemPrompt = `You are a professional meal planner and chef. Generate a practical multi-day meal plan using ONLY the ingredients the user has in their pantry. You may assume basic pantry staples are available (salt, pepper, oil, water, common spices). Prioritize ingredients that are expiring soon.
ALLERGY SAFETY: If the user has listed allergens, NEVER suggest meals containing those allergens. Allergies are safety-critical — treat them as absolute exclusions.
Return JSON only.

${SYSTEM_PROMPT_BOUNDARY}`;

  const userPrompt = `Generate a ${input.days}-day meal plan using my pantry ingredients.

PANTRY INVENTORY:
${pantryList}

DAILY NUTRITION TARGETS (per person):
- Calories: ${input.dailyTargets.calories} cal
- Protein: ${input.dailyTargets.protein}g
- Carbs: ${input.dailyTargets.carbs}g
- Fat: ${input.dailyTargets.fat}g

HOUSEHOLD SIZE: ${input.householdSize} ${input.householdSize === 1 ? "person" : "people"}

${dietaryContext ? `DIETARY REQUIREMENTS:\n${dietaryContext}\n` : ""}
RULES:
1. Each day should have breakfast, lunch, and dinner. Add snacks only if they fit the calorie budget.
2. Use as many pantry items as possible — minimize waste.
3. Prioritize items marked as expiring soon.
4. Set servings to match the household size (${input.householdSize}).
5. Nutrition values should be PER SERVING.
6. Include clear, step-by-step cooking instructions.
7. Keep meals practical and realistic for home cooking.
8. Vary meals across days — avoid repeating the same dish.

Respond with JSON: { "days": [{ "dayNumber": 1, "meals": [...] }, ...] }

Each meal needs: mealType, title, description, servings, prepTimeMinutes, cookTimeMinutes, difficulty, ingredients (name, quantity, unit), instructions, dietTags, caloriesPerServing, proteinPerServing, carbsPerServing, fatPerServing.`;

  let response;
  try {
    response = await aiChat(
      "pantry-meal-plan",
      {
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
        response_format: { type: "json_object" },
        temperature: 0.7,
        max_completion_tokens: 8000,
      },
      {
        timeout: OPENAI_TIMEOUT_HEAVY_MS,
        logged: {
          sent: [
            ...new Set<AiSentKind>([
              ...sentWithProfile("pantry-meal-plan", input.userProfile),
              // The household size is always in the prompt.
              "cooking_habits",
            ]),
          ],
        },
      },
    );
  } catch (error) {
    log.error({ err: toError(error) }, "pantry meal plan generation API error");
    throw new Error("Failed to generate meal plan. Please try again.");
  }

  const content = response.choices[0]?.message?.content;
  if (!content) {
    throw new Error("No response from AI");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    throw new Error("AI returned invalid JSON response");
  }

  // safeParse, not parse: a ZodError would be mapped to a 400 client
  // validation error by handleRouteError, but a schema miss is a model fault.
  const result = aiResponseSchema.safeParse(parsed);
  if (!result.success) {
    log.warn(
      { zodErrors: result.error.flatten() },
      "pantry meal plan AI output failed schema validation",
    );
    throw new Error("AI returned an invalid meal plan. Please try again.");
  }
  return result.data;
}

// ============================================================================
// ORCHESTRATION
// ============================================================================

/**
 * Gather a user's pantry items, dietary profile, and nutrition goals, then
 * generate a meal plan. This is the service boundary for the
 * `POST /api/meal-plan/generate-from-pantry` route — the route only validates
 * input and maps errors to responses.
 *
 * Throws `EmptyPantryError` when the user has no pantry items (route → 400).
 */
export async function buildPantryMealPlanForUser(
  userId: string,
  days: number,
  features: PremiumFeatures,
): Promise<GeneratedMealPlan> {
  const pantryItems = await storage.getPantryItems(userId);
  if (pantryItems.length === 0) {
    throw new EmptyPantryError();
  }

  const [userProfile, user] = await Promise.all([
    storage.getUserProfile(userId),
    storage.getUser(userId),
  ]);

  const dailyTargets = {
    calories: user?.dailyCalorieGoal ?? DEFAULT_DAILY_TARGETS.calories,
    protein: user?.dailyProteinGoal ?? DEFAULT_DAILY_TARGETS.protein,
    carbs: user?.dailyCarbsGoal ?? DEFAULT_DAILY_TARGETS.carbs,
    fat: user?.dailyFatGoal ?? DEFAULT_DAILY_TARGETS.fat,
  };

  // With family planning on and at least one profile, the headcount is the
  // user plus their profiles. Only this number reaches the prompt — never a
  // profile's name, note or allergies.
  const family = await getFamilyContext(userId, features);
  const householdSize =
    family.active && family.profileCount > 0
      ? 1 + family.profileCount
      : (userProfile?.householdSize ?? DEFAULT_HOUSEHOLD_SIZE);

  return generateMealPlanFromPantry({
    pantryItems,
    userProfile: userProfile ?? null,
    dailyTargets,
    days,
    householdSize,
  });
}
