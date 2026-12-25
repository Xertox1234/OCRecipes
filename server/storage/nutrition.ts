import {
  type ScannedItem,
  type InsertScannedItem,
  type DailyLog,
  type InsertDailyLog,
  scannedItems,
  dailyLogs,
  favouriteScannedItems,
  mealPlanItems,
  mealPlanRecipes,
} from "@shared/schema";
import { db } from "../db";
import {
  eq,
  desc,
  and,
  gte,
  lt,
  lte,
  sql,
  isNull,
  isNotNull,
  inArray,
  type SQL,
} from "drizzle-orm";
import { getDayBounds, hasWords } from "./helpers";
import { quotaDayBounds } from "./quota-day";
import { hasEveryWord } from "../lib/chat-search-text";
import { isUniqueViolation } from "../lib/db-errors";

// ============================================================================
// SCANNED ITEMS
// ============================================================================

export async function getScannedItems(
  userId: string,
  limit = 50,
  offset = 0,
  options: { favouritesOnly?: boolean } = {},
): Promise<{
  items: (ScannedItem & { isFavourited: boolean })[];
  total: number;
}> {
  // The favourite join is scoped to this user, so a non-null favourite id
  // means "this user favourited it", never someone else's favourite.
  const activeFilter = and(
    eq(scannedItems.userId, userId),
    isNull(scannedItems.discardedAt),
    options.favouritesOnly ? isNotNull(favouriteScannedItems.id) : undefined,
  );

  const rows = await db
    .select({
      item: scannedItems,
      favouriteId: favouriteScannedItems.id,
      total: sql<number>`count(*) OVER()`,
    })
    .from(scannedItems)
    .leftJoin(
      favouriteScannedItems,
      and(
        eq(favouriteScannedItems.scannedItemId, scannedItems.id),
        eq(favouriteScannedItems.userId, userId),
      ),
    )
    .where(activeFilter)
    .orderBy(desc(scannedItems.scannedAt))
    .limit(limit)
    .offset(offset);

  const items = rows.map((row) => ({
    ...row.item,
    isFavourited: row.favouriteId !== null,
  }));

  const total = rows.length > 0 ? Number(rows[0].total) : 0;

  return { items, total };
}

export async function getScannedItem(
  id: number,
  userId: string,
): Promise<ScannedItem | undefined> {
  const [item] = await db
    .select()
    .from(scannedItems)
    .where(
      and(
        eq(scannedItems.id, id),
        eq(scannedItems.userId, userId),
        isNull(scannedItems.discardedAt),
      ),
    );
  return item || undefined;
}

/** The owner filter always applies: an empty id matches no rows, never every user's. */
export async function getScannedItemsByIds(
  ids: number[],
  userId: string,
): Promise<ScannedItem[]> {
  if (ids.length === 0 || !userId) return [];
  return db
    .select()
    .from(scannedItems)
    .where(
      and(
        inArray(scannedItems.id, ids),
        eq(scannedItems.userId, userId),
        isNull(scannedItems.discardedAt),
      ),
    );
}

export async function getScannedItemWithFavourite(
  id: number,
  userId: string,
): Promise<(ScannedItem & { isFavourited: boolean }) | undefined> {
  const [row] = await db
    .select({
      item: scannedItems,
      favouriteId: favouriteScannedItems.id,
    })
    .from(scannedItems)
    .leftJoin(
      favouriteScannedItems,
      and(
        eq(favouriteScannedItems.scannedItemId, scannedItems.id),
        eq(favouriteScannedItems.userId, userId),
      ),
    )
    .where(
      and(
        eq(scannedItems.id, id),
        eq(scannedItems.userId, userId),
        isNull(scannedItems.discardedAt),
      ),
    );

  if (!row) return undefined;
  return { ...row.item, isFavourited: row.favouriteId !== null };
}

export async function createScannedItem(
  item: InsertScannedItem,
): Promise<ScannedItem> {
  const [scannedItem] = await db.insert(scannedItems).values(item).returning();
  return scannedItem;
}

/**
 * A caller already inside a transaction (a write-card save) passes its `tx`;
 * the inner `.transaction()` then runs as a savepoint on that client.
 */
type TxExecutor = Pick<typeof db, "transaction">;

export async function softDeleteScannedItem(
  id: number,
  userId: string,
  executor: TxExecutor = db,
): Promise<boolean> {
  return executor.transaction(async (tx) => {
    const [updated] = await tx
      .update(scannedItems)
      .set({ discardedAt: new Date() })
      .where(
        and(
          eq(scannedItems.id, id),
          eq(scannedItems.userId, userId),
          isNull(scannedItems.discardedAt),
        ),
      )
      .returning({ id: scannedItems.id });

    if (updated) {
      await tx
        .delete(favouriteScannedItems)
        .where(eq(favouriteScannedItems.scannedItemId, id));
      // Remove meal plan items that solely reference this scanned item to avoid
      // orphan rows that violate the hasNutritionSource CHECK constraint.
      await tx
        .delete(mealPlanItems)
        .where(
          and(
            eq(mealPlanItems.scannedItemId, id),
            isNull(mealPlanItems.recipeId),
          ),
        );
    }

    return !!updated;
  });
}

export async function toggleFavouriteScannedItem(
  scannedItemId: number,
  userId: string,
): Promise<boolean | null> {
  return db.transaction(async (tx) => {
    // Verify item is active + owned (inside transaction to close TOCTOU gap)
    const [item] = await tx
      .select({ id: scannedItems.id })
      .from(scannedItems)
      .where(
        and(
          eq(scannedItems.id, scannedItemId),
          eq(scannedItems.userId, userId),
          isNull(scannedItems.discardedAt),
        ),
      );
    if (!item) return null;

    const [existing] = await tx
      .select()
      .from(favouriteScannedItems)
      .where(
        and(
          eq(favouriteScannedItems.scannedItemId, scannedItemId),
          eq(favouriteScannedItems.userId, userId),
        ),
      );

    if (existing) {
      await tx
        .delete(favouriteScannedItems)
        .where(eq(favouriteScannedItems.id, existing.id));
      return false; // un-favourited
    }

    try {
      await tx.insert(favouriteScannedItems).values({ userId, scannedItemId });
      return true; // favourited
    } catch (err: unknown) {
      // Concurrent toggle race: unique constraint violation means another
      // request already inserted the favourite — treat as "toggle off".
      if (isUniqueViolation(err)) {
        await tx
          .delete(favouriteScannedItems)
          .where(
            and(
              eq(favouriteScannedItems.scannedItemId, scannedItemId),
              eq(favouriteScannedItems.userId, userId),
            ),
          );
        return false;
      }
      throw err;
    }
  });
}

// ============================================================================
// FREQUENT ITEMS (for Quick Log suggestions)
// ============================================================================

export async function getFrequentItems(
  userId: string,
  limit = 5,
): Promise<{ productName: string; logCount: number; lastLogged: string }[]> {
  const rows = await db
    .select({
      productName: scannedItems.productName,
      logCount: sql<number>`cast(count(${dailyLogs.id}) as int)`,
      lastLogged: sql<string>`max(${dailyLogs.loggedAt})`,
    })
    .from(dailyLogs)
    .innerJoin(scannedItems, eq(dailyLogs.scannedItemId, scannedItems.id))
    .where(and(eq(dailyLogs.userId, userId), isNull(scannedItems.discardedAt)))
    .groupBy(scannedItems.productName)
    .orderBy(
      desc(sql`count(${dailyLogs.id})`),
      desc(sql`max(${dailyLogs.loggedAt})`),
    )
    .limit(limit);

  return rows;
}

// ============================================================================
// DAILY LOGS
// ============================================================================

export async function getDailyLogs(
  userId: string,
  date: Date,
  tz: string,
): Promise<DailyLog[]> {
  const { startOfDay, endOfDay } = getDayBounds(date, tz);

  const rows = await db
    .select({ dailyLog: dailyLogs })
    .from(dailyLogs)
    .leftJoin(scannedItems, eq(dailyLogs.scannedItemId, scannedItems.id))
    .where(
      and(
        eq(dailyLogs.userId, userId),
        gte(dailyLogs.loggedAt, startOfDay),
        lt(dailyLogs.loggedAt, endOfDay),
        sql`(${scannedItems.discardedAt} IS NULL OR ${dailyLogs.scannedItemId} IS NULL)`,
      ),
    )
    .orderBy(desc(dailyLogs.loggedAt));

  return rows.map((row) => row.dailyLog);
}

/** One logged food as the Coach reads it: a name and the row's resolved nutrition. */
export interface DailyLogItem {
  id: number;
  /** The planned meal this log came from, if it did. */
  mealPlanItemId: number | null;
  /** The scanned item's product name, else the recipe's title; null when neither is linked. */
  name: string | null;
  mealType: string | null;
  servings: string | null;
  /** Totals for the servings logged, resolved as `getDailySummary` does. */
  calories: number | null;
  protein: number | null;
  carbs: number | null;
  fat: number | null;
  loggedAt: Date;
}

/**
 * The day's logs with a food name and resolved nutrition per row, oldest
 * first. `getDailyLogs` returns the bare rows (ids, and null nutrition for
 * every scan log), which tell a reader nothing about what was eaten. Same
 * day bounds and discarded-item rule as `getDailySummary`, so the items add
 * up to its totals.
 */
export async function getDailyLogItems(
  userId: string,
  date: Date,
  tz: string,
): Promise<DailyLogItem[]> {
  const { startOfDay, endOfDay } = getDayBounds(date, tz);

  return db
    .select({
      id: dailyLogs.id,
      mealPlanItemId: dailyLogs.mealPlanItemId,
      name: sql<
        string | null
      >`COALESCE(${scannedItems.productName}, ${mealPlanRecipes.title})`,
      mealType: dailyLogs.mealType,
      servings: dailyLogs.servings,
      calories: logNutrientSql("calories"),
      protein: logNutrientSql("protein"),
      carbs: logNutrientSql("carbs"),
      fat: logNutrientSql("fat"),
      loggedAt: dailyLogs.loggedAt,
    })
    .from(dailyLogs)
    .leftJoin(scannedItems, eq(dailyLogs.scannedItemId, scannedItems.id))
    .leftJoin(mealPlanRecipes, eq(dailyLogs.recipeId, mealPlanRecipes.id))
    .where(
      and(
        eq(dailyLogs.userId, userId),
        gte(dailyLogs.loggedAt, startOfDay),
        lt(dailyLogs.loggedAt, endOfDay),
        sql`(${scannedItems.discardedAt} IS NULL OR ${dailyLogs.scannedItemId} IS NULL)`,
      ),
    )
    .orderBy(dailyLogs.loggedAt);
}

export interface LoggedFood {
  name: string;
  mealType: string | null;
  loggedAt: Date;
}

/**
 * The user's logged foods with every word in the name, or all with none, from
 * `from` up to `until`, newest first: names and times, no figures. Read by the
 * Coach's look back, so a family member's planned meal is left out.
 */
export async function findLoggedFood(
  userId: string,
  {
    words,
    from,
    until,
    limit,
  }: { words: readonly string[]; from?: Date; until?: Date; limit: number },
): Promise<{ foods: LoggedFood[]; hasMore: boolean }> {
  const name = sql<string>`COALESCE(${scannedItems.productName}, ${mealPlanRecipes.title})`;
  const rows = await db
    .select({
      name,
      mealType: dailyLogs.mealType,
      loggedAt: dailyLogs.loggedAt,
    })
    .from(dailyLogs)
    .leftJoin(scannedItems, eq(dailyLogs.scannedItemId, scannedItems.id))
    .leftJoin(mealPlanRecipes, eq(dailyLogs.recipeId, mealPlanRecipes.id))
    .leftJoin(mealPlanItems, eq(dailyLogs.mealPlanItemId, mealPlanItems.id))
    .where(
      and(
        eq(dailyLogs.userId, userId),
        from && gte(dailyLogs.loggedAt, from),
        until && lt(dailyLogs.loggedAt, until),
        isNull(scannedItems.discardedAt),
        sql`${mealPlanItems.audience} IS DISTINCT FROM 'profile'`,
        isNotNull(name),
        hasWords(name, words),
      ),
    )
    .orderBy(desc(dailyLogs.loggedAt), desc(dailyLogs.id))
    .limit(limit + 1);
  return {
    // The query's apostrophe matches any one character.
    foods: rows.slice(0, limit).filter((r) => hasEveryWord(r.name, words)),
    hasMore: rows.length > limit,
  };
}

/**
 * Fetch all daily logs for a user within a date range (inclusive start,
 * exclusive end). Used by the Coach Pro context builder to derive meal patterns
 * over the past 7 days without issuing one query per day.
 */
export async function getDailyLogsInRange(
  userId: string,
  from: Date,
  to: Date,
): Promise<Pick<DailyLog, "loggedAt">[]> {
  return db
    .select({ loggedAt: dailyLogs.loggedAt })
    .from(dailyLogs)
    .where(
      and(
        eq(dailyLogs.userId, userId),
        gte(dailyLogs.loggedAt, from),
        lt(dailyLogs.loggedAt, to),
      ),
    )
    .orderBy(desc(dailyLogs.loggedAt));
}

/**
 * The user's most frequently logged foods in a date range (inclusive start,
 * inclusive end), grouped by name across both log sources: scanned-item
 * `productName` and recipe `title`. Feeds the Coach's frequent-foods context.
 *
 * The end bound is inclusive (`lte`, not `lt`) deliberately: `to` is typically
 * "now" at call time, and a row logged at exactly that instant is a row
 * logged now and must count. A half-open end excluded such a row when its
 * `loggedAt` tied `to` to the millisecond, which — combined with the
 * `HAVING count >= 3` floor below — dropped the food from the results
 * entirely rather than merely undercounting it (see
 * server/storage/__tests__/nutrition.test.ts's boundary-tie regression test).
 * This function has exactly one caller (`coach-pro-chat.ts:562`), which passes
 * a single one-off lookback window, not a tiled/adjacent one, so making the
 * end inclusive cannot double-count across a seam. `getDailyLogsInRange`
 * nearby shares the same range shape AND the same `today` boundary object
 * (`coach-pro-chat.ts:545`, same `Promise.all`) — the identical tie risk
 * exists there too. It stays half-open deliberately: left out of this fix's
 * Scope Contract, and lower severity (no `HAVING` floor to amplify a missed
 * row into a vanished result) — do not "fix" it to match without checking
 * its own callers and adding coverage first.
 *
 * `HAVING count >= 3` is a deliberate noise floor — one-off foods carry no
 * personalization signal. Discarded scanned items are excluded (mirrors
 * `getDailySummary`); nameless logs (neither source joined) are skipped.
 *
 * The COALESCE ordering assumes a log row never has BOTH scannedItemId and
 * recipeId set — the schema CHECK is an OR, not an XOR; mutual exclusivity
 * is enforced at the route layer (meal-plan.ts rejects both). A future
 * insert path that sets both would silently attribute the count to the
 * scanned item's name.
 */
export async function getMostEatenFoods(
  userId: string,
  from: Date,
  to: Date,
  limit = 5,
): Promise<{ name: string; timesLogged: number }[]> {
  const nameExpr = sql<string>`COALESCE(${scannedItems.productName}, ${mealPlanRecipes.title})`;
  return db
    .select({
      name: nameExpr,
      timesLogged: sql<number>`count(*)::int`,
    })
    .from(dailyLogs)
    .leftJoin(scannedItems, eq(dailyLogs.scannedItemId, scannedItems.id))
    .leftJoin(mealPlanRecipes, eq(dailyLogs.recipeId, mealPlanRecipes.id))
    .where(
      and(
        eq(dailyLogs.userId, userId),
        gte(dailyLogs.loggedAt, from),
        lte(dailyLogs.loggedAt, to),
        sql`(${scannedItems.discardedAt} IS NULL OR ${dailyLogs.scannedItemId} IS NULL)`,
        sql`${nameExpr} IS NOT NULL`,
      ),
    )
    .groupBy(nameExpr)
    .having(sql`count(*) >= 3`)
    .orderBy(desc(sql`count(*)`), nameExpr)
    .limit(limit);
}

/**
 * A recipe log copies the recipe's per-serving nutrition onto the row, so a
 * later recipe edit never rewrites the day it was eaten (`getDailySummary`
 * reads the copy first). A missing recipe value is copied as 0 — null on the
 * row means "not snapshotted", never "the recipe had no value".
 */
export async function createDailyLog(
  log: InsertDailyLog,
  executor: Pick<typeof db, "select" | "insert"> = db,
): Promise<DailyLog> {
  let snapshot = {};
  if (log.recipeId) {
    const [recipe] = await executor
      .select({
        calories: sql<string>`COALESCE(${mealPlanRecipes.caloriesPerServing}, 0)`,
        protein: sql<string>`COALESCE(${mealPlanRecipes.proteinPerServing}, 0)`,
        carbs: sql<string>`COALESCE(${mealPlanRecipes.carbsPerServing}, 0)`,
        fat: sql<string>`COALESCE(${mealPlanRecipes.fatPerServing}, 0)`,
      })
      .from(mealPlanRecipes)
      .where(eq(mealPlanRecipes.id, log.recipeId));
    if (recipe) snapshot = recipe;
  }
  const [dailyLog] = await executor
    .insert(dailyLogs)
    .values({ ...log, ...snapshot })
    .returning();
  return dailyLog;
}

/**
 * Atomically creates a scanned item and its associated daily log entry.
 * Used by nutrition, photos, cooking, and beverages routes.
 *
 * `item`'s macro columns must always be UNSCALED per-serving values (matching
 * `item.servingSize`) — any consumption multiplier (e.g. a label scan's
 * "servings consumed" stepper) belongs on `logOverrides.servings`, not baked
 * into the macros. Readers that need a total (`getDailySummary`,
 * `getPlannedNutritionSummary`) multiply by `dailyLogs.servings` /
 * `mealPlanItems.servings` at read time — never scale `scannedItems` itself.
 */
export async function createScannedItemWithLog(
  item: InsertScannedItem,
  logOverrides?: Partial<
    Pick<InsertDailyLog, "mealType" | "source" | "servings">
  > & {
    /**
     * When the food was actually logged, if not "now" — an offline-queued log
     * replayed later (R28). Stamps both scannedAt and loggedAt so the entry
     * lands on the day it was eaten. Callers must bound it (see the route).
     */
    occurredAt?: Date;
  },
  executor: TxExecutor = db,
): Promise<ScannedItem> {
  const occurredAt = logOverrides?.occurredAt;
  return executor.transaction(async (tx) => {
    const [scannedItem] = await tx
      .insert(scannedItems)
      .values(occurredAt ? { ...item, scannedAt: occurredAt } : item)
      .returning();

    await tx.insert(dailyLogs).values({
      userId: item.userId,
      scannedItemId: scannedItem.id,
      servings: logOverrides?.servings ?? "1",
      mealType: logOverrides?.mealType ?? null,
      source: logOverrides?.source ?? "scan",
      ...(occurredAt && { loggedAt: occurredAt }),
    });

    return scannedItem;
  });
}

export async function getScannedItemByIdempotencyKey(
  userId: string,
  idempotencyKey: string,
): Promise<ScannedItem | null> {
  const [item] = await db
    .select()
    .from(scannedItems)
    .where(
      and(
        eq(scannedItems.userId, userId),
        eq(scannedItems.idempotencyKey, idempotencyKey),
      ),
    )
    .limit(1);
  return item ?? null;
}

/**
 * One log row's nutrient value: the scanned item's, else the log's own
 * snapshot, else the linked meal-plan recipe's per-serving value — times the
 * servings logged. NULL when none of the three is set. Callers must join
 * `scannedItems` and `mealPlanRecipes` the way `getDailySummary` does.
 */
export function logNutrientSql(
  nutrient: "calories" | "protein" | "carbs" | "fat",
): SQL<number | null> {
  const perServing = {
    calories: mealPlanRecipes.caloriesPerServing,
    protein: mealPlanRecipes.proteinPerServing,
    carbs: mealPlanRecipes.carbsPerServing,
    fat: mealPlanRecipes.fatPerServing,
  }[nutrient];
  return sql<number | null>`(
        COALESCE(CAST(${scannedItems[nutrient]} AS DECIMAL), CAST(${dailyLogs[nutrient]} AS DECIMAL), CAST(${perServing} AS DECIMAL))
        * COALESCE(CAST(${dailyLogs.servings} AS DECIMAL), 1)
      )`;
}

export async function getDailySummary(
  userId: string,
  date: Date,
  tz: string,
): Promise<{
  totalCalories: number;
  totalProtein: number;
  totalCarbs: number;
  totalFat: number;
  itemCount: number;
}> {
  const { startOfDay, endOfDay } = getDayBounds(date, tz);

  const result = await db
    .select({
      // SUM over DECIMAL and COUNT arrive from pg as strings; map them so
      // the declared number type is true (audit 2026-11-24, L44).
      totalCalories:
        sql<number>`COALESCE(SUM(${logNutrientSql("calories")}), 0)`.mapWith(
          Number,
        ),
      totalProtein:
        sql<number>`COALESCE(SUM(${logNutrientSql("protein")}), 0)`.mapWith(
          Number,
        ),
      totalCarbs:
        sql<number>`COALESCE(SUM(${logNutrientSql("carbs")}), 0)`.mapWith(
          Number,
        ),
      totalFat: sql<number>`COALESCE(SUM(${logNutrientSql("fat")}), 0)`.mapWith(
        Number,
      ),
      itemCount: sql<number>`COUNT(${dailyLogs.id})`.mapWith(Number),
    })
    .from(dailyLogs)
    .leftJoin(scannedItems, eq(dailyLogs.scannedItemId, scannedItems.id))
    .leftJoin(mealPlanRecipes, eq(dailyLogs.recipeId, mealPlanRecipes.id))
    .where(
      and(
        eq(dailyLogs.userId, userId),
        gte(dailyLogs.loggedAt, startOfDay),
        lt(dailyLogs.loggedAt, endOfDay),
        // Exclude discarded scanned items from daily totals
        sql`(${scannedItems.discardedAt} IS NULL OR ${dailyLogs.scannedItemId} IS NULL)`,
      ),
    );

  return (
    result[0] || {
      totalCalories: 0,
      totalProtein: 0,
      totalCarbs: 0,
      totalFat: 0,
      itemCount: 0,
    }
  );
}

export async function getDailyScanCount(
  userId: string,
  date: Date,
): Promise<number> {
  const { startOfDay, endOfDay } = await quotaDayBounds(db, userId, date);

  const result = await db
    .select({ count: sql<number>`count(*)` })
    .from(scannedItems)
    .where(
      and(
        eq(scannedItems.userId, userId),
        gte(scannedItems.scannedAt, startOfDay),
        lt(scannedItems.scannedAt, endOfDay),
        isNull(scannedItems.discardedAt),
      ),
    );

  return Number(result[0]?.count ?? 0);
}

// Saved items live in ./saved-items; re-exported so existing imports hold.
export {
  getSavedItems,
  getSavedItemCount,
  createSavedItem,
  saveRecipeToSavedItems,
  deleteSavedItem,
} from "./saved-items";
