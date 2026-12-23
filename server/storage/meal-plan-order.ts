import { type SQL, sql } from "drizzle-orm";
import { type InsertMealPlanItem, mealPlanItems } from "@shared/schema";

/**
 * How planned meals are listed: by day, from breakfast to snack, then by their
 * saved position. `sortOrder` counts within one meal of one day, so it means
 * nothing across them.
 */
export const plannedMealOrder = [
  mealPlanItems.plannedDate,
  sql`array_position(ARRAY['breakfast', 'lunch', 'dinner', 'snack'], ${mealPlanItems.mealType})`,
  mealPlanItems.sortOrder,
  mealPlanItems.createdAt,
  mealPlanItems.id,
];

/** The position after every meal already planned for that meal of that day. */
export function lastPosition(
  slot: Pick<InsertMealPlanItem, "userId" | "plannedDate" | "mealType">,
): SQL<number> {
  return sql<number>`(
    SELECT COALESCE(MAX(planned.sort_order), -1) + 1
    FROM ${mealPlanItems} AS planned
    WHERE planned.user_id = ${slot.userId}
      AND planned.planned_date = ${slot.plannedDate}
      AND planned.meal_type = ${slot.mealType}
  )`;
}
