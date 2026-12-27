/**
 * Calories left today, at the top of the Coach chat (Line stage 3). Over the
 * goal is said as plainly as under it, and without a goal it is what was eaten.
 * Spec: docs/superpowers/specs/2026-12-24-line-redesign-design.md
 */
import { formatStat } from "@/components/kit/display-utils";
import type { DayTotals } from "@shared/schemas/coach-blocks";

export interface CaloriesLeftToday {
  value: number;
  word: "left" | "over" | "eaten";
  spoken: string;
}

export function caloriesLeft(
  totals: DayTotals,
  goals: DayTotals,
): CaloriesLeftToday {
  // From the whole numbers the day log shows, so the two always add up.
  const eaten = Math.round(totals.calories);
  const goal = Math.round(goals.calories);
  const [value, word] =
    goals.calories <= 0
      ? ([eaten, "eaten"] as const)
      : eaten > goal
        ? ([eaten - goal, "over"] as const)
        : ([goal - eaten, "left"] as const);
  return {
    value,
    word,
    spoken: `${formatStat(value)} calories ${word} today`,
  };
}
