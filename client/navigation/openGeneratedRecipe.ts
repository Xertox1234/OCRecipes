import { navigationRef } from "@/navigation/navigationRef";

/**
 * Open a generated recipe from anywhere. `FeaturedRecipeDetail` is a
 * ROOT-stack screen, so the bare form reaches it from the tabs and from
 * under the photo-analysis modal alike (a generated recipe is a community
 * recipe — the same route Saved items uses).
 */
export function openGeneratedRecipe(recipeId: number): void {
  if (!navigationRef.isReady()) return;
  navigationRef.navigate("FeaturedRecipeDetail", {
    recipeId,
    recipeType: "community",
  });
}
