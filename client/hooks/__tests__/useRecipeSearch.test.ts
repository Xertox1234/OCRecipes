// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useRecipeSearch } from "../useRecipeSearch";
import { RECIPE_SEARCH_KEYS } from "../../lib/query-keys";
import { createQueryWrapper } from "../../../test/utils/query-wrapper";
import { ApiError } from "../../lib/api-error";

const { mockApiRequest } = vi.hoisted(() => ({
  mockApiRequest: vi.fn(),
}));

vi.mock("@/lib/query-client", () => ({
  apiRequest: (...args: unknown[]) => mockApiRequest(...args),
}));

const mockResponse = {
  results: [
    {
      id: "personal:1",
      source: "personal",
      userId: "1",
      title: "Test Recipe",
      description: null,
      ingredients: [],
      cuisine: null,
      dietTags: [],
      mealTypes: [],
      difficulty: null,
      prepTimeMinutes: null,
      cookTimeMinutes: null,
      totalTimeMinutes: null,
      caloriesPerServing: null,
      proteinPerServing: null,
      carbsPerServing: null,
      fatPerServing: null,
      servings: null,
      imageUrl: null,
      sourceUrl: null,
      createdAt: null,
      isCanonical: false,
      allergens: null,
    },
  ],
  total: 1,
  offset: 0,
  limit: 20,
  query: { q: "test", filters: {}, sort: "relevance" },
};

describe("useRecipeSearch", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockApiRequest.mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(mockResponse),
    });
  });

  it("fetches search results", async () => {
    const { wrapper } = createQueryWrapper();
    const { result } = renderHook(() => useRecipeSearch({ q: "test" }), {
      wrapper,
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.results).toHaveLength(1);
  });

  it("builds query string from params", async () => {
    const { wrapper } = createQueryWrapper();
    renderHook(
      () =>
        useRecipeSearch({
          q: "pasta",
          cuisine: "Italian",
          sort: "newest",
        }),
      { wrapper },
    );

    await waitFor(() => {
      expect(mockApiRequest).toHaveBeenCalledWith(
        "GET",
        expect.stringContaining("q=pasta"),
      );
    });
    expect(mockApiRequest).toHaveBeenCalledWith(
      "GET",
      expect.stringContaining("cuisine=Italian"),
    );
  });

  it("does not fetch when params are null", async () => {
    const { wrapper } = createQueryWrapper();
    const { result } = renderHook(() => useRecipeSearch(null), {
      wrapper,
    });

    expect(result.current.fetchStatus).toBe("idle");
    expect(mockApiRequest).not.toHaveBeenCalled();
  });

  it("surfaces a structured error when the response shape is invalid", async () => {
    // Server contract drift: `results` renamed to `items`.
    mockApiRequest.mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ items: [], total: 0 }),
    });
    const { wrapper } = createQueryWrapper();
    const { result } = renderHook(() => useRecipeSearch({ q: "test" }), {
      wrapper,
    });

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.error).toBeInstanceOf(ApiError);
    expect((result.current.error as ApiError).code).toBe(
      "INVALID_RESPONSE_SHAPE",
    );
    expect(result.current.data).toBeUndefined();
  });

  describe("staleTime", () => {
    // The app's client sets a 5-minute default; createQueryWrapper sets none,
    // so it cannot show whether the hook inherits it.
    async function fetchesAfterRemount(
      params: Parameters<typeof useRecipeSearch>[0],
      options?: Parameters<typeof useRecipeSearch>[1],
      betweenMounts?: (client: QueryClient) => Promise<void>,
    ) {
      const client = new QueryClient({
        defaultOptions: { queries: { retry: false, staleTime: 5 * 60_000 } },
      });
      const wrapper = ({ children }: { children: React.ReactNode }) =>
        React.createElement(QueryClientProvider, { client }, children);
      for (let mount = 0; mount < 2; mount++) {
        const { result, unmount } = renderHook(
          () => useRecipeSearch(params, options),
          { wrapper },
        );
        await waitFor(() => {
          expect(result.current.isSuccess).toBe(true);
          expect(result.current.fetchStatus).toBe("idle");
        });
        unmount();
        if (mount === 0) await betweenMounts?.(client);
      }
      return mockApiRequest.mock.calls.length;
    }

    it("inherits the app-wide default when the caller passes none", async () => {
      expect(await fetchesAfterRemount({ q: "test" })).toBe(1);
    });

    it("uses the caller's staleTime over the default", async () => {
      expect(await fetchesAfterRemount({ q: "test" }, { staleTime: 0 })).toBe(
        2,
      );
    });

    // Pantry and allergy writes invalidate these (recipe-search-refresh.test.ts).
    it.each([{ pantry: true }, { safeForMe: true }])(
      "caches %o like any other search",
      async (params) => {
        expect(await fetchesAfterRemount(params)).toBe(1);
      },
    );

    // The Discover row's own 5 minutes must not hide a first pantry item.
    it("refetches on the next mount after a pantry write, whatever the staleTime", async () => {
      expect(
        await fetchesAfterRemount(
          { pantry: true, limit: 10 },
          { staleTime: 5 * 60_000 },
          (client) =>
            client.invalidateQueries({ queryKey: RECIPE_SEARCH_KEYS.pantry }),
        ),
      ).toBe(2);
    });
  });
});
