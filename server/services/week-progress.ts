// server/services/week-progress.ts
/**
 * The week progress card (Coach roadmap T3, living blocks). The model asks
 * for one with `{ "type": "week_progress" }` and never writes its numbers:
 * the server stores the user's calendar date for today, the last of the
 * seven days, with each day's calories as they are now for the app to show
 * until its own read of the week arrives. The app then keeps it current.
 */
import { storage } from "../storage";
import {
  addCivilDays,
  civilDateString,
  civilDateToInstant,
} from "../lib/civil-date";
import { DEFAULT_NUTRITION_GOALS } from "@shared/constants/nutrition";
import type { WeekProgressBlock } from "@shared/schemas/coach-blocks";

/** A total as a number: the database's sums can arrive as strings. */
function total(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/**
 * The calories and protein of `endDate` and the days before it, `count` in
 * all, oldest first, in the user's zone: each day is the same read as
 * /api/daily-summary, so the card and Home add a day up the same way. One day
 * at a time, so a card holds one database connection, not most of the pool's
 * ten.
 */
export async function readDays(
  userId: string,
  endDate: string,
  tz: string,
  count: number,
): Promise<{ calories: number[]; protein: number[] }> {
  const calories: number[] = [];
  const protein: number[] = [];
  for (let back = count - 1; back >= 0; back--) {
    const date = addCivilDays(endDate, -back);
    const summary = await storage.getDailySummary(
      userId,
      civilDateToInstant(date, tz),
      tz,
    );
    calories.push(total(summary.totalCalories));
    protein.push(total(summary.totalProtein));
  }
  return { calories, protein };
}

/** The calories of `endDate` and the six days before it, oldest first. */
export async function readWeekCalories(
  userId: string,
  endDate: string,
  tz: string,
): Promise<number[]> {
  return (await readDays(userId, endDate, tz, 7)).calories;
}

export async function buildWeekProgressBlock(ctx: {
  userId: string;
  tz: string;
  now?: Date;
  user: { dailyCalorieGoal: number | null };
}): Promise<WeekProgressBlock> {
  const endDate = civilDateString(ctx.now ?? new Date(), ctx.tz);
  return {
    type: "week_progress",
    endDate,
    snapshot: {
      calories: await readWeekCalories(ctx.userId, endDate, ctx.tz),
      // An unset calorie goal is the app's default, as the day card reads it.
      calorieGoal:
        ctx.user.dailyCalorieGoal || DEFAULT_NUTRITION_GOALS.calories,
    },
  };
}
