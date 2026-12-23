import { z } from "zod";
import { MEAL_AUDIENCES } from "../constants/family";

/** How many days a week plan covers, its first day included. */
export const WEEK_PLAN_DAYS = 7;

/** The most meals a saved week plan card keeps. */
export const WEEK_PLAN_CARD_MAX_MEALS = 50;

/** One planned meal as the week plan shows it. */
export const weekPlanMealSchema = z.object({
  /** The meal plan item: what a move, "Log it" or a removal acts on. */
  id: z.number().int().positive(),
  plannedDate: z.iso.date(),
  mealType: z.string(),
  name: z.string(),
  servings: z.number(),
  /** For the servings planned; null when the source has none. */
  calories: z.number().nullable(),
  /** The user's own copy of the recipe; null for a scanned food. */
  recipeId: z.number().int().positive().nullable(),
  imageUrl: z.string().nullable(),
  /** Preparation and cooking together; null when the recipe gives neither. */
  minutes: z.number().int().positive().nullable(),
  audience: z.enum(MEAL_AUDIENCES),
  /** The family member it is for; only with a `profile` audience. */
  familyProfileId: z.number().int().positive().nullable(),
  /** Logged with "Log it", so it can't move to another day. */
  eaten: z.boolean(),
});
export type WeekPlanMeal = z.infer<typeof weekPlanMealSchema>;

/** GET /api/meal-plan/week: seven days of planned meals from `startDate`. */
export const weekPlanResponseSchema = z.object({
  startDate: z.iso.date(),
  /** By day, then breakfast, lunch, dinner, snack, then saved position. */
  meals: z.array(weekPlanMealSchema),
});
export type WeekPlanResponse = z.infer<typeof weekPlanResponseSchema>;
