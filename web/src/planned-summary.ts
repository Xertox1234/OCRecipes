import {
  buildWeekGrid,
  countPlannedSlots,
  countTotalSlots,
  getDayWindow,
} from "@shared/lib/meal-plan/grid";

/**
 * "0 of 16 planned" for an empty four-day plan starting on `today`. A stand-in
 * that proves the web app runs the phone's own planner logic from shared/.
 */
export function emptyPlanSummary(today: Date): string {
  const days = buildWeekGrid([], getDayWindow(today, 4), today);
  return `${countPlannedSlots(days)} of ${countTotalSlots(days)} planned`;
}
