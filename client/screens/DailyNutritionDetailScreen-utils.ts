export interface MacroBarState {
  /** Bar fill, 0–1. A goal that is passed shows a full bar. */
  progress: number;
  /** Whole grams past the goal; 0 when at or under it, or with no goal. */
  overBy: number;
  valueText: string;
  a11yLabel: string;
}

/**
 * State for one macro bar on Today's Nutrition. Going over a goal is stated
 * plainly ("5g over") with no warning tone: the app reports, it doesn't judge.
 */
export function getMacroBarState(
  label: string,
  current: number,
  goal: number,
): MacroBarState {
  const grams = Math.round(current);
  if (!(goal > 0)) {
    return {
      progress: 0,
      overBy: 0,
      valueText: "No goal set",
      a11yLabel: `${label}: ${grams} grams, no goal set`,
    };
  }
  const goalGrams = Math.round(goal);
  const overBy = Math.max(grams - goalGrams, 0);
  const progress = Math.min(Math.max(current / goal, 0), 1);
  const base = `${grams}g / ${goalGrams}g`;
  const a11yBase = `${label}: ${grams} grams of ${goalGrams} gram goal`;
  return {
    progress,
    overBy,
    valueText: overBy > 0 ? `${base} · ${overBy}g over` : base,
    a11yLabel: overBy > 0 ? `${a11yBase}, ${overBy} grams over` : a11yBase,
  };
}

/** The line under the calorie ring; never shows a negative "remaining". */
export function getRemainingCaloriesText(remaining: number): string {
  const value = Math.round(remaining);
  if (value > 0) return `${value.toLocaleString("en-US")} calories remaining`;
  if (value < 0)
    return `${Math.abs(value).toLocaleString("en-US")} calories over`;
  return "Calorie goal reached";
}
