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

/** GET /api/daily-log: a day's logged meals, oldest first. */
export const dayLogResponseSchema = z.object({
  date: z.iso.date(),
  items: z.array(dayLogItemSchema),
});
export type DayLogResponse = z.infer<typeof dayLogResponseSchema>;
