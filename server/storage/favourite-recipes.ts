import { db } from "../db";
import { eq, and, or, inArray, sql, isNull } from "drizzle-orm";
import {
  favouriteRecipes,
  mealPlanRecipes,
  communityRecipes,
  type ResolvedFavouriteRecipe,
} from "@shared/schema";
import { TIER_FEATURES } from "@shared/types/premium";
import { toTotalTimeMinutes } from "@shared/lib/recipe-time";
import { fireAndForget } from "../lib/fire-and-forget";
import { isUniqueViolation } from "../lib/db-errors";
import { incrementRecipePopularity } from "./canonical-recipes";
import { holdUser } from "./helpers";
import { getEffectiveTierForUser } from "./subscription-status";

export async function toggleFavouriteRecipe(
  userId: string,
  recipeId: number,
  recipeType: "mealPlan" | "community",
): Promise<boolean | null> {
  const result = await db.transaction(async (tx) => {
    // Not for a community recipe: an account delete removes the user's own ones
    // before the users row, so holding that row first would deadlock with it.
    if (recipeType === "mealPlan") await holdUser(tx, userId);
    // Serialize concurrent toggles for the same user to prevent limit bypass.
    // hashtextextended returns a 64-bit bigint, eliminating the ~65k-user
    // birthday-collision risk of the 32-bit hashtext() form (L31).
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtextextended(${userId}, 0))`,
    );

    // Verify recipe exists and user has access — inside the locked tx so the
    // ownership/visibility check and the limited insert are atomic
    // (defense-in-depth alignment with the recompute-aggregate-under-lock
    // pattern; see docs/rules/database.md).
    if (recipeType === "mealPlan") {
      const [recipe] = await tx
        .select({ id: mealPlanRecipes.id })
        .from(mealPlanRecipes)
        .where(
          and(
            eq(mealPlanRecipes.id, recipeId),
            eq(mealPlanRecipes.userId, userId),
            isNull(mealPlanRecipes.deletedAt),
          ),
        )
        // FOR SHARE: a concurrent delete waits for this insert (and then its
        // junction cleanup removes it) or commits first and this finds nothing.
        // Without it the favourite could commit after the cleanup — an orphan.
        .for("share");
      if (!recipe) return false;
    } else {
      const [recipe] = await tx
        .select({ id: communityRecipes.id })
        .from(communityRecipes)
        .where(
          and(
            eq(communityRecipes.id, recipeId),
            or(
              eq(communityRecipes.isPublic, true),
              eq(communityRecipes.authorId, userId),
            ),
          ),
        )
        .for("share");
      if (!recipe) return false;
    }

    const [existing] = await tx
      .select({ id: favouriteRecipes.id })
      .from(favouriteRecipes)
      .where(
        and(
          eq(favouriteRecipes.userId, userId),
          eq(favouriteRecipes.recipeId, recipeId),
          eq(favouriteRecipes.recipeType, recipeType),
        ),
      );

    if (existing) {
      await tx
        .delete(favouriteRecipes)
        .where(eq(favouriteRecipes.id, existing.id));
      return false;
    }

    // `getEffectiveTierForUser` reads via `db` (pool connection), not `tx`. The
    // tier itself does not race with a toggle in practice, and routing tier
    // resolution through the canonical helper enforces the expired-premium
    // downgrade rule by construction.
    const [countResult, effectiveTier] = await Promise.all([
      tx
        .select({ count: sql<number>`count(*)::int` })
        .from(favouriteRecipes)
        .where(eq(favouriteRecipes.userId, userId)),
      getEffectiveTierForUser(userId),
    ]);
    const count = countResult[0]?.count ?? 0;
    const limit = TIER_FEATURES[effectiveTier].maxFavouriteRecipes;

    if (count >= limit) {
      return null;
    }

    try {
      await tx
        .insert(favouriteRecipes)
        .values({ userId, recipeId, recipeType });
      return true;
    } catch (err: unknown) {
      if (isUniqueViolation(err)) {
        await tx
          .delete(favouriteRecipes)
          .where(
            and(
              eq(favouriteRecipes.userId, userId),
              eq(favouriteRecipes.recipeId, recipeId),
              eq(favouriteRecipes.recipeType, recipeType),
            ),
          );
        return false;
      }
      throw err;
    }
  });

  if (result === true && recipeType === "community") {
    fireAndForget(
      "favourite recipe popularity increment",
      incrementRecipePopularity(recipeId, "favorite", userId),
    );
  }
  return result;
}

export async function getUserFavouriteRecipeIds(
  userId: string,
): Promise<{ recipeId: number; recipeType: string }[]> {
  return db
    .select({
      recipeId: favouriteRecipes.recipeId,
      recipeType: favouriteRecipes.recipeType,
    })
    .from(favouriteRecipes)
    .where(eq(favouriteRecipes.userId, userId));
}

export async function isRecipeFavourited(
  userId: string,
  recipeId: number,
  recipeType: "mealPlan" | "community",
): Promise<boolean> {
  const [row] = await db
    .select({ id: favouriteRecipes.id })
    .from(favouriteRecipes)
    .where(
      and(
        eq(favouriteRecipes.userId, userId),
        eq(favouriteRecipes.recipeId, recipeId),
        eq(favouriteRecipes.recipeType, recipeType),
      ),
    );
  return !!row;
}

export async function getFavouriteRecipeCount(userId: string): Promise<number> {
  const result = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(favouriteRecipes)
    .where(eq(favouriteRecipes.userId, userId));
  return result[0]?.count ?? 0;
}

export async function getResolvedFavouriteRecipes(
  userId: string,
  limit = 50,
): Promise<ResolvedFavouriteRecipe[]> {
  const rows = await db
    .select()
    .from(favouriteRecipes)
    .where(eq(favouriteRecipes.userId, userId))
    .orderBy(sql`${favouriteRecipes.createdAt} DESC`)
    .limit(limit);

  if (rows.length === 0) return [];

  const mealPlanIds: number[] = [];
  const communityIds: number[] = [];
  for (const row of rows) {
    if (row.recipeType === "mealPlan") mealPlanIds.push(row.recipeId);
    else if (row.recipeType === "community") communityIds.push(row.recipeId);
  }

  const [mealPlanRows, communityRows] = await Promise.all([
    mealPlanIds.length
      ? db
          .select({
            id: mealPlanRecipes.id,
            title: mealPlanRecipes.title,
            description: mealPlanRecipes.description,
            imageUrl: mealPlanRecipes.imageUrl,
            servings: mealPlanRecipes.servings,
            difficulty: mealPlanRecipes.difficulty,
            allergens: mealPlanRecipes.allergens,
            dietTags: mealPlanRecipes.dietTags,
            dietConflicts: mealPlanRecipes.dietConflicts,
            spiceLevel: mealPlanRecipes.spiceLevel,
            prepTimeMinutes: mealPlanRecipes.prepTimeMinutes,
            cookTimeMinutes: mealPlanRecipes.cookTimeMinutes,
          })
          .from(mealPlanRecipes)
          .where(
            and(
              inArray(mealPlanRecipes.id, mealPlanIds),
              eq(mealPlanRecipes.userId, userId),
              isNull(mealPlanRecipes.deletedAt),
            ),
          )
      : [],
    communityIds.length
      ? db
          .select({
            id: communityRecipes.id,
            authorId: communityRecipes.authorId,
            isPublic: communityRecipes.isPublic,
            title: communityRecipes.title,
            description: communityRecipes.description,
            imageUrl: communityRecipes.imageUrl,
            servings: communityRecipes.servings,
            difficulty: communityRecipes.difficulty,
            allergens: communityRecipes.allergens,
            dietTags: communityRecipes.dietTags,
            dietConflicts: communityRecipes.dietConflicts,
            spiceLevel: communityRecipes.spiceLevel,
            timeEstimate: communityRecipes.timeEstimate,
            isCanonical: communityRecipes.isCanonical,
          })
          .from(communityRecipes)
          // Fetch by ID first so hidden-but-existing recipes are not mistaken
          // for orphans and deleted from the user's favourites.
          .where(inArray(communityRecipes.id, communityIds))
      : [],
  ]);

  const mealPlanMap = new Map(mealPlanRows.map((r) => [r.id, r]));
  const communityMap = new Map(communityRows.map((r) => [r.id, r]));

  const resolved: ResolvedFavouriteRecipe[] = [];
  const orphanIds: number[] = [];

  for (const row of rows) {
    if (row.recipeType === "mealPlan") {
      const recipe = mealPlanMap.get(row.recipeId);
      if (recipe) {
        resolved.push({
          recipeId: recipe.id,
          recipeType: "mealPlan",
          title: recipe.title,
          description: recipe.description ?? null,
          imageUrl: recipe.imageUrl ?? null,
          servings: recipe.servings ?? null,
          difficulty: recipe.difficulty ?? null,
          favouritedAt: row.createdAt.toISOString(),
          allergens: recipe.allergens,
          dietTags: recipe.dietTags ?? [],
          dietConflicts: recipe.dietConflicts ?? null,
          spiceLevel: recipe.spiceLevel ?? null,
          totalTimeMinutes: toTotalTimeMinutes(recipe),
          isCanonical: false,
        });
      } else orphanIds.push(row.id);
    } else if (row.recipeType === "community") {
      const recipe = communityMap.get(row.recipeId);
      if (recipe) {
        if (recipe.isPublic || recipe.authorId === userId) {
          resolved.push({
            recipeId: recipe.id,
            recipeType: "community",
            title: recipe.title,
            description: recipe.description ?? null,
            imageUrl: recipe.imageUrl ?? null,
            servings: recipe.servings ?? null,
            difficulty: recipe.difficulty ?? null,
            favouritedAt: row.createdAt.toISOString(),
            allergens: recipe.allergens,
            dietTags: recipe.dietTags ?? [],
            dietConflicts: recipe.dietConflicts ?? null,
            spiceLevel: recipe.spiceLevel ?? null,
            totalTimeMinutes: toTotalTimeMinutes(recipe),
            isCanonical: recipe.isCanonical,
          });
        }
      } else orphanIds.push(row.id);
    }
  }

  if (orphanIds.length) {
    fireAndForget(
      "favourite-recipe-orphan-cleanup",
      db
        .delete(favouriteRecipes)
        .where(inArray(favouriteRecipes.id, orphanIds)),
    );
  }

  return resolved;
}
