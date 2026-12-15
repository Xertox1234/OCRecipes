import type { QueryClient, QueryKey } from "@tanstack/react-query";

import { QUERY_KEYS } from "@/lib/query-keys";
import type { PaginatedResponse, ScannedItemResponse } from "@/types/api";

/**
 * History keeps two paged lists of the same scans: everything, and the
 * Favourites-only view. An optimistic edit (favourite, discard) must reach
 * both, or the view on screen lags until its refetch.
 */
const HISTORY_LIST_KEYS: readonly QueryKey[] = [
  QUERY_KEYS.scannedItems,
  QUERY_KEYS.scannedItemsFavourites,
];

export interface HistoryPages {
  pages: PaginatedResponse<ScannedItemResponse>[];
  pageParams: unknown[];
}

export type HistoryListsSnapshot = [QueryKey, HistoryPages | undefined][];

/** Cancels in-flight fetches of both lists, so they cannot overwrite the edit. */
export async function cancelHistoryLists(client: QueryClient): Promise<void> {
  await Promise.all(
    HISTORY_LIST_KEYS.map((queryKey) => client.cancelQueries({ queryKey })),
  );
}

/** Applies `update` to each cached list and returns what was there before. */
export function updateHistoryLists(
  client: QueryClient,
  update: (old: HistoryPages) => HistoryPages,
): HistoryListsSnapshot {
  return HISTORY_LIST_KEYS.map((key) => {
    const previous = client.getQueryData<HistoryPages>(key);
    client.setQueryData<HistoryPages>(key, (old) => (old ? update(old) : old));
    return [key, previous];
  });
}

/** Puts back the lists `updateHistoryLists` changed. */
export function restoreHistoryLists(
  client: QueryClient,
  snapshot: HistoryListsSnapshot | undefined,
): void {
  for (const [key, data] of snapshot ?? []) {
    if (data) client.setQueryData(key, data);
  }
}
