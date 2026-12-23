import { and, eq, exists, gte, isNull, lte, ne, sql } from "drizzle-orm";
import {
  type MealPlanItem,
  dailyLogs,
  mealPlanItems,
  mealPlanRecipes,
  scannedItems,
} from "@shared/schema";
import { db } from "../db";
import { plannedMealOrder } from "./meal-plan-order";

/** A planned meal with what a week view shows of its recipe or scan. */
export interface PlannedMeal
  extends Pick<
    MealPlanItem,
    | "id"
    | "plannedDate"
    | "mealType"
    | "servings"
    | "audience"
    | "familyProfileId"
  > {
  name: string;
  /** For the servings planned, as the database sends a decimal; null when the
   *  source has none. */
  calories: string | null;
  recipeId: number | null;
  imageUrl: string | null;
  prepTimeMinutes: number | null;
  cookTimeMinutes: number | null;
  /** A log carries this meal's id, whatever day it was made on. */
  eaten: boolean;
}

/**
 * The meals planned from `startDate` to `endDate`, both included
 * (`YYYY-MM-DD`), eaten or not. A meal whose recipe was deleted or scan
 * discarded has nothing to show and is left out.
 *
 * `includeProfileMeals` defaults to false; true adds the meals planned for one
 * family member, for the user's own screen. Nothing built from those may reach
 * an AI provider (see getMealPlanItemSummaries).
 */
export async function getPlannedMealsInRange(
  userId: string,
  startDate: string,
  endDate: string,
  opts: { includeProfileMeals?: boolean } = {},
): Promise<PlannedMeal[]> {
  return db
    .select({
      id: mealPlanItems.id,
      plannedDate: mealPlanItems.plannedDate,
      mealType: mealPlanItems.mealType,
      servings: mealPlanItems.servings,
      audience: mealPlanItems.audience,
      familyProfileId: mealPlanItems.familyProfileId,
      name: sql<string>`COALESCE(${mealPlanRecipes.title}, ${scannedItems.productName})`,
      calories: sql<
        string | null
      >`COALESCE(${mealPlanRecipes.caloriesPerServing}, ${scannedItems.calories}) * COALESCE(${mealPlanItems.servings}, 1)`,
      recipeId: mealPlanRecipes.id,
      imageUrl: sql<
        string | null
      >`COALESCE(${mealPlanRecipes.imageUrl}, ${scannedItems.imageUrl})`,
      prepTimeMinutes: mealPlanRecipes.prepTimeMinutes,
      cookTimeMinutes: mealPlanRecipes.cookTimeMinutes,
      eaten: sql<boolean>`${exists(
        db
          .select({ id: dailyLogs.id })
          .from(dailyLogs)
          .where(
            and(
              eq(dailyLogs.mealPlanItemId, mealPlanItems.id),
              eq(dailyLogs.userId, userId),
            ),
          ),
      )}`,
    })
    .from(mealPlanItems)
    .leftJoin(
      mealPlanRecipes,
      and(
        eq(mealPlanItems.recipeId, mealPlanRecipes.id),
        eq(mealPlanRecipes.userId, userId),
        isNull(mealPlanRecipes.deletedAt),
      ),
    )
    .leftJoin(
      scannedItems,
      and(
        eq(mealPlanItems.scannedItemId, scannedItems.id),
        eq(scannedItems.userId, userId),
        isNull(scannedItems.discardedAt),
      ),
    )
    .where(
      and(
        eq(mealPlanItems.userId, userId),
        gte(mealPlanItems.plannedDate, startDate),
        lte(mealPlanItems.plannedDate, endDate),
        opts.includeProfileMeals
          ? undefined
          : ne(mealPlanItems.audience, "profile"),
        sql`COALESCE(${mealPlanRecipes.id}, ${scannedItems.id}) IS NOT NULL`,
      ),
    )
    .orderBy(...plannedMealOrder);
}
