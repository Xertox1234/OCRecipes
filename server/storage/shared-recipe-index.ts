import { and, eq } from "drizzle-orm";
import { communityRecipes, type CommunityRecipe } from "@shared/schema";
import { db } from "../db";
import {
  addToIndex,
  communityToSearchable,
  removeFromIndex,
} from "../lib/search-index";

/**
 * Add a recipe to search after an update that shared it. A takedown, unshare or
 * delete may have committed, and left search, since that update, so check again.
 */
export async function addSharedRecipeToIndex(
  recipe: CommunityRecipe,
): Promise<void> {
  addToIndex(communityToSearchable(recipe));
  const [shared] = await db
    .select({ id: communityRecipes.id })
    .from(communityRecipes)
    .where(
      and(
        eq(communityRecipes.id, recipe.id),
        eq(communityRecipes.isPublic, true),
      ),
    );
  if (!shared) removeFromIndex(`community:${recipe.id}`);
}
