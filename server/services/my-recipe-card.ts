// server/services/my-recipe-card.ts
/**
 * The card for one of the user's own recipes (Coach v2 Phase 4). The model
 * names it by the id get_my_recipes gave, and never its figures; this reads
 * them for the user.
 */
import type { MyRecipeBlock } from "@shared/schemas/coach-blocks";
import { toTotalTimeMinutes } from "@shared/lib/recipe-time";
import { cutText } from "../lib/cut-text";
import { storage } from "../storage";

/** The longest title, and picture address, a saved card keeps. */
const CARD_TITLE_MAX = 200;
const CARD_IMAGE_URL_MAX = 2000;

/** The database sends decimals as strings. Not stated stays not stated. */
const whole = (figure: string | null) =>
  figure === null ? null : Math.round(Number(figure));

/**
 * The card for one recipe, cut to what a card may hold, since a stored card
 * that doesn't parse is lost whole. Throws when there is no such recipe (not
 * this user's, or deleted), so no card is shown.
 */
export async function buildMyRecipeBlock(
  recipeId: number,
  userId: string,
): Promise<MyRecipeBlock> {
  const recipe = await storage.getMealPlanRecipe(recipeId, userId);
  if (!recipe) {
    throw new Error(`recipe ${recipeId} is not one of this user's recipes`);
  }
  const { imageUrl } = recipe;
  return {
    type: "my_recipe",
    recipe: {
      recipeId: recipe.id,
      title: cutText(recipe.title, CARD_TITLE_MAX),
      calories: whole(recipe.caloriesPerServing),
      protein: whole(recipe.proteinPerServing),
      // One part of the time is not the whole, and 0 is not a time.
      minutes: toTotalTimeMinutes(recipe) || null,
      imageUrl:
        imageUrl && imageUrl.length <= CARD_IMAGE_URL_MAX ? imageUrl : null,
    },
  };
}
