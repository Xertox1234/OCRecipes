// server/services/day-log.ts
/**
 * A day as a list (Coach v2 Phase 4): what was logged, by name, and what was
 * planned but not eaten. One read serves the route that keeps the Coach's day
 * log card current and the snapshot saved in the card, so they agree.
 */
import {
  DAY_LOG_CARD_MAX_ROWS,
  type DayLogResponse,
} from "@shared/schemas/day-log";
import type { DayLogBlock } from "@shared/schemas/coach-blocks";
import { civilDateToInstant } from "../lib/civil-date";
import { cutText } from "../lib/cut-text";
import { storage } from "../storage";
import { buildDayProgressBlock } from "./day-progress";

/** The longest meal name a saved card keeps. */
const CARD_NAME_MAX = 200;

/** A nutrient as a number: the database's sums can arrive as strings. */
const amount = (value: number | string | null) =>
  value === null ? null : Number(value);
/** Servings as a number; a row without them is one serving. */
const portion = (value: string | null) => (value === null ? 1 : Number(value));

/** The user's day `date` (`YYYY-MM-DD` in `tz`), as GET /api/daily-log sends it. */
export async function readDayLog(
  userId: string,
  date: string,
  tz: string,
): Promise<DayLogResponse> {
  const [logs, planned] = await Promise.all([
    storage.getDailyLogItems(userId, civilDateToInstant(date, tz), tz),
    storage.getUneatenPlannedMeals(userId, date),
  ]);
  return {
    date,
    items: logs.map((log) => ({
      id: log.id,
      mealPlanItemId: log.mealPlanItemId,
      name: log.name,
      mealType: log.mealType,
      servings: portion(log.servings),
      calories: amount(log.calories),
      protein: amount(log.protein),
      carbs: amount(log.carbs),
      fat: amount(log.fat),
      loggedAt: log.loggedAt.toISOString(),
    })),
    planned: planned.map((meal) => ({
      id: meal.id,
      name: meal.name,
      mealType: meal.mealType,
      servings: portion(meal.servings),
      calories: amount(meal.calories),
      forFamily: meal.forFamily,
    })),
  };
}

/**
 * The day log card for a reply that asked for the day's card: the day
 * progress card's date, totals and goals, with the day's meals. Long lists
 * and names are cut to what a card may hold; the totals still count every
 * meal, and the app's own read brings the full lists.
 */
export async function buildDayLogBlock(
  ...[day, ctx]: Parameters<typeof buildDayProgressBlock>
): Promise<DayLogBlock> {
  const { date, snapshot } = await buildDayProgressBlock(day, ctx);
  const { items, planned } = await readDayLog(ctx.userId, date, ctx.tz);
  return {
    type: "day_log",
    date,
    snapshot: {
      ...snapshot,
      items: items.slice(0, DAY_LOG_CARD_MAX_ROWS).map((item) => ({
        ...item,
        name: item.name && cutText(item.name, CARD_NAME_MAX),
      })),
      planned: planned.slice(0, DAY_LOG_CARD_MAX_ROWS).map((meal) => ({
        ...meal,
        name: cutText(meal.name, CARD_NAME_MAX),
      })),
    },
  };
}
