// server/services/week-plan.ts
/**
 * Seven days of planned meals (Coach v2 Phase 4), for the week plan card and
 * the full-height week.
 */
import type { PremiumFeatures } from "@shared/types/premium";
import {
  WEEK_PLAN_DAYS,
  type WeekPlanResponse,
} from "@shared/schemas/week-plan";
import { addCivilDays } from "../lib/civil-date";
import { storage } from "../storage";
import { getFamilyContext } from "./family-context";

/**
 * The meals planned for the seven days from `startDate` (`YYYY-MM-DD`), as
 * GET /api/meal-plan/week sends them. One family member's meals are there only
 * while family planning is on, as on the Plan screen.
 */
export async function readWeekPlan(
  userId: string,
  startDate: string,
  features: PremiumFeatures,
): Promise<WeekPlanResponse> {
  const family = await getFamilyContext(userId, features);
  const planned = await storage.getPlannedMealsInRange(
    userId,
    startDate,
    addCivilDays(startDate, WEEK_PLAN_DAYS - 1),
    { includeProfileMeals: family.active },
  );
  return {
    startDate,
    meals: planned.map(
      ({ prepTimeMinutes, cookTimeMinutes, servings, calories, ...meal }) => ({
        ...meal,
        // The database sends decimals as strings; a row without servings is one.
        servings: servings === null ? 1 : Number(servings),
        calories: calories === null ? null : Number(calories),
        minutes: (prepTimeMinutes ?? 0) + (cookTimeMinutes ?? 0) || null,
      }),
    ),
  };
}
