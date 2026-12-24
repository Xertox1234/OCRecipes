import type { CommunityRecipe } from "@shared/schema";
import { isRecipeSafeForAllergies } from "@shared/constants/allergens";

/**
 * The same "safe for me" rule recipe search applies (recipe-search.ts): a
 * community recipe with no ingredient data, or one unsafe for the user's
 * allergies (an underived cache fails closed), never reaches a Coach card,
 * even if the model names its id from earlier in the chat. The user's own
 * recipes are theirs to plan, as on the Plan tab.
 */
export function isSafeCommunityRecipe(
  r: CommunityRecipe,
  allergies: Parameters<typeof isRecipeSafeForAllergies>[1],
): boolean {
  if (allergies.length === 0) return true;
  return (
    r.ingredients.length > 0 && isRecipeSafeForAllergies(r.allergens, allergies)
  );
}
