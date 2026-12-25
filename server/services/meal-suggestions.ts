import { aiChat } from "../lib/ai-client";
import { sentWithProfile } from "../lib/ai-sent-kinds";
import crypto from "crypto";
import { z } from "zod";
import type { UserProfile } from "@shared/schema";
import type { MealSuggestion } from "@shared/types/meal-suggestions";
import { OPENAI_TIMEOUT_HEAVY_MS } from "../lib/openai";
import { SYSTEM_PROMPT_BOUNDARY, sanitizeUserInput } from "../lib/ai-safety";
import {
  buildDietaryContext,
  hasWheatOrGlutenAllergy,
  HIDDEN_ALLERGEN_SOURCES_NOTE,
} from "../lib/dietary-context";
import { buildDismissalContext } from "../lib/dismissal-context";
import { buildMacroGapEmphasis } from "../lib/macro-gap-context";
import type { MacroTargets } from "../lib/macro-gap-context";
import { createServiceLogger, toError } from "../lib/logger";

const log = createServiceLogger("meal-suggestions");

// Zod schema for validating AI response
const ingredientSchema = z.object({
  name: z.string().min(1),
  quantity: z.coerce.string().optional(),
  unit: z.string().optional(),
});

// The model works figures out from ingredient amounts (#2423), which can give
// decimals on a small portion (7.5 g fat). Round them rather than reject the
// whole reply: an error here reached the user as "invalid meal suggestions".
const wholeAmount = z.number().min(0).transform(Math.round);

const mealSuggestionSchema = z.object({
  title: z.string().min(1).max(200),
  description: z.string().min(1).max(500),
  reasoning: z.string().min(1).max(500),
  calories: wholeAmount,
  protein: wholeAmount,
  carbs: wholeAmount,
  fat: wholeAmount,
  prepTimeMinutes: z.number().int().min(0),
  difficulty: z.enum(["Easy", "Medium", "Hard"]),
  ingredients: z.array(ingredientSchema).min(1),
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
});

const aiResponseSchema = z.object({
  // We ask for 3; on a tight budget the model sometimes returns fewer. 1-2
  // usable suggestions beat an error, and extras are trimmed to 3.
  suggestions: z
    .array(mealSuggestionSchema)
    .min(1)
    .transform((s) => s.slice(0, 3)),
});

export { mealSuggestionSchema, aiResponseSchema };

export interface MealSuggestionInput {
  userId: string;
  date: string;
  mealType: string;
  userProfile: UserProfile | null;
  dailyTargets: MacroTargets;
  existingMeals: { title: string; calories: number; mealType: string }[];
  remainingBudget: MacroTargets;
  dismissedRecipeTitles?: string[];
}

export { buildDietaryContext };

/**
 * Build a deterministic cache key for meal suggestion requests.
 *
 * dismissedHash is required (not optional with a default) to ensure TypeScript
 * enforces that every call site computes and passes it explicitly. If it were
 * optional with `= ""`, a caller that forgot to pass it would silently share a
 * cache entry with a caller that has no dismissals — allowing dismissed titles
 * to re-appear from a cached suggestion.
 */
export function buildSuggestionCacheKey(
  userId: string,
  date: string,
  mealType: string,
  profileHash: string,
  planHash: string,
  dismissedHash: string,
  budgetHash: string,
): string {
  const raw = `${userId}:${date}:${mealType}:${profileHash}:${planHash}:${dismissedHash}:${budgetHash}`;
  return crypto.createHash("sha256").update(raw).digest("hex");
}

/**
 * The remaining-budget part of the cache key. Suggestions are sized to what is
 * left of the day, so logging food or changing goals must miss the cache.
 * Bucketed (calories to 50, macros to 5 g) so a small snack doesn't spend a
 * fresh AI call.
 */
export function buildBudgetHash(remaining: {
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
}): string {
  const bucket = (v: number, step: number) => Math.round(v / step) * step;
  return [
    bucket(remaining.calories, 50),
    bucket(remaining.protein, 5),
    bucket(remaining.carbs, 5),
    bucket(remaining.fat, 5),
  ].join(":");
}

/** Below this many remaining calories the prompt asks for light options. */
const LIGHT_OPTION_CALORIES = 150;

/**
 * Generate 3 meal suggestions using OpenAI GPT-4o.
 */
export async function generateMealSuggestions(
  input: MealSuggestionInput,
): Promise<MealSuggestion[]> {
  const dietaryContext = buildDietaryContext(input.userProfile);
  const dismissalContext = buildDismissalContext(
    input.dismissedRecipeTitles ?? [],
  );

  const gapEmphasis = buildMacroGapEmphasis(
    input.dailyTargets,
    input.remainingBudget,
  );

  // The route floors the remaining budget at 0, so a user at or over their
  // calorie target arrives here as "0 cal". With no guidance the model
  // answered that with an empty list (measured 2026-12-19), which fails the
  // schema. Owner ruling 2026-12-19: such a user still gets light options.
  const lightOptionsNote =
    input.remainingBudget.calories < LIGHT_OPTION_CALORIES
      ? `LIGHT OPTIONS: The user has already reached, or nearly reached, today's calorie target. Still suggest 3 light ${input.mealType} options of roughly ${LIGHT_OPTION_CALORIES} calories or less each, and say in each reasoning that the day's target is already met so this is a light choice. Never return an empty list, and do not tell the user to skip eating.`
      : "";

  // A suggestion sized exactly to the budget is almost always the budget
  // copied (run 50677808639: 600/45/80/20 on a 600 cal budget). Light options
  // already set their own size against a budget near 0, so they skip this.
  const underBudgetNote = lightOptionsNote
    ? ""
    : " Even the largest suggestion should come in under the remaining budget, leaving some room.";

  const existingMealsSummary =
    input.existingMeals.length > 0
      ? input.existingMeals
          // A title can be a product name from an external barcode database.
          .map(
            (m) =>
              `- ${m.mealType}: ${sanitizeUserInput(m.title)} (${m.calories} cal)`,
          )
          .join("\n")
      : "No meals planned yet today.";

  // Sent only to users with a wheat or gluten allergy. Sent to everyone, it
  // made the model write tamari for users with no such allergy.
  const hiddenGlutenNote = hasWheatOrGlutenAllergy(input.userProfile)
    ? `${HIDDEN_ALLERGEN_SOURCES_NOTE}\n`
    : "";

  const systemPrompt = `You are a professional nutritionist and meal planner. Generate exactly 3 meal suggestions that are practical, balanced, and tailored to the user's needs.
Be encouraging and practical. Suggest meals that feel achievable, not aspirational.
ALLERGY SAFETY: If the user has listed allergens, NEVER suggest meals containing those allergens. Allergies are safety-critical — treat them as absolute exclusions.
${hiddenGlutenNote}Never recommend extreme calorie restriction or any advice that could promote disordered eating.
Return JSON only.

${SYSTEM_PROMPT_BOUNDARY}`;

  const userPrompt = `Generate 3 ${input.mealType} suggestions for ${input.date}.

DAILY TARGETS: ${input.dailyTargets.calories} cal, ${input.dailyTargets.protein}g protein, ${input.dailyTargets.carbs}g carbs, ${input.dailyTargets.fat}g fat

REMAINING BUDGET: ${input.remainingBudget.calories} cal, ${input.remainingBudget.protein}g protein, ${input.remainingBudget.carbs}g carbs, ${input.remainingBudget.fat}g fat

${lightOptionsNote ? lightOptionsNote + "\n\n" : ""}${gapEmphasis ? gapEmphasis + "\n\n" : ""}ALREADY PLANNED TODAY:
${existingMealsSummary}

${dismissalContext ? dismissalContext + "\n\n" : ""}${dietaryContext ? `DIETARY REQUIREMENTS:\n${dietaryContext}` : ""}

Each suggestion needs, in this order: title, description, ingredients (name, quantity, unit), calories, protein, carbs, fat, reasoning (why this fits), prepTimeMinutes, difficulty (Easy/Medium/Hard), instructions, dietTags.

MACROS: Work out each suggestion's calories, protein, carbs and fat from its own ingredients and quantities, and never copy the remaining budget as a suggestion's figures. Claim only the protein the listed ingredients supply; if a meal needs more, add a protein-rich ingredient rather than raising the number. Make the three suggestions different sizes, so their figures differ from each other.${underBudgetNote}

Respond with JSON: { "suggestions": [...] }`;

  let response;
  try {
    response = await aiChat(
      "meal-suggestions",
      {
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
        response_format: { type: "json_object" },
        temperature: 0.5,
        max_completion_tokens: 3000,
      },
      {
        timeout: OPENAI_TIMEOUT_HEAVY_MS,
        logged: {
          sent: sentWithProfile("meal-suggestions", input.userProfile),
        },
      },
    );
  } catch (error) {
    log.error({ err: toError(error) }, "meal suggestions API error");
    throw new Error("Failed to generate meal suggestions. Please try again.");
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
      "meal suggestions AI output failed schema validation",
    );
    throw new Error("AI returned invalid meal suggestions. Please try again.");
  }
  return result.data.suggestions;
}
