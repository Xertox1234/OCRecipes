import { onlineManager, useMutation } from "@tanstack/react-query";
import type { RecipeReportReason } from "@shared/constants/recipe-report";
import { enqueue } from "@/lib/offline-queue";
import { apiRequest } from "@/lib/query-client";

/**
 * Report a shared recipe: its id and a reason from the fixed list. Offline, the
 * report waits in the offline queue and is sent on reconnect (queued true).
 */
export function useReportRecipe(recipeId: number) {
  return useMutation({
    // "always" so this runs offline too; the default would pause it in memory.
    networkMode: "always",
    mutationFn: async (reason: RecipeReportReason) => {
      const endpoint = `/api/recipes/${recipeId}/report`;
      if (!onlineManager.isOnline()) {
        await enqueue({ endpoint, method: "POST", body: { reason } });
        return { queued: true };
      }
      await apiRequest("POST", endpoint, { reason });
      return { queued: false };
    },
    // ReportRecipeButton shows its own error under the reasons.
    meta: { silentError: true },
  });
}
