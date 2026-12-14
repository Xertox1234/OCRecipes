/** Share of the day's calorie goal eaten so far, from 0 (empty) to 1 (full). */
export function calorieProgress(consumed: number, goal: number): number {
  if (!(goal > 0)) return 0;
  return Math.min(Math.max(consumed / goal, 0), 1);
}

/** "1,235 of 1,949 kcal": the calorie card's headline. */
export function formatCalorieAmount(consumed: number, goal: number): string {
  return `${Math.round(consumed).toLocaleString()} of ${Math.round(goal).toLocaleString()} kcal`;
}

/**
 * Opacity of the text colour used for an empty progress track: a light wash,
 * stronger on dark where a faint one vanishes against the card.
 */
export function progressTrackOpacity(isDark: boolean): number {
  return isDark ? 0.16 : 0.08;
}
