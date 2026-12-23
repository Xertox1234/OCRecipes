import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { isPausedWithoutData } from "@/components/empty-state-utils";
import { apiRequest } from "@/lib/query-client";
import {
  cookCards,
  ingredientLine,
  type CookCard,
  type CookIngredient,
} from "@/lib/cook-mode-utils";
import { parseFraction, scaleIngredientQuantity } from "@/lib/serving-scale";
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
  /** The servings the steps' own words are for, when the amounts are not. */
  scaledFrom: number | null;
  isLoading: boolean;
  /** Not read yet, and it can't be until the phone is online again. */
  isOffline: boolean;
  isError: boolean;
  refetch: () => void;
}

/**
 * An amount at the recipe's own size: "250.00" reads "250" and "0.50" reads
 * "1/2", but nothing is rounded ("0.04" is not "0").
 */
function ownAmount(stored: string | number, tidy: string): string {
  const value = Number(stored);
  // Written as a fraction already.
  if (Number.isNaN(value)) return tidy;
  const shown = parseFraction(tidy);
  return shown !== null && Math.abs(shown - value) < 0.001
    ? tidy
    : String(value);
}

/**
 * The recipe cook mode pages through. Reads the same two endpoints, under
 * the same query keys, as the recipe page, so a recipe opened from there is
 * already in the cache. `servings` scales the amounts; without it they are the
 * recipe's own. One that states no servings counts from 1, as its page does.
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

  const { cards, ingredients, scaledFrom } = useMemo(() => {
    const data = recipeType === "mealPlan" ? mealPlanData : communityData;
    if (!data) return { cards: [], ingredients: [], scaledFrom: null };
    const own = (data.ingredients ?? []) as CookIngredient[];
    const base = data.servings || 1;
    const ratio = servings ? servings / base : 1;
    const amounts = own.map((i) => {
      const { scaled } = scaleIngredientQuantity(i.quantity, ratio);
      if (scaled !== null && i.quantity != null) {
        const quantity = ratio === 1 ? ownAmount(i.quantity, scaled) : scaled;
        return { ...i, quantity };
      }
      // "2-3" stays as it is, and says so; "a pinch" needs no word.
      return ratio !== 1 && /\p{N}/u.test(String(i.quantity ?? ""))
        ? { ...i, name: `${i.name.trim()} (not adjusted)` }
        : i;
    });
    return {
      cards: cookCards({
        ingredients: amounts,
        instructions: data.instructions ?? [],
        details:
          recipeType === "community"
            ? ((communityData?.instructionDetails as (string | null)[]) ?? [])
            : [],
      }),
      ingredients: amounts.map((i, n) => ({
        name: own[n].name,
        line: ingredientLine(i),
      })),
      scaledFrom: ratio === 1 ? null : base,
    };
  }, [recipeType, communityData, mealPlanData, servings]);

  return {
    title: query.data?.title ?? null,
    cards,
    ingredients,
    scaledFrom,
    isLoading: query.isLoading,
    isOffline: isPausedWithoutData(query.fetchStatus, query.data !== undefined),
    isError: query.isError,
    refetch: () => void query.refetch(),
  };
}
