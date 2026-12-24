import { z } from "zod";

/**
 * A day of a month in the Coach's calendar (Coach v2 Phase 5). Counts only,
 * never calories: the line under the date says what the user did that day.
 */
export const coachDaySchema = z.object({
  /** `YYYY-MM-DD` where the phone is. */
  date: z.iso.date(),
  /** The Coach chat has messages from this day, so it can be opened there. */
  chat: z.boolean(),
  /** Breakfast, lunch, dinner, snack, and one for foods logged without. */
  meals: z.number().int().nonnegative(),
  /** Recipes put in Saved Items. */
  recipes: z.number().int().nonnegative(),
  /** Meals put in the plan on this day, for any day. */
  planned: z.number().int().nonnegative(),
  /** Grocery lists made. */
  lists: z.number().int().nonnegative(),
});
export type CoachDay = z.infer<typeof coachDaySchema>;

/** GET /api/chat/days: the month's days with anything on them, in order. */
export const coachDaysResponseSchema = z.object({
  days: z.array(coachDaySchema),
});
export type CoachDaysResponse = z.infer<typeof coachDaysResponseSchema>;
