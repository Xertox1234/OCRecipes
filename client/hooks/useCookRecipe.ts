import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/query-client";
import {
  cookCards,
  ingredientLine,
  type CookCard,
  type CookIngredient,
} from "@/lib/cook-mode-utils";
import { scaleIngredientQuantity } from "@/lib/serving-scale";
import type {
  CommunityRecipe,
  MealPlanRecipe,
  RecipeIngredient,
} from "@shared/schema";

type MealPlanRecipeWithIngredients = MealPlanRecipe & {
  ingredients: RecipeIngredient[];
};

export interface CookRecipe {
  title: string | null;
  /** Empty while loading, on an error, and for a recipe with no steps. */
  cards: CookCard[];
  /** Each ingredient's name, and its line with the amount. */
  ingredients: { name: string; line: string }[];
  isLoading: boolean;
  isError: boolean;
  refetch: () => void;
}

/**
 * The recipe cook mode pages through. Reads the same two endpoints, under
 * the same query keys, as the recipe page, so a recipe opened from there is
 * already in the cache. `servings` scales the amounts; without it, or for a
 * recipe that states none, they are the recipe's own.
 */
export function useCookRecipe(
  recipeId: number,
  recipeType: "community" | "mealPlan",
  servings: number | null = null,
): CookRecipe {
  const community = useQuery<CommunityRecipe>({
    queryKey: [`/api/recipes/${recipeId}`],
    enabled: recipeType === "community" && recipeId > 0,
  });
  const mealPlan = useQuery<MealPlanRecipeWithIngredients>({
    queryKey: ["/api/meal-plan/recipes", recipeId],
    queryFn: async () => {
      const res = await apiRequest("GET", `/api/meal-plan/recipes/${recipeId}`);
      return res.json();
    },
    enabled: recipeType === "mealPlan" && recipeId > 0,
    // The screen shows its own error state (as the recipe page does).
    meta: { silentError: true },
  });

  const query = recipeType === "community" ? community : mealPlan;
  const communityData = community.data;
  const mealPlanData = mealPlan.data;

  const { cards, ingredients } = useMemo(() => {
    const data = recipeType === "mealPlan" ? mealPlanData : communityData;
    if (!data) return { cards: [], ingredients: [] };
    const own = (data.ingredients ?? []) as CookIngredient[];
    const ratio = servings && data.servings ? servings / data.servings : 1;
    const amounts =
      ratio === 1
        ? own
        : own.map((i) => ({
            ...i,
            quantity:
              scaleIngredientQuantity(i.quantity, ratio).scaled ?? i.quantity,
          }));
    return {
      cards: cookCards({
        ingredients: amounts,
        instructions: data.instructions ?? [],
        details:
          recipeType === "community"
            ? ((communityData?.instructionDetails as (string | null)[]) ?? [])
            : [],
      }),
      ingredients: amounts.map((i) => ({
        name: i.name,
        line: ingredientLine(i),
      })),
    };
  }, [recipeType, communityData, mealPlanData, servings]);

  return {
    title: query.data?.title ?? null,
    cards,
    ingredients,
    isLoading: query.isLoading,
    isError: query.isError,
    refetch: () => void query.refetch(),
  };
}
