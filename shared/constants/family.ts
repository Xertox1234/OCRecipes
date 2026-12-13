// Family planning's plain values and rules, with no zod and no schema import, so
// browser code (the web planner) can use them without bundling drizzle-orm and
// zod. The request schemas built on them stay in shared/types/family.ts.
import type { PremiumFeatures } from "../types/premium";

/** Who a planned meal is for. `profile` means one family profile; see `mealAudienceInputSchema`. */
export const MEAL_AUDIENCES = ["self", "shared", "profile"] as const;
export type MealAudience = (typeof MEAL_AUDIENCES)[number];

export const MAX_FAMILY_PROFILES = 8;
export const FAMILY_NAME_MAX = 50;
export const FAMILY_NOTE_MAX = 200;
export const FAMILY_ALLERGIES_MAX = 30;

/** Family planning is live only with the premium flag AND the user's own switch on. */
export function isFamilyPlanningActive(
  features: Pick<PremiumFeatures, "familyProfiles">,
  profile: { familyPlanningEnabled: boolean } | null | undefined,
): boolean {
  return features.familyProfiles && profile?.familyPlanningEnabled === true;
}
