export const COOKING_TIME_IDS = ["quick", "moderate", "leisurely"] as const;
export type CookingTimeId = (typeof COOKING_TIME_IDS)[number];
export const COOKING_TIMES: {
  id: CookingTimeId;
  name: string;
  description: string;
}[] = [
  { id: "quick", name: "Quick", description: "Under 30 minutes" },
  { id: "moderate", name: "Moderate", description: "30-60 minutes" },
  { id: "leisurely", name: "Leisurely", description: "1+ hours, no rush" },
];

/**
 * Prompt wording for a stored cooking-time value: the label the user picked
 * plus the real time ("Quick (under 30 minutes)"), so a model is not left to
 * guess what "quick" means. Any other value comes back unchanged.
 */
export function describeCookingTime(value: string): string {
  const time = COOKING_TIMES.find((t) => t.id === value);
  if (!time) return value;
  return `${time.name} (${time.description.charAt(0).toLowerCase()}${time.description.slice(1)})`;
}
