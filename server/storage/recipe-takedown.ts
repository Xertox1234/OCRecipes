import {
  and,
  asc,
  count,
  eq,
  inArray,
  isNotNull,
  isNull,
  lt,
} from "drizzle-orm";
import { communityRecipes, recipeReports } from "@shared/schema";
import type { RecipeReportReason } from "@shared/constants/recipe-report";
import { db } from "../db";
import {
  addToIndex,
  communityToSearchable,
  removeFromIndex,
} from "../lib/search-index";

// Acting on a reported recipe (docs/superpowers/specs/2026-12-22-recipe-takedown-design.md).
// Nothing here is scoped to a signed-in user: the caller is us, holding a signed
// review link for one recipe (server/lib/recipe-review-token.ts).

/** What the review page shows. Never the author or who reported. */
export interface RecipeForReview {
  id: number;
  title: string;
  description: string | null;
  imageUrl: string | null;
  ingredients: { name: string; quantity: string; unit: string }[];
  instructions: string[];
  isPublic: boolean | null;
  takenDownAt: Date | null;
  reports: { reason: RecipeReportReason; count: number }[];
}

export async function getRecipeForReview( // idor-safe: recipeId comes from a signed review token, never from the request itself
  recipeId: number,
): Promise<RecipeForReview | null> {
  const [[recipe], reports] = await Promise.all([
    db
      .select({
        id: communityRecipes.id,
        title: communityRecipes.title,
        description: communityRecipes.description,
        imageUrl: communityRecipes.imageUrl,
        ingredients: communityRecipes.ingredients,
        instructions: communityRecipes.instructions,
        isPublic: communityRecipes.isPublic,
        takenDownAt: communityRecipes.takenDownAt,
      })
      .from(communityRecipes)
      .where(eq(communityRecipes.id, recipeId)),
    db
      .select({ reason: recipeReports.reason, count: count() })
      .from(recipeReports)
      .where(eq(recipeReports.recipeId, recipeId))
      .groupBy(recipeReports.reason),
  ]);
  return recipe ? { ...recipe, reports } : null;
}

/**
 * Stop sharing a recipe. False, and nothing changes, when it is not shared:
 * deleted, already down, or kept private by its author.
 */
// prettier-ignore
export async function takeDownRecipe(recipeId: number): Promise<boolean> { // idor-safe: recipeId comes from a signed review token, never from the request itself
  const now = new Date();
  const [recipe] = await db
    .update(communityRecipes)
    .set({ isPublic: false, takenDownAt: now, updatedAt: now })
    .where(
      and(
        eq(communityRecipes.id, recipeId),
        eq(communityRecipes.isPublic, true),
      ),
    )
    .returning({ id: communityRecipes.id });
  if (!recipe) return false;
  removeFromIndex(`community:${recipe.id}`);
  return true;
}

/**
 * Share a taken-down recipe again, always, even if its author chose "private"
 * while it was down (the design's call). False, and nothing changes, when we
 * did not take it down: a recipe its author keeps private stays private.
 */
// prettier-ignore
export async function putBackRecipe(recipeId: number): Promise<boolean> { // idor-safe: recipeId comes from a signed review token, never from the request itself
  const [recipe] = await db
    .update(communityRecipes)
    .set({ isPublic: true, takenDownAt: null, updatedAt: new Date() })
    .where(
      and(
        eq(communityRecipes.id, recipeId),
        isNotNull(communityRecipes.takenDownAt),
      ),
    )
    .returning();
  if (!recipe) return false;
  addToIndex(communityToSearchable(recipe));
  return true;
}

export interface UnalertedRecipeReport {
  id: number;
  recipeId: number;
  title: string;
  reason: RecipeReportReason;
}

/** Reports made before `before` that no email has covered yet, oldest first. */
export async function getUnalertedRecipeReports(
  before: Date,
  limit: number,
): Promise<UnalertedRecipeReport[]> {
  return db
    .select({
      id: recipeReports.id,
      recipeId: recipeReports.recipeId,
      title: communityRecipes.title,
      reason: recipeReports.reason,
    })
    .from(recipeReports)
    .innerJoin(
      communityRecipes,
      eq(communityRecipes.id, recipeReports.recipeId),
    )
    .where(
      and(isNull(recipeReports.alertedAt), lt(recipeReports.createdAt, before)),
    )
    .orderBy(asc(recipeReports.createdAt), asc(recipeReports.id))
    .limit(limit);
}

/** Record that an email covering these reports was sent. */
export async function markRecipeReportsAlerted( // idor-safe: internal — ids come from our own rows, no user input
  reportIds: number[],
): Promise<void> {
  if (reportIds.length === 0) return;
  await db
    .update(recipeReports)
    .set({ alertedAt: new Date() })
    .where(
      and(
        inArray(recipeReports.id, reportIds),
        isNull(recipeReports.alertedAt),
      ),
    );
}
