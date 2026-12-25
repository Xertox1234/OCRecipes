import {
  dailyLogs,
  mealPlanItems,
  mealPlanRecipes,
  scannedItems,
} from "@shared/schema";
import { and, desc, eq, gte, isNotNull, isNull, lt, sql } from "drizzle-orm";
import { db } from "../db";
import { hasWords } from "./helpers";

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
  return { foods: rows.slice(0, limit), hasMore: rows.length > limit };
}
