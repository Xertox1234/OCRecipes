import { useMutation } from "@tanstack/react-query";
import type { RecipeReportReason } from "@shared/constants/recipe-report";
import { apiRequest } from "@/lib/query-client";

/** Report a shared recipe: its id and a reason from the fixed list. */
export function useReportRecipe(recipeId: number) {
  return useMutation({
    mutationFn: async (reason: RecipeReportReason) => {
      await apiRequest("POST", `/api/recipes/${recipeId}/report`, { reason });
    },
    // ReportRecipeButton shows its own error under the reasons.
    meta: { silentError: true },
  });
}
