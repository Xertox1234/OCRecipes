import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  cancelHistoryLists,
  restoreHistoryLists,
  updateHistoryLists,
} from "@/lib/history-list-cache";
import {
  TOGGLE_FAVOURITE_ITEM_KEY,
  toggleFavouriteItemFn,
  settleFavouriteItemToggle,
} from "@/lib/mutation-defaults";
import type { ScannedItemResponse } from "@/types/api";

/**
 * Hook to toggle favourite status on a scanned item.
 * Optimistic: flips the heart in both History lists and on the item's
 * detail page, and rolls all three back on error.
 */
export function useToggleFavourite() {
  const queryClient = useQueryClient();

  return useMutation({
    // Durable across a restart: the key + mutationFn are registered in
    // client/lib/mutation-defaults.ts.
    mutationKey: TOGGLE_FAVOURITE_ITEM_KEY,
    mutationFn: toggleFavouriteItemFn,
    onMutate: async (itemId: number) => {
      await cancelHistoryLists(queryClient);

      const previousData = updateHistoryLists(queryClient, (old) => ({
        ...old,
        pages: old.pages.map((page) => ({
          ...page,
          items: page.items.map((item) =>
            item.id === itemId
              ? { ...item, isFavourited: !item.isFavourited }
              : item,
          ),
        })),
      }));

      // The item detail page reads the item on its own key; flip its heart
      // at tap too.
      const detailKey = ["/api/scanned-items", itemId];
      await queryClient.cancelQueries({ queryKey: detailKey, exact: true });
      const previousDetail =
        queryClient.getQueryData<ScannedItemResponse>(detailKey);
      if (previousDetail) {
        queryClient.setQueryData<ScannedItemResponse>(detailKey, {
          ...previousDetail,
          isFavourited: !previousDetail.isFavourited,
        });
      }

      return { previousData, previousDetail };
    },
    onError: (_err, itemId, context) => {
      restoreHistoryLists(queryClient, context?.previousData);
      if (context?.previousDetail) {
        queryClient.setQueryData(
          ["/api/scanned-items", itemId],
          context.previousDetail,
        );
      }
    },
    onSettled: () => settleFavouriteItemToggle(queryClient),
    // Reviewed for the global mutation net (2026-09-25): no opt-out — its
    // call sites (useHistoryData.handleFavourite and ItemDetailScreen)
    // show no visible failure feedback beyond this rollback, so the global
    // toast is a genuine improvement here.
  });
}
