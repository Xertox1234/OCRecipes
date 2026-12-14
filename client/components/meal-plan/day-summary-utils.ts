/**
 * The day screen's calorie strip: a plain note on where the day stands. Over
 * the goal is stated as a number, never as a warning (the app does not police
 * meals).
 */
export function getCalorieSummaryNote(
  consumed: number,
  goal: number,
): string | null {
  if (goal <= 0) return null;
  const diff = goal - consumed;
  if (diff === 0) return "Goal reached";
  return diff > 0
    ? `${diff.toLocaleString("en-US")} left`
    : `${(-diff).toLocaleString("en-US")} over`;
}

/** Share of the goal eaten, 0 to 1; the bar stays full past the goal. */
export function getCalorieProgress(consumed: number, goal: number): number {
  if (goal <= 0) return 0;
  return Math.min(Math.max(consumed / goal, 0), 1);
}
