/**
 * What the Coach's day log card shows (Coach v2 Phase 4, step 3). Over a goal
 * looks the same as under it, and a missing goal leaves the amount alone.
 * Spec: docs/superpowers/specs/2026-12-22-coach-v2-phase4-mini-apps-design.md
 */
import { formatStat, type MacroKey } from "@/components/kit/display-utils";
import { caloriesLeft } from "../calories-left-utils";
import type { DayTotals } from "@shared/schemas/coach-blocks";
import type { DayLogItem, DayPlannedMeal } from "@shared/schemas/day-log";

export interface DayLogHead {
  /** "1,155" */
  calories: string;
  /** "of 2,100"; null without a goal. */
  goal: string | null;
  /** How full the bar is, 0 to 1. */
  fraction: number;
  spoken: string;
  macros: {
    key: MacroKey;
    label: string;
    value: number;
    /** "/ 130 g", or "g" without a goal. */
    unit: string;
    spokenUnit: string;
  }[];
}

const MACROS: { key: MacroKey; label: string }[] = [
  { key: "protein", label: "Protein" },
  { key: "carbs", label: "Carbs" },
  { key: "fat", label: "Fat" },
];

export function dayLogHead(totals: DayTotals, goals: DayTotals): DayLogHead {
  const calories = formatStat(totals.calories);
  const hasGoal = goals.calories > 0;
  const goal = hasGoal ? `of ${formatStat(goals.calories)}` : null;
  return {
    calories,
    goal,
    fraction: hasGoal ? Math.min(totals.calories / goals.calories, 1) : 0,
    spoken: [calories, goal, "calories"].filter(Boolean).join(" "),
    macros: MACROS.map(({ key, label }) => {
      const target = goals[key] > 0 ? formatStat(goals[key]) : null;
      return {
        key,
        label,
        value: totals[key],
        unit: target ? `/ ${target} g` : "g",
        spokenUnit: target ? `of ${target} grams` : "grams",
      };
    }),
  };
}

export interface DayCardHead {
  value: number;
  /** "1,170 left", "120 over", "830 cal". */
  word: "left" | "over" | "cal";
  detail: string;
  spoken: string;
}

/**
 * The day card's row. Only today has calories "left": another day is named,
 * with what was eaten. `title` is the day's own ("Today so far").
 */
export function dayCardHead(
  totals: DayTotals,
  goals: DayTotals,
  title: string,
  isToday: boolean,
): DayCardHead {
  const { calories, goal, spoken } = dayLogHead(totals, goals);
  if (isToday && goal) {
    const { value, word } = caloriesLeft(totals, goals);
    return {
      value,
      word: word === "over" ? "over" : "left",
      detail: `${calories} ${goal} cal`,
      spoken: `${title}. ${formatStat(value)} calories ${word}, ${spoken}`,
    };
  }
  return {
    value: Math.round(totals.calories),
    word: "cal",
    detail: goal ? `${title} · goal ${formatStat(goals.calories)} cal` : title,
    spoken: `${title}. ${spoken}`,
  };
}

export interface DayLogRow {
  /**
   * A planned meal and its log share a key, so the row stays in place (and
   * keeps a screen reader's focus) when "Log it" turns into "Undo".
   */
  key: string;
  planItemId: number | null;
  eaten: boolean;
  name: string;
  /** "Breakfast", "Dinner · planned, 520 cal". */
  caption: string | null;
  /** A logged meal's calories. A planned meal's are in its caption. */
  calories: string | null;
  spoken: string;
  action: "log" | "undo" | null;
}

/** "breakfast" → "Breakfast". */
function mealLabel(mealType: string | null): string | null {
  return mealType ? mealType.charAt(0).toUpperCase() + mealType.slice(1) : null;
}

function spokenRow(parts: (string | null)[]): string {
  return parts.filter(Boolean).join(", ");
}

/**
 * The day's meals, then those still planned. `canAct`: this is today's card
 * and it may act. "Log it" records the meal as eaten now, so another day's
 * card never offers it; a family member's meal is not the user's intake.
 */
export function dayLogRows(
  items: readonly DayLogItem[],
  planned: readonly DayPlannedMeal[],
  canAct: boolean,
): DayLogRow[] {
  const logged = items.map((item): DayLogRow => {
    const name = item.name ?? "Logged food";
    const meal = mealLabel(item.mealType);
    const calories = item.calories === null ? null : formatStat(item.calories);
    return {
      key:
        item.mealPlanItemId === null
          ? `log-${item.id}`
          : `plan-${item.mealPlanItemId}`,
      planItemId: item.mealPlanItemId,
      eaten: true,
      name,
      caption: meal,
      calories,
      spoken: spokenRow([meal, name, calories && `${calories} calories`]),
      action: canAct && item.mealPlanItemId !== null ? "undo" : null,
    };
  });
  const ahead = planned.map((meal): DayLogRow => {
    const calories = meal.calories === null ? null : formatStat(meal.calories);
    const status = meal.forFamily ? "planned for family" : "planned";
    const label = mealLabel(meal.mealType);
    return {
      key: `plan-${meal.id}`,
      planItemId: meal.id,
      eaten: false,
      name: meal.name,
      caption: `${label} · ${status}${calories ? `, ${calories} cal` : ""}`,
      calories: null,
      spoken: spokenRow([
        label,
        status,
        meal.name,
        calories && `${calories} calories`,
      ]),
      action: canAct && !meal.forFamily ? "log" : null,
    };
  });
  return [...logged, ...ahead];
}

/**
 * One part's meals. `held` are the keys it had when a meal in it was logged
 * or undone: that meal stays where it was pressed, with its way back.
 */
export function partRows(
  rows: readonly DayLogRow[],
  eaten: boolean,
  held: readonly string[],
): DayLogRow[] {
  const stays = held.flatMap((key) => rows.find((r) => r.key === key) ?? []);
  const others = rows.filter((r) => r.eaten === eaten && !stays.includes(r));
  return [...stays, ...others];
}
