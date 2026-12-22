import { z } from "zod";

/** One logged meal as the app lists it: a name and the totals for what was eaten. */
export const dayLogItemSchema = z.object({
  id: z.number().int().positive(),
  /** The planned meal this log came from ("Log it"), which can be undone. */
  mealPlanItemId: z.number().int().positive().nullable(),
  name: z.string().nullable(),
  mealType: z.string().nullable(),
  servings: z.number(),
  calories: z.number().nullable(),
  protein: z.number().nullable(),
  carbs: z.number().nullable(),
  fat: z.number().nullable(),
  loggedAt: z.iso.datetime(),
});
export type DayLogItem = z.infer<typeof dayLogItemSchema>;

/** A meal planned for the day and not eaten yet. Never part of the day's totals. */
export const dayPlannedMealSchema = z.object({
  /** The meal plan item, which "Log it" confirms. */
  id: z.number().int().positive(),
  name: z.string(),
  mealType: z.string(),
  servings: z.number(),
  calories: z.number().nullable(),
  /** Planned for one family member: not the user's intake, so no "Log it". */
  forFamily: z.boolean(),
});
export type DayPlannedMeal = z.infer<typeof dayPlannedMealSchema>;

/** The most rows of each list a saved day log card keeps. */
export const DAY_LOG_CARD_MAX_ROWS = 40;

/** GET /api/daily-log: a day's logged meals, oldest first, and those still planned. */
export const dayLogResponseSchema = z.object({
  date: z.iso.date(),
  items: z.array(dayLogItemSchema),
  planned: z.array(dayPlannedMealSchema),
});
export type DayLogResponse = z.infer<typeof dayLogResponseSchema>;
