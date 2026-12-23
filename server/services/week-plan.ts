// server/services/week-plan.ts
/**
 * Seven days of planned meals (Coach v2 Phase 4), for the week plan card and
 * the full-height week.
 */
import type { WeekPlanBlock } from "@shared/schemas/coach-blocks";
import {
  WEEK_PLAN_CARD_MAX_MEALS,
  WEEK_PLAN_DAYS,
  type WeekPlanResponse,
} from "@shared/schemas/week-plan";
import { addCivilDays, civilDateString } from "../lib/civil-date";
import { cutText } from "../lib/cut-text";
import { storage } from "../storage";

/** The longest meal name, and picture address, a saved card keeps. */
const CARD_NAME_MAX = 200;
const CARD_IMAGE_URL_MAX = 2000;

/**
 * The meals planned for the seven days from `startDate` (`YYYY-MM-DD`), as
 * GET /api/meal-plan/week sends them. Meals planned for one family member are
 * left out unless the caller asks: only that route does, for the user's own
 * screen, and nothing built for the Coach may.
 */
export async function readWeekPlan(
  userId: string,
  startDate: string,
  opts: { includeProfileMeals?: boolean } = {},
): Promise<WeekPlanResponse> {
  const planned = await storage.getPlannedMealsInRange(
    userId,
    startDate,
    addCivilDays(startDate, WEEK_PLAN_DAYS - 1),
    opts,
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

/**
 * The week plan card for a reply that asked for it: the user's today and the
 * six days after it. Cut to what a card may hold, since a stored card that
 * doesn't parse is lost whole; the app's own read brings the full plan. Never
 * holds a meal planned for one family member, since a saved card is described
 * to the model on later turns.
 */
export async function buildWeekPlanBlock(ctx: {
  userId: string;
  tz: string;
  now?: Date;
}): Promise<WeekPlanBlock> {
  const { startDate, meals } = await readWeekPlan(
    ctx.userId,
    civilDateString(ctx.now ?? new Date(), ctx.tz),
  );
  return {
    type: "week_plan",
    startDate,
    snapshot: {
      meals: meals.slice(0, WEEK_PLAN_CARD_MAX_MEALS).map((meal) => ({
        ...meal,
        name: cutText(meal.name, CARD_NAME_MAX),
        imageUrl:
          meal.imageUrl && meal.imageUrl.length <= CARD_IMAGE_URL_MAX
            ? meal.imageUrl
            : null,
      })),
    },
  };
}
