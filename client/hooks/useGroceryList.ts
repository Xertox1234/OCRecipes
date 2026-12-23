import {
  useQuery,
  useMutation,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import {
  apiRequest,
  shouldSurfaceMutationError,
  type MutationErrorMeta,
} from "@/lib/query-client";
import { RECIPE_SEARCH_KEYS } from "@/lib/query-keys";
import {
  TOGGLE_GROCERY_ITEM_KEY,
  toggleGroceryItemFn,
  settleGroceryToggle,
} from "@/lib/mutation-defaults";
import { groceryAmountGrows } from "@shared/lib/grocery-amount";
import type { GroceryList, GroceryListItem } from "@shared/schema";

type GroceryListWithItems = GroceryList & { items: GroceryListItem[] };

export const groceryListKey = (listId: number) => [
  "/api/meal-plan/grocery-lists",
  listId,
];

export async function fetchGroceryList(
  listId: number,
): Promise<GroceryListWithItems> {
  const res = await apiRequest("GET", `/api/meal-plan/grocery-lists/${listId}`);
  return res.json();
}

export function useGroceryLists({ enabled = true } = {}) {
  return useQuery<GroceryList[]>({
    enabled,
    queryKey: ["/api/meal-plan/grocery-lists"],
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/meal-plan/grocery-lists");
      return res.json();
    },
    // The screens that list them say so themselves. Two readers fail quietly on
    // purpose: the Coach's home reads them before anyone asked for groceries,
    // and shopping for a week only loses its note that a list was deleted.
    meta: { silentError: true },
  });
}

/** With `enabled: false` it only watches what a screen has loaded. */
export function useGroceryListDetail(listId: number, { enabled = true } = {}) {
  return useQuery<GroceryListWithItems>({
    queryKey: groceryListKey(listId),
    queryFn: () => fetchGroceryList(listId),
    enabled: enabled && listId > 0,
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
      /** Leave out planned meals already eaten. */
      skipEaten?: boolean;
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

/**
 * `onFailed` hears only of a failure the global toast skips (a 4xx). Don't
 * silence that toast here: a tick made offline goes out after a restart with
 * its saved `meta` but without this hook, and would fail unseen.
 */
export function useToggleGroceryItem(options?: { onFailed?: () => void }) {
  const queryClient = useQueryClient();

  return useMutation({
    // Durable across a restart: the key + mutationFn are registered in
    // client/lib/mutation-defaults.ts.
    mutationKey: TOGGLE_GROCERY_ITEM_KEY,
    mutationFn: toggleGroceryItemFn,
    onMutate: async ({ listId, itemId, isChecked }) => {
      const key = groceryListKey(listId);
      await queryClient.cancelQueries({ queryKey: key });
      const prevItem = queryClient
        .getQueryData<GroceryListWithItems>(key)
        ?.items.find((item) => item.id === itemId);
      if (prevItem) {
        changeCachedItem(queryClient, listId, itemId, (item) => ({
          ...item,
          isChecked,
        }));
      }
      return { prevItem };
    },
    onError: (err, vars, context) => {
      const { prevItem } = context ?? {};
      if (prevItem) {
        changeCachedItem(queryClient, vars.listId, vars.itemId, (item) =>
          item.isChecked === vars.isChecked
            ? { ...item, isChecked: prevItem.isChecked }
            : item,
        );
      }
      if (!shouldSurfaceMutationError(err, undefined)) options?.onFailed?.();
    },
    onSettled: (_data, _err, vars) => {
      if (!isLastItemChange(queryClient, vars.listId)) return;
      settleGroceryToggle(queryClient, vars);
    },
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
      count,
      bump,
      category,
    }: {
      listId: number;
      name: string;
      quantity?: string | null;
      unit?: string | null;
      /** Packs of a measured size ("Milk 2L x2" is 2). */
      count?: number;
      /** Typed and spoken adds only (owner ruling D): add to a matching row. */
      bump?: boolean;
      category?: string;
    }): Promise<GroceryListItem & { bumped?: boolean }> => {
      const res = await apiRequest(
        "POST",
        `/api/meal-plan/grocery-lists/${listId}/items`,
        { name, quantity, unit, count, bump, category },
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

const UPDATE_GROCERY_AMOUNT_KEY = ["update-grocery-amount"] as const;
/** Items leaving a list, or coming back with Undo. */
const GROCERY_REMOVAL_KEY = ["grocery-removal"] as const;

export interface GroceryAmountUpdate {
  listId: number;
  itemId: number;
  quantity: number;
  unit: string | null;
  count: number;
  /** Save as the user's usual amount: the Amount picker only (ruling E). */
  remember?: boolean;
}

/**
 * − / + and the Amount picker. Sends the absolute new amount, so a retry
 * can't apply twice; the cache shows it at once and goes back on failure.
 * `onFailed` is hook-level because per-call mutate callbacks fire for the
 * latest call only, and taps overlap.
 */
export function useUpdateGroceryItemAmount(options?: {
  onFailed?: (vars: GroceryAmountUpdate) => void;
}) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: UPDATE_GROCERY_AMOUNT_KEY,
    mutationFn: async ({
      listId,
      itemId,
      remember,
      ...amount
    }: GroceryAmountUpdate): Promise<GroceryListItem> => {
      const res = await apiRequest(
        "PUT",
        `/api/meal-plan/grocery-lists/${listId}/items/${itemId}`,
        remember ? { ...amount, remember } : amount,
      );
      return res.json();
    },
    onMutate: async ({ listId, itemId, quantity, unit, count }) => {
      const key = ["/api/meal-plan/grocery-lists", listId];
      await queryClient.cancelQueries({ queryKey: key });
      const prevItem = queryClient
        .getQueryData<GroceryListWithItems>(key)
        ?.items.find((item) => item.id === itemId);
      if (prevItem) {
        const next = { quantity: String(quantity), unit, count };
        // A bigger amount is still needed: the server unticks it too.
        const flags = groceryAmountGrows(prevItem, next)
          ? { isChecked: false, checkedAt: null, addedToPantry: false }
          : {};
        changeCachedItem(queryClient, listId, itemId, (item) => ({
          ...item,
          ...next,
          ...flags,
        }));
      }
      return { prevItem };
    },
    // Put back only what this change wrote, and only while it still shows: a
    // tick or a later tap made while the request was out stays.
    onError: (_err, vars, context) => {
      const { prevItem } = context ?? {};
      if (prevItem) {
        const { quantity, unit, count } = vars;
        const written = { quantity: String(quantity), unit, count };
        changeCachedItem(queryClient, vars.listId, vars.itemId, (item) => {
          if (
            item.quantity !== written.quantity ||
            item.unit !== unit ||
            item.count !== count
          ) {
            return item;
          }
          const flags = groceryAmountGrows(prevItem, written)
            ? {
                isChecked: item.isChecked || prevItem.isChecked,
                checkedAt: prevItem.checkedAt,
                addedToPantry: prevItem.addedToPantry,
              }
            : {};
          return {
            ...item,
            quantity: prevItem.quantity,
            unit: prevItem.unit,
            count: prevItem.count,
            ...flags,
          };
        });
      }
      options?.onFailed?.(vars);
    },
    onSettled: (_data, _err, { listId }) => {
      if (!isLastItemChange(queryClient, listId)) return;
      void queryClient.invalidateQueries({ queryKey: groceryListKey(listId) });
    },
    meta: { silentError: true },
  });
}

function changeCachedItem(
  queryClient: QueryClient,
  listId: number,
  itemId: number,
  change: (item: GroceryListItem) => GroceryListItem,
) {
  queryClient.setQueryData<GroceryListWithItems>(
    ["/api/meal-plan/grocery-lists", listId],
    (list) =>
      list && {
        ...list,
        items: list.items.map((item) =>
          item.id === itemId ? change(item) : item,
        ),
      },
  );
}

const ITEM_CHANGES: unknown[] = [
  TOGGLE_GROCERY_ITEM_KEY[0],
  UPDATE_GROCERY_AMOUNT_KEY[0],
  GROCERY_REMOVAL_KEY[0],
];

/** How many changes to a list's items the server has not answered yet. */
function itemChangesOut(queryClient: QueryClient, listId: number) {
  return queryClient.isMutating({
    predicate: ({ options: { mutationKey }, state }) =>
      ITEM_CHANGES.includes(mutationKey?.[0]) &&
      (state.variables as { listId?: number } | undefined)?.listId === listId,
  });
}

/**
 * Whether the tick or amount now settling is the last change out for its list.
 * A refetch before then would draw over the others with what the server had.
 */
function isLastItemChange(queryClient: QueryClient, listId: number) {
  // The settling mutation still counts itself while onSettled runs.
  return itemChangesOut(queryClient, listId) <= 1;
}

/** Settles once every change to the list's items is answered. */
function itemChangesSaved(
  queryClient: QueryClient,
  listId: number,
): Promise<void> {
  const saved = () => itemChangesOut(queryClient, listId) === 0;
  if (saved()) return Promise.resolve();
  return new Promise((resolve) => {
    const stop = queryClient.getMutationCache().subscribe(() => {
      if (!saved()) return;
      stop();
      resolve();
    });
  });
}

export function useDeleteGroceryList(meta?: MutationErrorMeta) {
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
    meta,
  });
}

function refreshPantry(queryClient: QueryClient) {
  void queryClient.invalidateQueries({ queryKey: ["/api/pantry"] });
  void queryClient.invalidateQueries({ queryKey: RECIPE_SEARCH_KEYS.pantry });
  void queryClient.invalidateQueries({ queryKey: ["/api/pantry/expiring"] });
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
    onSuccess: () => refreshPantry(queryClient),
  });
}

/**
 * Put a list's ticked items in the pantry in one go. `added` can be fewer than
 * the list showed; `left` is how many a full pantry had no room for. `onAdded`
 * gets the list too: by then the screen may show another one.
 */
export function useAddTickedToPantry(options: {
  onAdded: (result: { added: number; left: number }, listId: number) => void;
  onFailed: () => void;
}) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      listId,
    }: {
      listId: number;
    }): Promise<{ added: number; left: number }> => {
      // The server goes by the ticks, amounts and items it has.
      await itemChangesSaved(queryClient, listId);
      const res = await apiRequest(
        "POST",
        `/api/meal-plan/grocery-lists/${listId}/add-ticked-to-pantry`,
      );
      return res.json();
    },
    onSuccess: (result, { listId }) => {
      refreshPantry(queryClient);
      options.onAdded(result, listId);
    },
    onError: () => options.onFailed(),
    // Awaited: the button stays busy until the list knows what went in. Read
    // before a change made meanwhile is saved, the list would undo it on screen.
    onSettled: async (_data, _error, { listId }) => {
      await itemChangesSaved(queryClient, listId);
      await queryClient.invalidateQueries({ queryKey: groceryListKey(listId) });
    },
    meta: { silentError: true },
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
    mutationKey: GROCERY_REMOVAL_KEY,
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
    mutationKey: GROCERY_REMOVAL_KEY,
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
    mutationKey: GROCERY_REMOVAL_KEY,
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
