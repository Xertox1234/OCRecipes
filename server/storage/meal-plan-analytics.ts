import {
  dailyLogs,
  type RecipeIngredient,
  type MealPlanRecipe,
  scannedItems,
  mealPlanRecipes,
  recipeIngredients,
  mealPlanItems,
} from "@shared/schema";
import { db } from "../db";
import {
  eq,
  and,
  gte,
  lte,
  ne,
  sql,
  inArray,
  notExists,
  notInArray,
  isNull,
  getTableColumns,
} from "drizzle-orm";

// ============================================================================
// AGGREGATION
// ============================================================================

/**
 * Planned (not yet logged) nutrition for one calendar day.
 *
 * `plannedDate` is the `yyyy-mm-dd` string itself, NOT a `Date`. It is compared
 * directly against the `planned_date` column, which is also a date string — so
 * there is no conversion, and therefore no timezone in this function at all.
 * The previous signature took a `Date` and called `toDateString` on it, which
 * meant the caller had to hand over an instant whose UTC day happened to be the
 * intended calendar day. That is a different requirement from the one
 * `getDailySummary` places on the same argument (whose CIVIL day in the user's
 * tz must match), and the route could not satisfy both with one `Date`.
 *
 * `confirmedIds` is required rather than optional: the day's confirmed set has
 * to be bucketed in the user's timezone, which this function does not know.
 */
export async function getPlannedNutritionSummary(
  userId: string,
  plannedDate: string,
  confirmedIds: number[],
): Promise<{
  plannedCalories: number;
  plannedProtein: number;
  plannedCarbs: number;
  plannedFat: number;
  plannedItemCount: number;
}> {
  const conditions = [
    eq(mealPlanItems.userId, userId),
    eq(mealPlanItems.plannedDate, plannedDate),
    // A family profile's own meal is never the user's own nutrition.
    ne(mealPlanItems.audience, "profile"),
  ];
  if (confirmedIds.length > 0) {
    conditions.push(notInArray(mealPlanItems.id, confirmedIds));
  }

  // LEFT JOIN both recipes and scanned items so nutrition from either source
  // is included. Soft-deleted scanned items are excluded via the join condition.
  const result = await db
    .select({
      plannedCalories: sql<number>`COALESCE(SUM(
        COALESCE(
          CAST(${mealPlanRecipes.caloriesPerServing} AS DECIMAL),
          CAST(${scannedItems.calories} AS DECIMAL),
          0
        ) * COALESCE(CAST(${mealPlanItems.servings} AS DECIMAL), 1)
      ), 0)`,
      plannedProtein: sql<number>`COALESCE(SUM(
        COALESCE(
          CAST(${mealPlanRecipes.proteinPerServing} AS DECIMAL),
          CAST(${scannedItems.protein} AS DECIMAL),
          0
        ) * COALESCE(CAST(${mealPlanItems.servings} AS DECIMAL), 1)
      ), 0)`,
      plannedCarbs: sql<number>`COALESCE(SUM(
        COALESCE(
          CAST(${mealPlanRecipes.carbsPerServing} AS DECIMAL),
          CAST(${scannedItems.carbs} AS DECIMAL),
          0
        ) * COALESCE(CAST(${mealPlanItems.servings} AS DECIMAL), 1)
      ), 0)`,
      plannedFat: sql<number>`COALESCE(SUM(
        COALESCE(
          CAST(${mealPlanRecipes.fatPerServing} AS DECIMAL),
          CAST(${scannedItems.fat} AS DECIMAL),
          0
        ) * COALESCE(CAST(${mealPlanItems.servings} AS DECIMAL), 1)
      ), 0)`,
      plannedItemCount: sql<number>`COUNT(${mealPlanItems.id}) FILTER (WHERE ${mealPlanItems.recipeId} IS NULL OR ${mealPlanRecipes.id} IS NOT NULL)`,
    })
    .from(mealPlanItems)
    // A soft-deleted recipe's plan items are not planned meals any more.
    .leftJoin(
      mealPlanRecipes,
      and(
        eq(mealPlanItems.recipeId, mealPlanRecipes.id),
        isNull(mealPlanRecipes.deletedAt),
      ),
    )
    .leftJoin(
      scannedItems,
      and(
        eq(mealPlanItems.scannedItemId, scannedItems.id),
        isNull(scannedItems.discardedAt),
      ),
    )
    .where(and(...conditions));

  return (
    result[0] || {
      plannedCalories: 0,
      plannedProtein: 0,
      plannedCarbs: 0,
      plannedFat: 0,
      plannedItemCount: 0,
    }
  );
}

export async function getMealPlanIngredientsForDateRange(
  userId: string,
  startDate: string,
  endDate: string,
  family?: { active: boolean; profileCount: number },
  { skipEaten = false } = {},
): Promise<RecipeIngredient[]> {
  const familyActive = family?.active === true;
  const extraPortions = familyActive ? Math.max(0, family.profileCount) : 0;
  // Planned items in range, with each recipe's yield
  const items = await db
    .select({
      recipeId: mealPlanItems.recipeId,
      servings: mealPlanItems.servings,
      audience: mealPlanItems.audience,
      recipeYield: mealPlanRecipes.servings,
    })
    .from(mealPlanItems)
    .innerJoin(mealPlanRecipes, eq(mealPlanItems.recipeId, mealPlanRecipes.id))
    .where(
      and(
        eq(mealPlanItems.userId, userId),
        gte(mealPlanItems.plannedDate, startDate),
        lte(mealPlanItems.plannedDate, endDate),
        skipEaten
          ? notExists(
              db
                .select({ id: dailyLogs.id })
                .from(dailyLogs)
                .where(
                  and(
                    eq(dailyLogs.mealPlanItemId, mealPlanItems.id),
                    eq(dailyLogs.userId, userId),
                  ),
                ),
            )
          : undefined,
      ),
    );

  // Whole batches by servings (owner rule, 2026-11-08):
  // ceil(total planned servings / recipe yield), at least one batch.
  const plannedServings = new Map<number, { total: number; yield: number }>();
  for (const item of items) {
    if (item.recipeId == null) continue;
    // A profile's meal is only part of the shopping when family planning is on.
    if (item.audience === "profile" && !familyActive) continue;
    const entry = plannedServings.get(item.recipeId) ?? {
      total: 0,
      yield: item.recipeYield && item.recipeYield > 0 ? item.recipeYield : 1,
    };
    const servings = Number(item.servings ?? 1);
    const own = Number.isFinite(servings) && servings > 0 ? servings : 1;
    // `servings` is the user's own portion; a shared meal adds one per person.
    entry.total += item.audience === "shared" ? own + extraPortions : own;
    plannedServings.set(item.recipeId, entry);
  }

  if (plannedServings.size === 0) return [];

  // Only live recipes: a soft-deleted recipe's ingredients don't belong on
  // a grocery list.
  const ingredients = await db
    .select(getTableColumns(recipeIngredients))
    .from(recipeIngredients)
    .innerJoin(
      mealPlanRecipes,
      and(
        eq(recipeIngredients.recipeId, mealPlanRecipes.id),
        isNull(mealPlanRecipes.deletedAt),
      ),
    )
    .where(inArray(recipeIngredients.recipeId, [...plannedServings.keys()]));

  // One copy of a recipe's ingredient rows per batch; generateGroceryItems
  // sums the copies with the same quantity parser it uses across recipes.
  return ingredients.flatMap((ing) => {
    const entry = plannedServings.get(ing.recipeId);
    const batches = entry
      ? Math.max(1, Math.ceil(entry.total / entry.yield))
      : 1;
    return Array.from({ length: batches }, () => ing);
  });
}

// ============================================================================
// FREQUENT RECIPES BY MEAL TYPE
// ============================================================================

export async function getFrequentRecipesForMealType(
  userId: string,
  mealType: string,
  limit = 8,
): Promise<MealPlanRecipe[]> {
  // Find the most-used recipeIds for a given mealType, then fetch the recipes.
  const frequentRows = await db
    .select({
      recipeId: mealPlanItems.recipeId,
      useCount: sql<number>`count(*)`.as("use_count"),
    })
    .from(mealPlanItems)
    .where(
      and(
        eq(mealPlanItems.userId, userId),
        eq(mealPlanItems.mealType, mealType),
        ne(mealPlanItems.audience, "profile"),
        sql`${mealPlanItems.recipeId} IS NOT NULL`,
      ),
    )
    .groupBy(mealPlanItems.recipeId)
    .orderBy(sql`count(*) DESC`)
    .limit(limit);

  const recipeIds = frequentRows
    .map((r) => r.recipeId)
    .filter((id): id is number => id !== null);

  if (recipeIds.length === 0) return [];

  const recipes = await db
    .select()
    .from(mealPlanRecipes)
    .where(
      and(
        inArray(mealPlanRecipes.id, recipeIds),
        isNull(mealPlanRecipes.deletedAt),
      ),
    );

  // Preserve frequency order
  const recipeMap = new Map(recipes.map((r) => [r.id, r]));
  return recipeIds
    .map((id) => recipeMap.get(id))
    .filter(Boolean) as MealPlanRecipe[];
}

// ============================================================================
// POPULAR PICKS (AI SUGGESTIONS PICKED BY OTHER USERS)
// ============================================================================

export async function getPopularPicksByMealType(
  userId: string,
  mealType: string,
  limit = 5,
): Promise<
  {
    title: string;
    description: string | null;
    calories: string | null;
    protein: string | null;
    carbs: string | null;
    fat: string | null;
    prepTimeMinutes: number | null;
    difficulty: string | null;
    dietTags: string[];
    pickCount: number;
    ingredients: { name: string; quantity?: string; unit?: string }[];
    instructions: string[];
  }[]
> {
  const rows = await db
    .select({
      title: mealPlanRecipes.title,
      description: mealPlanRecipes.description,
      calories: mealPlanRecipes.caloriesPerServing,
      protein: mealPlanRecipes.proteinPerServing,
      carbs: mealPlanRecipes.carbsPerServing,
      fat: mealPlanRecipes.fatPerServing,
      prepTimeMinutes: mealPlanRecipes.prepTimeMinutes,
      difficulty: mealPlanRecipes.difficulty,
      dietTags: mealPlanRecipes.dietTags,
      pickCount: sql<number>`count(distinct ${mealPlanRecipes.userId})`.as(
        "pick_count",
      ),
    })
    .from(mealPlanItems)
    .innerJoin(mealPlanRecipes, eq(mealPlanItems.recipeId, mealPlanRecipes.id))
    .where(
      and(
        eq(mealPlanItems.mealType, mealType),
        eq(mealPlanRecipes.sourceType, "ai_suggestion"),
        ne(mealPlanRecipes.userId, userId),
        isNull(mealPlanRecipes.deletedAt),
        // Limit scan window to recent items to prevent full table scan at scale
        gte(
          mealPlanItems.createdAt,
          new Date(Date.now() - 30 * 24 * 60 * 60 * 1000),
        ),
      ),
    )
    .groupBy(
      mealPlanRecipes.title,
      mealPlanRecipes.description,
      mealPlanRecipes.caloriesPerServing,
      mealPlanRecipes.proteinPerServing,
      mealPlanRecipes.carbsPerServing,
      mealPlanRecipes.fatPerServing,
      mealPlanRecipes.prepTimeMinutes,
      mealPlanRecipes.difficulty,
      mealPlanRecipes.dietTags,
    )
    .orderBy(sql`count(distinct ${mealPlanRecipes.userId}) DESC`)
    .limit(limit);

  const recipes = await getNewestSavedCopies(userId, rows);

  return rows.map((r) => {
    const copy = recipes.get(pickKey(r));
    return {
      ...r,
      dietTags: (r.dietTags as string[] | null) ?? [],
      pickCount: Number(r.pickCount),
      ingredients: copy?.ingredients ?? [],
      instructions: copy?.instructions ?? [],
    };
  });
}

/** The columns a popular pick is grouped by. Two picks can share a title. */
interface PickGroup {
  title: string;
  description: string | null;
  calories: string | null;
  protein: string | null;
  carbs: string | null;
  fat: string | null;
  prepTimeMinutes: number | null;
  difficulty: string | null;
  dietTags: unknown;
}

function pickKey(p: PickGroup): string {
  return JSON.stringify([
    p.title,
    p.description,
    p.calories,
    p.protein,
    p.carbs,
    p.fat,
    p.prepTimeMinutes,
    p.difficulty,
    p.dietTags ?? null,
  ]);
}

/** How many of the newest saved copies of one pick are read. */
const COPIES_PER_PICK = 5;

/**
 * Ingredients and steps of the newest saved `ai_suggestion` copy of each pick
 * (another user's, not soft-deleted) that has any, keyed by `pickKey`. A copy
 * belongs to a pick only when every grouped column matches, not just the title.
 * Only the newest `COPIES_PER_PICK` copies with content are read per pick, so
 * a pick saved by many people stays one small read. Only ingredients and steps
 * leave this function: no user id or other row field, so a pick never exposes
 * who saved it. A pick with no such copy is absent from the map.
 */
async function getNewestSavedCopies(
  userId: string,
  picks: PickGroup[],
): Promise<
  Map<
    string,
    {
      ingredients: { name: string; quantity?: string; unit?: string }[];
      instructions: string[];
    }
  >
> {
  const result = new Map<
    string,
    {
      ingredients: { name: string; quantity?: string; unit?: string }[];
      instructions: string[];
    }
  >();
  if (picks.length === 0) return result;

  // Same columns, same order, as the GROUP BY in getPopularPicksByMealType.
  const groupColumns = [
    mealPlanRecipes.title,
    mealPlanRecipes.description,
    mealPlanRecipes.caloriesPerServing,
    mealPlanRecipes.proteinPerServing,
    mealPlanRecipes.carbsPerServing,
    mealPlanRecipes.fatPerServing,
    mealPlanRecipes.prepTimeMinutes,
    mealPlanRecipes.difficulty,
    mealPlanRecipes.dietTags,
  ];
  const ranked = db
    .select({
      id: mealPlanRecipes.id,
      title: mealPlanRecipes.title,
      description: mealPlanRecipes.description,
      calories: mealPlanRecipes.caloriesPerServing,
      protein: mealPlanRecipes.proteinPerServing,
      carbs: mealPlanRecipes.carbsPerServing,
      fat: mealPlanRecipes.fatPerServing,
      prepTimeMinutes: mealPlanRecipes.prepTimeMinutes,
      difficulty: mealPlanRecipes.difficulty,
      dietTags: mealPlanRecipes.dietTags,
      instructions: mealPlanRecipes.instructions,
      copyRank:
        sql<number>`row_number() over (partition by ${sql.join(groupColumns, sql`, `)} order by ${mealPlanRecipes.id} desc)`.as(
          "copy_rank",
        ),
    })
    .from(mealPlanRecipes)
    .where(
      and(
        inArray(
          mealPlanRecipes.title,
          picks.map((p) => p.title),
        ),
        eq(mealPlanRecipes.sourceType, "ai_suggestion"),
        ne(mealPlanRecipes.userId, userId),
        isNull(mealPlanRecipes.deletedAt),
        // Only copies with something to send, so empty copies never push a
        // usable one out of the newest COPIES_PER_PICK.
        sql`(jsonb_array_length(coalesce(${mealPlanRecipes.instructions}, '[]'::jsonb)) > 0 or exists (select 1 from ${recipeIngredients} where ${recipeIngredients.recipeId} = ${mealPlanRecipes.id}))`,
      ),
    )
    .as("ranked");

  const wanted = new Set(picks.map(pickKey));
  const copies = (
    await db
      .select()
      .from(ranked)
      .where(lte(ranked.copyRank, COPIES_PER_PICK))
      .orderBy(sql`${ranked.id} DESC`)
  ).filter((c) => wanted.has(pickKey(c)));
  if (copies.length === 0) return result;

  const ingredientRows = await db
    .select({
      recipeId: recipeIngredients.recipeId,
      name: recipeIngredients.name,
      quantity: recipeIngredients.quantity,
      unit: recipeIngredients.unit,
    })
    .from(recipeIngredients)
    .where(
      inArray(
        recipeIngredients.recipeId,
        copies.map((c) => c.id),
      ),
    )
    .orderBy(recipeIngredients.displayOrder, recipeIngredients.id);

  const byRecipe = new Map<number, typeof ingredientRows>();
  for (const row of ingredientRows) {
    const list = byRecipe.get(row.recipeId) ?? [];
    list.push(row);
    byRecipe.set(row.recipeId, list);
  }

  // `copies` is newest first, so the first usable copy per pick wins.
  for (const copy of copies) {
    const key = pickKey(copy);
    if (result.has(key)) continue;
    const instructions = (copy.instructions ?? []).filter(
      (step) => step.trim().length > 0,
    );
    const ingredients = (byRecipe.get(copy.id) ?? [])
      .filter((i) => i.name.trim().length > 0)
      .map((i) => ({
        name: i.name,
        ...(i.quantity != null ? { quantity: String(Number(i.quantity)) } : {}),
        ...(i.unit ? { unit: i.unit } : {}),
      }));
    if (instructions.length === 0 && ingredients.length === 0) continue;
    result.set(key, { ingredients, instructions });
  }
  return result;
}
