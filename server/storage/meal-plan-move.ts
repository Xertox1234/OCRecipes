import { and, eq, max } from "drizzle-orm";
import { type MealPlanItem, mealPlanItems } from "@shared/schema";
import { db } from "../db";
import { isMealPlanItemConfirmed } from "./meal-plan-items";

export type MoveMealPlanItemResult =
  | { status: "not_found" }
  | { status: "confirmed" }
  | { status: "moved"; item: MealPlanItem };

/**
 * Moves a planned meal to another day (`YYYY-MM-DD`). It stays the same meal of
 * the day and goes after whatever is already planned there.
 *
 * Refuses an item that is not the user's ("not_found") and a meal already
 * logged ("confirmed": the log belongs to the day it was planned for). The row
 * is locked FOR UPDATE and `createMealPlanConfirmLog` locks it FOR SHARE: a
 * "Log it" that lands first refuses the move, and one that lands second logs
 * the moved meal.
 */
export async function moveMealPlanItem(
  id: number,
  userId: string,
  plannedDate: string,
): Promise<MoveMealPlanItemResult> {
  return db.transaction(async (tx) => {
    const own = and(eq(mealPlanItems.id, id), eq(mealPlanItems.userId, userId));
    const [item] = await tx
      .select()
      .from(mealPlanItems)
      .where(own)
      .for("update");
    if (!item) return { status: "not_found" };
    if (await isMealPlanItemConfirmed(id, userId, tx)) {
      return { status: "confirmed" };
    }
    if (item.plannedDate === plannedDate) return { status: "moved", item };

    const [slot] = await tx
      .select({ last: max(mealPlanItems.sortOrder) })
      .from(mealPlanItems)
      .where(
        and(
          eq(mealPlanItems.userId, userId),
          eq(mealPlanItems.plannedDate, plannedDate),
          eq(mealPlanItems.mealType, item.mealType),
        ),
      );
    const [moved] = await tx
      .update(mealPlanItems)
      .set({ plannedDate, sortOrder: (slot?.last ?? -1) + 1 })
      .where(own)
      .returning();
    return { status: "moved", item: moved };
  });
}
