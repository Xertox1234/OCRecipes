import { useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/query-client";
import { RECIPE_SEARCH_KEYS, isPlannedMealsQuery } from "@/lib/query-keys";

export interface GeneratedMealIngredient {
  name: string;
  quantity: string;
  unit: string;
}

export interface GeneratedMeal {
  mealType: "breakfast" | "lunch" | "dinner" | "snack";
  title: string;
  description: string;
  servings: number;
  prepTimeMinutes: number;
  cookTimeMinutes: number;
  difficulty: "Easy" | "Medium" | "Hard";
  ingredients: GeneratedMealIngredient[];
  instructions: string;
  dietTags: string[];
  caloriesPerServing: number;
  proteinPerServing: number;
  carbsPerServing: number;
  fatPerServing: number;
}

export interface GeneratedDay {
  dayNumber: number;
  meals: GeneratedMeal[];
}

export interface GeneratedMealPlan {
  days: GeneratedDay[];
}

interface GenerateInput {
  days: number;
  startDate: string;
}

interface SaveMealInput {
  mealType: "breakfast" | "lunch" | "dinner" | "snack";
  title: string;
  description?: string;
  servings: number;
  prepTimeMinutes: number;
  cookTimeMinutes: number;
  difficulty?: string;
  ingredients: {
    name: string;
    quantity?: string | null;
    unit?: string | null;
  }[];
  instructions?: string;
  dietTags?: string[];
  caloriesPerServing: number;
  proteinPerServing: number;
  carbsPerServing: number;
  fatPerServing: number;
  plannedDate: string;
}

interface SaveResult {
  saved: number;
  items: { recipeId: number; mealPlanItemId: number }[];
}

export function useGenerateMealPlanFromPantry() {
  return useMutation<GeneratedMealPlan, Error, GenerateInput>({
    mutationFn: async (input) => {
      const res = await apiRequest(
        "POST",
        "/api/meal-plan/generate-from-pantry",
        input,
      );
      return res.json();
    },
    // Its one call site (ReceiptMealPlanScreen) already shows an inline
    // error banner, driven by `mutation.isError`.
    meta: { silentError: true },
  });
}

export function useSaveGeneratedMealPlan() {
  const queryClient = useQueryClient();

  return useMutation<SaveResult, Error, SaveMealInput[]>({
    mutationFn: async (meals) => {
      const res = await apiRequest("POST", "/api/meal-plan/save-generated", {
        meals,
      });
      return res.json();
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ predicate: isPlannedMealsQuery });
      // Each meal was saved as a recipe too.
      void queryClient.invalidateQueries({
        queryKey: RECIPE_SEARCH_KEYS.all,
      });
    },
  });
}
