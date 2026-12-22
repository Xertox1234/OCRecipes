import { useMemo } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/query-client";
import { ApiError } from "@/lib/api-error";
import {
  recipeSearchResponseSchema,
  type SearchableRecipe,
  type RecipeSearchParams,
  type RecipeSearchResponse,
} from "@shared/types/recipe-search";

const PAGE_SIZE = 20;

function buildQueryString(params: RecipeSearchParams, offset: number): string {
  const entries = Object.entries({ ...params, limit: PAGE_SIZE, offset })
    .filter(([, v]) => v !== undefined && v !== "")
    .map(([k, v]) => [k, String(v)]);
  return new URLSearchParams(entries).toString();
}

export function useRecipeSearch(
  params: RecipeSearchParams | null,
  options?: { staleTime?: number },
) {
  // Pantry and "Safe for me" results depend on the user's pantry and allergies.
  // Editing either doesn't invalidate this key, so those refetch on every mount.
  const staleTime =
    options?.staleTime ?? (params?.pantry || params?.safeForMe ? 0 : undefined);

  const query = useInfiniteQuery<RecipeSearchResponse>({
    queryKey: ["/api/recipes/search", params ?? {}],
    initialPageParam: 0,
    // Omitted, not undefined: an explicit undefined overrides the app-wide default.
    ...(staleTime !== undefined && { staleTime }),
    queryFn: async ({ pageParam }) => {
      const qs = buildQueryString(params!, pageParam as number);
      const res = await apiRequest("GET", `/api/recipes/search?${qs}`);
      const json = await res.json();
      const parsed = recipeSearchResponseSchema.safeParse(json);
      if (!parsed.success) {
        throw new ApiError(
          `Unexpected /api/recipes/search response shape: ${JSON.stringify(
            parsed.error.flatten(),
          )}`,
          "INVALID_RESPONSE_SHAPE",
        );
      }
      return parsed.data;
    },
    getNextPageParam: (lastPage, allPages) => {
      const loadedCount = allPages.reduce(
        (sum, page) => sum + page.results.length,
        0,
      );
      if (loadedCount < lastPage.total) {
        return loadedCount;
      }
      return undefined;
    },
    enabled: params !== null,
  });

  const results: SearchableRecipe[] = useMemo(
    () => query.data?.pages.flatMap((page) => page.results) ?? [],
    [query.data],
  );

  const total = query.data?.pages[0]?.total ?? 0;

  // Named fields, not `...query`: spreading reads every property of the
  // result, so TanStack's tracked-props optimisation subscribes the caller to
  // all of them and it re-renders on changes it never reads.
  return {
    isLoading: query.isLoading,
    isSuccess: query.isSuccess,
    isError: query.isError,
    error: query.error,
    fetchStatus: query.fetchStatus,
    refetch: query.refetch,
    isFetchingNextPage: query.isFetchingNextPage,
    data: query.data
      ? { results, total, query: query.data.pages[0]?.query }
      : undefined,
    loadMore: query.hasNextPage ? query.fetchNextPage : undefined,
  };
}
