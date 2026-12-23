import { categorizeIngredient } from "@shared/lib/grocery-categories";
import type { CommunityRecipe } from "@shared/schema";
import type { createMealPlanFromSuggestions } from "../storage/meal-plan-recipes-crud";

type PlannedCopy = Parameters<typeof createMealPlanFromSuggestions>[0][number];

/**
 * A community recipe as the user's own copy, planned for one meal: what
 * `createMealPlanFromSuggestions` saves in one transaction. Built from the
 * server's row only. The caller checks that the user may see the recipe.
 */
export function plannedCommunityCopy(
  src: CommunityRecipe,
  planItem: PlannedCopy["planItem"],
) {
  return {
    recipe: {
      userId: planItem.userId,
      title: src.title,
      description: src.description,
      difficulty: src.difficulty,
      servings: src.servings ?? 2,
      instructions: src.instructions,
      imageUrl: src.imageUrl,
      caloriesPerServing: src.caloriesPerServing,
      proteinPerServing: src.proteinPerServing,
      carbsPerServing: src.carbsPerServing,
      fatPerServing: src.fatPerServing,
      dietTags: src.dietTags,
      mealTypes: src.mealTypes.length > 0 ? src.mealTypes : [planItem.mealType],
      sourceType: "community_copy",
    },
    ingredients: src.ingredients.map((ing, idx) => ({
      name: ing.name,
      quantity: ing.quantity || null,
      unit: ing.unit || null,
      category: categorizeIngredient(ing.name),
      displayOrder: idx,
    })),
    planItem,
  } satisfies PlannedCopy;
}
