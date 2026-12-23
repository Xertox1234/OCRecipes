import {
  type CommunityRecipe,
  type InsertCommunityRecipe,
  communityRecipes,
  recipeGenerationLog,
  cookbookRecipes,
  favouriteRecipes,
  savedItems,
  recipeDismissals,
  chatMessages,
} from "@shared/schema";
import { db } from "../db";
import {
  eq,
  desc,
  and,
  gte,
  lt,
  sql,
  or,
  ilike,
  inArray,
  isNull,
  isNotNull,
} from "drizzle-orm";
import { escapeLike } from "./helpers";
import { quotaDayBounds } from "./quota-day";
import {
  addToIndex,
  removeFromIndex,
  communityToSearchable,
  type SearchIndexableCommunityRecipe,
} from "../lib/search-index";
import { deriveRecipeAllergens } from "@shared/constants/allergens";
import { deriveRecipeDietConflicts } from "@shared/constants/diet-conflicts";
import { deleteImagesIfUnreferenced } from "./account-images";
import { fireAndForget } from "../lib/fire-and-forget";
import { normalizeRecipeFields } from "../lib/recipe-normalization";

// ============================================================================
// COMMUNITY RECIPES
// ============================================================================

export async function getCommunityRecipes(
  barcode: string | null,
  normalizedProductName: string,
): Promise<CommunityRecipe[]> {
  // Try exact barcode match first, then fall back to fuzzy name match
  const conditions = [eq(communityRecipes.isPublic, true)];

  if (barcode) {
    // With barcode: match by barcode OR similar product name
    conditions.push(
      or(
        eq(communityRecipes.barcode, barcode),
        ilike(
          communityRecipes.normalizedProductName,
          `%${escapeLike(normalizedProductName)}%`,
        ),
      )!,
    );
  } else {
    // Without barcode: fuzzy match on product name only
    conditions.push(
      ilike(
        communityRecipes.normalizedProductName,
        `%${escapeLike(normalizedProductName)}%`,
      ),
    );
  }

  return db
    .select()
    .from(communityRecipes)
    .where(and(...conditions))
    .orderBy(desc(communityRecipes.createdAt))
    .limit(10);
}

export async function createCommunityRecipe(
  data: Omit<InsertCommunityRecipe, "id" | "createdAt" | "updatedAt">,
): Promise<CommunityRecipe> {
  // Derive the `allergens` and `dietConflicts` caches from the JSONB
  // ingredient names so new recipes are searchable by the "Safe for me"
  // filter and show their diet icons without a backfill.
  const names = (data.ingredients ?? []).map((i) => i.name);
  const allergens = deriveRecipeAllergens(names);
  const dietConflicts = deriveRecipeDietConflicts(names);
  const [recipe] = await db
    .insert(communityRecipes)
    .values({ ...data, allergens, dietConflicts })
    .returning();
  if (recipe.isPublic) {
    addToIndex(communityToSearchable(recipe));
  }
  return recipe;
}

/**
 * Atomically checks the daily generation limit and creates a recipe + log entry.
 * Prevents TOCTOU race where concurrent requests both pass the limit check.
 * Returns the created recipe, or null if the daily limit has been reached.
 */
export async function createRecipeWithLimitCheck(
  userId: string,
  dailyLimit: number,
  data: Omit<InsertCommunityRecipe, "id" | "createdAt" | "updatedAt">,
): Promise<CommunityRecipe | null> {
  const normalized = normalizeRecipeFields({
    title: data.title,
    description: data.description,
    difficulty: data.difficulty,
    instructions: data.instructions,
    ingredients: data.ingredients,
  });

  const normalizedData: Omit<
    InsertCommunityRecipe,
    "id" | "createdAt" | "updatedAt"
  > = {
    ...data,
    title: normalized.title ?? data.title,
    description: normalized.description,
    // normalizeDifficulty maps only a fixed vocabulary (Easy/Medium/Hard +
    // synonyms) and returns null for anything else — fall back to the raw
    // value so an unmapped difficulty (legacy chat metadata, a remix's
    // carried-forward value) is preserved verbatim instead of silently
    // discarded, matching the title fallback above and the
    // instructions/ingredients fallbacks below.
    difficulty: normalized.difficulty ?? data.difficulty,
    instructions: normalized.instructions ?? data.instructions,
    // communityRecipes.ingredients is a non-nullable JSONB string column with
    // no format constraint — normalizeIngredient's output (never null; see
    // server/lib/recipe-normalization.ts) is already valid here as-is. No
    // decimal-specific coercion is needed, unlike createMealPlanRecipe
    // (Task 4), which writes the nullable DECIMAL recipeIngredients.quantity.
    ingredients: normalized.ingredients ?? data.ingredients,
  };

  const recipe = await db.transaction(async (tx) => {
    // Check daily limit inside transaction
    const { startOfDay, endOfDay } = await quotaDayBounds(tx, userId);
    const result = await tx
      .select({ count: sql<number>`count(*)` })
      .from(recipeGenerationLog)
      .where(
        and(
          eq(recipeGenerationLog.userId, userId),
          eq(recipeGenerationLog.kind, "recipe"),
          gte(recipeGenerationLog.generatedAt, startOfDay),
          lt(recipeGenerationLog.generatedAt, endOfDay),
        ),
      );

    const generationsToday = Number(result[0]?.count ?? 0);
    if (generationsToday >= dailyLimit) {
      return null;
    }

    // Create recipe — callers must supply pre-computed mealTypes (storage-layer
    // purity). `allergens` is derived inline from ingredient names via the
    // pure `deriveRecipeAllergens` shared function (no service deps), and
    // `dietConflicts` the same way via `deriveRecipeDietConflicts`.
    const names = (normalizedData.ingredients ?? []).map((i) => i.name);
    const allergens = deriveRecipeAllergens(names);
    const dietConflicts = deriveRecipeDietConflicts(names);
    const [created] = await tx
      .insert(communityRecipes)
      .values({ ...normalizedData, allergens, dietConflicts })
      .returning();

    // Log the generation
    await tx.insert(recipeGenerationLog).values({
      userId,
      recipeId: created.id,
    });

    return created;
  });

  // Update search index after transaction commits
  if (recipe?.isPublic) {
    addToIndex(communityToSearchable(recipe));
  }

  return recipe;
}

/**
 * Share or unshare the author's own recipe. "taken_down" when we took it down
 * after a report: sharing is refused inside the update itself, so a request
 * racing the takedown can't get past it. Undefined when it is not theirs.
 */
export async function updateRecipePublicStatus(
  recipeId: number,
  authorId: string,
  isPublic: boolean,
): Promise<CommunityRecipe | "taken_down" | undefined> {
  const own = and(
    eq(communityRecipes.id, recipeId),
    eq(communityRecipes.authorId, authorId),
  );
  const [recipe] = await db
    .update(communityRecipes)
    .set({ isPublic, updatedAt: new Date() })
    .where(isPublic ? and(own, isNull(communityRecipes.takenDownAt)) : own)
    .returning();
  if (recipe) {
    if (recipe.isPublic) {
      addToIndex(communityToSearchable(recipe));
      // A takedown may have committed, and left search, since the update above.
      const [shared] = await db
        .select({ id: communityRecipes.id })
        .from(communityRecipes)
        .where(and(own, eq(communityRecipes.isPublic, true)));
      if (!shared) removeFromIndex(`community:${recipe.id}`);
    } else {
      removeFromIndex(`community:${recipe.id}`);
    }
    return recipe;
  }
  // Nothing changed: tell the author why, and everyone else only "not found".
  const [down] = await db
    .select({ id: communityRecipes.id })
    .from(communityRecipes)
    .where(and(own, isNotNull(communityRecipes.takenDownAt)));
  return down ? "taken_down" : undefined;
}

export async function updateCommunityRecipeImageUrl( // idor-safe: internal background patcher — recipeId from DB result, no user input
  recipeId: number,
  imageUrl: string,
): Promise<void> {
  const [existing] = await db
    .select({ imageUrl: communityRecipes.imageUrl })
    .from(communityRecipes)
    .where(eq(communityRecipes.id, recipeId));
  await db
    .update(communityRecipes)
    .set({ imageUrl, updatedAt: new Date() })
    .where(eq(communityRecipes.id, recipeId));
  // The replaced object is orphaned (durable, billed) — clean it up
  // fire-and-forget. In practice this patcher fills a NULL imageUrl, so the
  // delete is usually a no-op; the "recipe" kind scopes it to recipe-images/.
  // Only unreferenced images go: a meal-plan recipe may share the URL.
  if (existing?.imageUrl && existing.imageUrl !== imageUrl) {
    fireAndForget(
      "community-recipe-image-replace-cleanup",
      deleteImagesIfUnreferenced([{ url: existing.imageUrl, kind: "recipe" }]),
    );
  }
}

/**
 * Fetch a single community recipe, scoped to what the requesting user may see.
 *
 * Visibility is enforced in SQL: a recipe is returned only when it is public
 * OR owned by `userId`. A private recipe owned by someone else resolves to
 * `undefined` — identical to a missing id — so callers cannot probe whether a
 * private recipe exists (no existence leak). All call-sites supply
 * `req.userId`; there is no internal/unscoped read of this function.
 */
export async function getCommunityRecipe(
  id: number,
  userId: string,
): Promise<CommunityRecipe | undefined> {
  const [recipe] = await db
    .select()
    .from(communityRecipes)
    .where(
      and(
        eq(communityRecipes.id, id),
        or(
          eq(communityRecipes.isPublic, true),
          eq(communityRecipes.authorId, userId),
        ),
      ),
    );
  return recipe || undefined;
}

/**
 * Batch form of `getCommunityRecipe` for the Coach plan card: the recipes with
 * these ids that this user may see (public, or their own).
 */
export async function getVisibleCommunityRecipesByIds(
  ids: number[],
  userId: string,
  /** A write-card save passes its `tx`: the read then uses that connection. */
  executor: Pick<typeof db, "select"> = db,
): Promise<CommunityRecipe[]> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return [];
  return executor
    .select()
    .from(communityRecipes)
    .where(
      and(
        inArray(communityRecipes.id, unique),
        or(
          eq(communityRecipes.isPublic, true),
          eq(communityRecipes.authorId, userId),
        ),
      ),
    );
}

/**
 * Display columns for browse/featured endpoints.
 * Excludes the heavy `instructions` JSONB column — browse cards never render step-by-step instructions.
 */
export const FEATURED_COLUMNS = {
  id: communityRecipes.id,
  authorId: communityRecipes.authorId,
  barcode: communityRecipes.barcode,
  normalizedProductName: communityRecipes.normalizedProductName,
  title: communityRecipes.title,
  description: communityRecipes.description,
  difficulty: communityRecipes.difficulty,
  timeEstimate: communityRecipes.timeEstimate,
  servings: communityRecipes.servings,
  dietTags: communityRecipes.dietTags,
  mealTypes: communityRecipes.mealTypes,
  allergens: communityRecipes.allergens,
  dietConflicts: communityRecipes.dietConflicts,
  spiceLevel: communityRecipes.spiceLevel,
  ingredients: communityRecipes.ingredients,
  caloriesPerServing: communityRecipes.caloriesPerServing,
  proteinPerServing: communityRecipes.proteinPerServing,
  carbsPerServing: communityRecipes.carbsPerServing,
  fatPerServing: communityRecipes.fatPerServing,
  imageUrl: communityRecipes.imageUrl,
  isPublic: communityRecipes.isPublic,
  remixedFromId: communityRecipes.remixedFromId,
  remixedFromTitle: communityRecipes.remixedFromTitle,
  createdAt: communityRecipes.createdAt,
  updatedAt: communityRecipes.updatedAt,
  // Popularity tracking
  popularityFavorites: communityRecipes.popularityFavorites,
  popularityMealPlans: communityRecipes.popularityMealPlans,
  popularityCookSessions: communityRecipes.popularityCookSessions,
  popularityScore: communityRecipes.popularityScore,
  // Promotion state
  isCanonical: communityRecipes.isCanonical,
  canonicalizedAt: communityRecipes.canonicalizedAt,
  canonicalEnrichedAt: communityRecipes.canonicalEnrichedAt,
  // Canonical content
  canonicalImages: communityRecipes.canonicalImages,
  instructionDetails: communityRecipes.instructionDetails,
  toolsRequired: communityRecipes.toolsRequired,
  chefTips: communityRecipes.chefTips,
  cuisineOrigin: communityRecipes.cuisineOrigin,
  videoUrl: communityRecipes.videoUrl,
} as const;

export type FeaturedRecipe = Omit<
  CommunityRecipe,
  "instructions" | "sourceMessageId" | "takenDownAt" | "sharedWhenTakenDown"
>;

export async function getFeaturedRecipes(
  limit = 12,
  offset = 0,
): Promise<FeaturedRecipe[]> {
  return db
    .select(FEATURED_COLUMNS)
    .from(communityRecipes)
    .where(
      and(
        eq(communityRecipes.isPublic, true),
        // Quality gate: exclude recipes with empty instructions
        sql`COALESCE(jsonb_array_length(${communityRecipes.instructions}), 0) > 0`,
      ),
    )
    .orderBy(desc(communityRecipes.createdAt))
    .limit(limit)
    .offset(offset);
}

/**
 * Load all public community recipes for search index initialization.
 * Skips heavy JSONB `instructions` column that the index never consumes.
 */
export async function getAllPublicCommunityRecipes(): Promise<
  SearchIndexableCommunityRecipe[]
> {
  return db
    .select({
      id: communityRecipes.id,
      title: communityRecipes.title,
      description: communityRecipes.description,
      ingredients: communityRecipes.ingredients,
      dietTags: communityRecipes.dietTags,
      mealTypes: communityRecipes.mealTypes,
      allergens: communityRecipes.allergens,
      dietConflicts: communityRecipes.dietConflicts,
      spiceLevel: communityRecipes.spiceLevel,
      difficulty: communityRecipes.difficulty,
      timeEstimate: communityRecipes.timeEstimate,
      servings: communityRecipes.servings,
      caloriesPerServing: communityRecipes.caloriesPerServing,
      proteinPerServing: communityRecipes.proteinPerServing,
      carbsPerServing: communityRecipes.carbsPerServing,
      fatPerServing: communityRecipes.fatPerServing,
      imageUrl: communityRecipes.imageUrl,
      isCanonical: communityRecipes.isCanonical,
      createdAt: communityRecipes.createdAt,
    })
    .from(communityRecipes)
    .where(
      and(
        eq(communityRecipes.isPublic, true),
        sql`COALESCE(jsonb_array_length(${communityRecipes.instructions}), 0) > 0`,
      ),
    )
    .orderBy(desc(communityRecipes.createdAt));
}

export async function deleteCommunityRecipe(
  recipeId: number,
  authorId: string,
  /** Allow deleting orphaned recipes (NULL authorId). Callers must verify admin status. */
  allowOrphanDelete = false,
): Promise<boolean> {
  // IDOR protection: only delete if owned by the requesting user.
  // Orphan deletion (NULL authorId from cascaded user delete) is opt-in
  // and should only be enabled for admin callers.
  const ownershipCondition = allowOrphanDelete
    ? or(
        eq(communityRecipes.authorId, authorId),
        sql`${communityRecipes.authorId} IS NULL`,
      )
    : eq(communityRecipes.authorId, authorId);

  const deletedRow = await db.transaction(async (tx) => {
    const result = await tx
      .delete(communityRecipes)
      .where(and(eq(communityRecipes.id, recipeId), ownershipCondition))
      .returning({
        id: communityRecipes.id,
        imageUrl: communityRecipes.imageUrl,
        sourceMessageId: communityRecipes.sourceMessageId,
      });
    if (result.length === 0) return null;

    // Clean up junction rows that referenced this recipe — one query at a
    // time: a transaction has one connection, and pg@9 removes the queue
    // that today lets Promise.all'd queries share it.
    await tx
      .delete(cookbookRecipes)
      .where(
        and(
          eq(cookbookRecipes.recipeId, recipeId),
          eq(cookbookRecipes.recipeType, "community"),
        ),
      );
    await tx
      .delete(favouriteRecipes)
      .where(
        and(
          eq(favouriteRecipes.recipeId, recipeId),
          eq(favouriteRecipes.recipeType, "community"),
        ),
      );
    await tx
      .delete(savedItems)
      .where(
        and(
          eq(savedItems.recipeId, recipeId),
          eq(savedItems.recipeType, "community"),
        ),
      );
    await tx
      .delete(recipeDismissals)
      .where(
        and(
          eq(recipeDismissals.recipeIdentifier, String(recipeId)),
          eq(recipeDismissals.source, "community"),
        ),
      );
    // The chat message it was saved from would go on saying "Saved", and its
    // card would open a recipe that is gone.
    const { sourceMessageId } = result[0];
    if (sourceMessageId !== null) {
      await tx
        .update(chatMessages)
        .set({ metadata: sql`${chatMessages.metadata} - 'savedRecipeId'` })
        .where(eq(chatMessages.id, sourceMessageId));
    }
    return result[0];
  });

  // Update search index AFTER transaction commits — if the tx rolls back,
  // we don't want the index to forget a recipe that still exists in the DB.
  if (deletedRow) {
    removeFromIndex(`community:${recipeId}`);
    // Delete the stored image object AFTER the tx commits (rollback safety)
    // and fire-and-forget — an object-store failure must not break the
    // deletion. The "recipe" kind scopes the delete to recipe-images/ keys, and
    // an image another row still references is kept.
    fireAndForget(
      "community-recipe-image-cleanup",
      deleteImagesIfUnreferenced(
        deletedRow.imageUrl
          ? [{ url: deletedRow.imageUrl, kind: "recipe" }]
          : [],
      ),
    );
  }
  return deletedRow !== null;
}
