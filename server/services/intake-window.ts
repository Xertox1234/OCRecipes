import { addCivilDays, civilDateToInstant } from "../lib/civil-date";
import { storage } from "../storage";
import { isLowIntake } from "./weekly-report/facts";

/** The low-intake guard always judges at least the last week, like the weekly report. */
const GUARD_DAYS = 7;

export interface IntakeDay {
  date: string;
  meals: number;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
}

export interface IntakeWindow {
  from: string;
  to: string;
  goals: {
    calories: number | null;
    protein: number | null;
    carbs: number | null;
    fat: number | null;
  };
  sensitive: boolean;
  /** Exactly `count` days, oldest first, unblanked (callers blank). */
  days: IntakeDay[];
}

/** A goal the user set: an unset or zero goal is no goal. */
function goal(value: number | null | undefined): number | null {
  return value && value > 0 ? value : null;
}

/**
 * The user's intake for `count` days ending at `to`, in their zone, one day
 * at a time so a call holds one database connection. Shared by the Coach's
 * get_intake_history tool and the layout panel so both judge the low-intake
 * guard the same way.
 */
export async function readIntakeWindow(
  userId: string,
  tz: string,
  to: string,
  count: number,
): Promise<IntakeWindow> {
  const from = addCivilDays(to, -(count - 1));

  const user = await storage.getUser(userId);
  const goals = {
    calories: goal(user?.dailyCalorieGoal),
    protein: goal(user?.dailyProteinGoal),
    carbs: goal(user?.dailyCarbsGoal),
    fat: goal(user?.dailyFatGoal),
  };

  const read: IntakeDay[] = [];
  // The guard always sees at least the last week up to `to`, so a short
  // window cannot pick a normal day out of a low stretch.
  const readCount = Math.max(count, GUARD_DAYS);
  const readFrom = addCivilDays(to, -(readCount - 1));
  for (let i = 0; i < readCount; i++) {
    const date = addCivilDays(readFrom, i);
    const s = await storage.getDailySummary(
      userId,
      civilDateToInstant(date, tz),
      tz,
    );
    read.push({
      date,
      meals: Number(s.itemCount) || 0,
      calories: Math.round(Number(s.totalCalories) || 0),
      protein: Math.round(Number(s.totalProtein) || 0),
      carbs: Math.round(Number(s.totalCarbs) || 0),
      fat: Math.round(Number(s.totalFat) || 0),
    });
  }

  const sensitive =
    isLowIntake(read, goals.calories) ||
    isLowIntake(read.slice(-GUARD_DAYS), goals.calories);
  return { from, to, goals, sensitive, days: read.slice(-count) };
}
