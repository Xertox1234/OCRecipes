/**
 * The full week's days and meals (Coach v2 Phase 4, step 5).
 * Spec: docs/superpowers/specs/2026-12-22-coach-v2-phase4-mini-apps-design.md
 */
import { formatStat } from "@/components/kit/display-utils";
import { toLocalDateString } from "@shared/lib/date";
import { getAudienceLabel } from "@shared/lib/meal-plan/family";
import type { FamilyProfile } from "@shared/schema";
import { WEEK_PLAN_DAYS, type WeekPlanMeal } from "@shared/schemas/week-plan";
import { localDate } from "./blocks/day-progress-utils";

export interface FullWeekMeal {
  id: number;
  /** The day it is planned for, `YYYY-MM-DD`. */
  date: string;
  name: string;
  imageUrl: string | null;
  /** "Dinner · 520 cal" */
  detail: string;
  /** "for Ivy · eaten"; null for the user's own meal, not eaten yet. */
  note: string | null;
  spoken: string;
  /** Its log belongs to that day, so it cannot move. */
  eaten: boolean;
}

export interface FullWeekDay {
  date: string;
  /** "Tue" */
  weekday: string;
  /** "22" */
  day: string;
  isToday: boolean;
  /** "Today, Tuesday, December 22" */
  spoken: string;
  meals: FullWeekMeal[];
}

const format = (date: Date, options: Intl.DateTimeFormatOptions) =>
  date.toLocaleDateString("en-US", options);

/** "Friday" for a `YYYY-MM-DD` day. */
export function longWeekday(date: string): string {
  return format(localDate(date), { weekday: "long" });
}

function dayAfter(today: string, days: number): Date {
  const date = localDate(today);
  date.setDate(date.getDate() + days);
  return date;
}

/** The last of the plan's days from `today`, `YYYY-MM-DD`. */
export function lastPlanDay(today: string): string {
  return toLocalDateString(dayAfter(today, WEEK_PLAN_DAYS - 1));
}

function weekMeal(meal: WeekPlanMeal, profiles: FamilyProfile[]): FullWeekMeal {
  const type = meal.mealType.charAt(0).toUpperCase() + meal.mealType.slice(1);
  const calories = meal.calories === null ? null : formatStat(meal.calories);
  const audience =
    getAudienceLabel(meal, profiles) ??
    // The profile is gone or not loaded: still not the user's own meal.
    (meal.audience === "profile" ? "for a family member" : null);
  const notes = [audience, meal.eaten ? "eaten" : null].filter(Boolean);
  return {
    id: meal.id,
    date: meal.plannedDate,
    eaten: meal.eaten,
    name: meal.name,
    imageUrl: meal.imageUrl,
    detail: calories ? `${type} · ${calories} cal` : type,
    note: notes.join(" · ") || null,
    spoken: [type, meal.name, calories && `${calories} calories`, ...notes]
      .filter(Boolean)
      .join(", "),
  };
}

/** The seven days from `today`, each with its meals in the server's order. */
export function fullWeekDays(
  meals: readonly WeekPlanMeal[],
  today: string,
  profiles: FamilyProfile[],
): FullWeekDay[] {
  return Array.from({ length: WEEK_PLAN_DAYS }, (_, i) => {
    const day = dayAfter(today, i);
    const date = toLocalDateString(day);
    const spoken = format(day, {
      weekday: "long",
      month: "long",
      day: "numeric",
    });
    return {
      date,
      weekday: format(day, { weekday: "short" }),
      day: String(day.getDate()),
      isToday: i === 0,
      spoken: i === 0 ? `Today, ${spoken}` : spoken,
      meals: meals
        .filter((meal) => meal.plannedDate === date)
        .map((meal) => weekMeal(meal, profiles)),
    };
  });
}

/** "Dec 22 to 28", "Dec 29 to Jan 4": the seven days from `today`. */
export function weekRange(today: string): string {
  const first = dayAfter(today, 0);
  const last = dayAfter(today, WEEK_PLAN_DAYS - 1);
  const short = { month: "short", day: "numeric" } as const;
  const end =
    first.getMonth() === last.getMonth()
      ? String(last.getDate())
      : format(last, short);
  return `${format(first, short)} to ${end}`;
}

/** Where a day is drawn, from the top of the week. */
export interface DayRow {
  date: string;
  top: number;
  height: number;
}

/** The day at `y` from the top of the week; the gap under a day is its own. */
export function dayAt(
  rows: readonly (DayRow | undefined)[],
  y: number,
): string | null {
  "worklet";
  let day: DayRow | undefined;
  for (const row of rows) if (row && y >= row.top) day = row;
  if (!day) return null;
  const last = rows[rows.length - 1] === day;
  return last && y > day.top + day.height ? null : day.date;
}

const EDGE = 72;

/**
 * How fast a list `height` tall scrolls for a finger at `y`: from -1 (up, at
 * its top edge) through 0 to 1 (down, at its bottom edge).
 */
export function edgeSpeed(y: number, height: number): number {
  "worklet";
  if (y < EDGE) return Math.max(-1, (y - EDGE) / EDGE);
  if (y > height - EDGE) return Math.min(1, (y - height + EDGE) / EDGE);
  return 0;
}
