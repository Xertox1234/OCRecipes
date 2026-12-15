import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest, type MutationErrorMeta } from "@/lib/query-client";
import {
  TOGGLE_GROCERY_ITEM_KEY,
  toggleGroceryItemFn,
  settleGroceryToggle,
} from "@/lib/mutation-defaults";
import type { GroceryList, GroceryListItem } from "@shared/schema";

type GroceryListWithItems = GroceryList & { items: GroceryListItem[] };

export function useGroceryLists() {
  return useQuery<GroceryList[]>({
    queryKey: ["/api/meal-plan/grocery-lists"],
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/meal-plan/grocery-lists");
      return res.json();
    },
  });
}

export function useGroceryListDetail(listId: number) {
  return useQuery<GroceryListWithItems>({
    queryKey: ["/api/meal-plan/grocery-lists", listId],
    queryFn: async () => {
      const res = await apiRequest(
        "GET",
        `/api/meal-plan/grocery-lists/${listId}`,
      );
      return res.json();
    },
    enabled: listId > 0,
  });
}

/**
 * `meta` is threaded (not hardcoded): GroceryListPickerModal already shows
 * an Alert on failure and should opt out, but GroceryListsScreen's
 * `handleGenerate` has no error handling at all — the global net should
 * still cover it.
 */
export function useCreateGroceryList(meta?: MutationErrorMeta) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (params: {
      startDate: string;
      endDate: string;
      title?: string;
    }): Promise<GroceryListWithItems> => {
      const res = await apiRequest(
        "POST",
        "/api/meal-plan/grocery-lists",
        params,
      );
      return res.json();
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ["/api/meal-plan/grocery-lists"],
      });
    },
    meta,
  });
}

export function useToggleGroceryItem() {
  const queryClient = useQueryClient();

  return useMutation({
    // Durable across a restart: the key + mutationFn are registered in
    // client/lib/mutation-defaults.ts.
    mutationKey: TOGGLE_GROCERY_ITEM_KEY,
    mutationFn: toggleGroceryItemFn,
    onMutate: async ({ listId, itemId, isChecked }) => {
      await queryClient.cancelQueries({
        queryKey: ["/api/meal-plan/grocery-lists", listId],
      });

      const prev = queryClient.getQueryData<GroceryListWithItems>([
        "/api/meal-plan/grocery-lists",
        listId,
      ]);

      if (prev) {
        queryClient.setQueryData<GroceryListWithItems>(
          ["/api/meal-plan/grocery-lists", listId],
          {
            ...prev,
            items: prev.items.map((item) =>
              item.id === itemId ? { ...item, isChecked } : item,
            ),
          },
        );
      }

      return { prev };
    },
    onError: (_err, { listId }, context) => {
      if (context?.prev) {
        queryClient.setQueryData(
          ["/api/meal-plan/grocery-lists", listId],
          context.prev,
        );
      }
    },
    onSettled: (_data, _err, vars) => settleGroceryToggle(queryClient, vars),
  });
}

/**
 * `meta` is threaded (not hardcoded): GroceryListPickerModal already shows
 * an Alert on failure and should opt out, but GroceryListScreen's
 * `handleAddItem` has no error handling at all — the global net should
 * still cover it.
 */
export function useAddManualGroceryItem(meta?: MutationErrorMeta) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      listId,
      name,
      quantity,
      unit,
      category,
    }: {
      listId: number;
      name: string;
      quantity?: string | null;
      unit?: string | null;
      category?: string;
    }): Promise<GroceryListItem> => {
      const res = await apiRequest(
        "POST",
        `/api/meal-plan/grocery-lists/${listId}/items`,
        { name, quantity, unit, category },
      );
      return res.json();
    },
    onSuccess: (_data, { listId }) => {
      void queryClient.invalidateQueries({
        queryKey: ["/api/meal-plan/grocery-lists", listId],
      });
    },
    meta,
  });
}

export function useDeleteGroceryList() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (id: number) => {
      const res = await apiRequest(
        "DELETE",
        `/api/meal-plan/grocery-lists/${id}`,
      );
      if (!res.ok && res.status !== 204) {
        const text = await res.text();
        throw new Error(`${res.status}: ${text}`);
      }
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ["/api/meal-plan/grocery-lists"],
      });
    },
  });
}

export function useAddGroceryItemToPantry() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      listId,
      itemId,
    }: {
      listId: number;
      itemId: number;
    }) => {
      const res = await apiRequest(
        "POST",
        `/api/meal-plan/grocery-lists/${listId}/items/${itemId}/add-to-pantry`,
      );
      return res.json();
    },
    // On failure too: a 409 means a double tap already added the item, so
    // the list must refetch to stop offering the add.
    onSettled: (_data, _error, { listId }) => {
      void queryClient.invalidateQueries({
        queryKey: ["/api/meal-plan/grocery-lists", listId],
      });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["/api/pantry"] });
      void queryClient.invalidateQueries({
        queryKey: ["/api/pantry/expiring"],
      });
    },
  });
}

/**
 * Take items off a list in the cache at once (swipe-to-remove, clear), and
 * hand back the list as it was, for the rollback.
 */
async function removeFromCachedList(
  queryClient: ReturnType<typeof useQueryClient>,
  listId: number,
  keep: (item: GroceryListItem) => boolean,
) {
  const key = ["/api/meal-plan/grocery-lists", listId];
  await queryClient.cancelQueries({ queryKey: key });
  const prev = queryClient.getQueryData<GroceryListWithItems>(key);
  if (prev) {
    queryClient.setQueryData<GroceryListWithItems>(key, {
      ...prev,
      items: prev.items.filter(keep),
    });
  }
  return { prev };
}

/**
 * What a remove or clear answers: the removed rows whole, and the server's
 * signed receipt for their ids. Undo sends both back unchanged.
 */
export interface GroceryRemoval {
  items: GroceryListItem[];
  receipt: string;
}

/**
 * Swipe-to-remove. Optimistic; the server answers with the removed row
 * whole and its Undo receipt, which the screen keeps for Undo. Failure copy is the caller's
 * (silentError), so the global net doesn't toast twice.
 */
export function useRemoveGroceryItem() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      listId,
      itemId,
    }: {
      listId: number;
      itemId: number;
    }): Promise<GroceryRemoval> => {
      const res = await apiRequest(
        "DELETE",
        `/api/meal-plan/grocery-lists/${listId}/items/${itemId}`,
      );
      return res.json();
    },
    onMutate: ({ listId, itemId }) =>
      removeFromCachedList(queryClient, listId, (i) => i.id !== itemId),
    onError: (_err, { listId }, context) => {
      if (context?.prev) {
        queryClient.setQueryData(
          ["/api/meal-plan/grocery-lists", listId],
          context.prev,
        );
      }
    },
    onSettled: (_data, _err, { listId }) => {
      void queryClient.invalidateQueries({
        queryKey: ["/api/meal-plan/grocery-lists", listId],
      });
    },
    meta: { silentError: true },
  });
}

/** The ⋯ menu's Clear ticked items / Clear all items. Optimistic. */
export function useClearGroceryItems() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      listId,
      which,
    }: {
      listId: number;
      which: "checked" | "all";
    }): Promise<GroceryRemoval> => {
      const res = await apiRequest(
        "POST",
        `/api/meal-plan/grocery-lists/${listId}/items/clear`,
        { which },
      );
      return res.json();
    },
    onMutate: ({ listId, which }) =>
      removeFromCachedList(queryClient, listId, (i) =>
        which === "checked" ? !i.isChecked : false,
      ),
    onError: (_err, { listId }, context) => {
      if (context?.prev) {
        queryClient.setQueryData(
          ["/api/meal-plan/grocery-lists", listId],
          context.prev,
        );
      }
    },
    onSettled: (_data, _err, { listId }) => {
      void queryClient.invalidateQueries({
        queryKey: ["/api/meal-plan/grocery-lists", listId],
      });
    },
    meta: { silentError: true },
  });
}

/** Undo a removal: send the removed rows back as the server gave them. */
export function useRestoreGroceryItems() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      listId,
      items,
      receipt,
    }: GroceryRemoval & {
      listId: number;
    }): Promise<{ items: GroceryListItem[]; skipped: number }> => {
      const res = await apiRequest(
        "POST",
        `/api/meal-plan/grocery-lists/${listId}/items/restore`,
        { items, receipt },
      );
      return res.json();
    },
    onSettled: (_data, _err, { listId }) => {
      void queryClient.invalidateQueries({
        queryKey: ["/api/meal-plan/grocery-lists", listId],
      });
    },
    meta: { silentError: true },
  });
}
