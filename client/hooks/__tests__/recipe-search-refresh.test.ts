// @vitest-environment jsdom
/**
 * Which cached recipe searches each write makes stale. Asserted on real cached
 * queries, not on `invalidateQueries` calls, so a key that matches nothing
 * fails here.
 */
import { renderHook, act } from "@testing-library/react";
import type { QueryClient } from "@tanstack/react-query";

import { QUERY_KEYS } from "@/lib/query-keys";
import { createQueryWrapper } from "../../../test/utils/query-wrapper";
import { useAddMealPlanItem } from "../useMealPlan";
import { useBatchConfirm } from "../useBatchConfirm";
import { useDietaryProfileForm } from "../useDietaryProfileForm";
import { runPhotoGeneration } from "../useGenerateRecipeInBackground";
import { useSaveGeneratedMealPlan } from "../useGenerateMealPlan";
import { useAddGroceryItemToPantry } from "../useGroceryList";
import {
  useCreateMealPlanRecipe,
  useImportRecipeFromUrl,
} from "../useMealPlanRecipes";
import {
  useCreatePantryItem,
  useDeletePantryItem,
  useUpdatePantryItem,
} from "../usePantry";
import { useReceiptConfirm } from "../useReceiptScan";
import { useWriteCard } from "../useWriteCard";

const { mockApiRequest } = vi.hoisted(() => ({ mockApiRequest: vi.fn() }));

vi.mock("@/lib/query-client", () => ({
  apiRequest: (...args: unknown[]) => mockApiRequest(...args),
}));
vi.mock("@/lib/token-storage", () => ({
  tokenStorage: { get: async () => "token" },
}));
vi.mock("@react-navigation/native", () => ({
  useNavigation: () => ({ goBack: vi.fn() }),
}));
vi.mock("@/hooks/useHaptics", () => ({
  useHaptics: () => ({
    impact: vi.fn(),
    notification: vi.fn(),
    selection: vi.fn(),
  }),
}));
vi.mock("@/context/ToastContext", () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }),
}));
vi.mock("@/lib/image-compression", () => ({
  compressImage: vi.fn(),
  cleanupImage: vi.fn(),
}));
vi.mock(
  "expo-file-system",
  () => import("../../../test/mocks/expo-file-system"),
);

const SEARCHES = {
  plain: { q: "soup" },
  pantry: { pantry: true, limit: 10 },
  safeForMe: { q: "soup", safeForMe: true },
};

function seedSearches(queryClient: QueryClient) {
  for (const params of Object.values(SEARCHES)) {
    queryClient.setQueryData(["/api/recipes/search", params], {
      pages: [],
      pageParams: [],
    });
  }
}

function staleSearches(queryClient: QueryClient): string[] {
  return Object.entries(SEARCHES)
    .filter(
      ([, params]) =>
        queryClient.getQueryState(["/api/recipes/search", params])
          ?.isInvalidated,
    )
    .map(([name]) => name);
}

/** Runs one write through its real hook and lists the searches it made stale. */
async function staleAfter<T>(
  useHook: () => T,
  write: (hook: T) => Promise<unknown>,
  response: unknown = {},
) {
  mockApiRequest.mockResolvedValue({
    ok: true,
    status: 200,
    json: async () => response,
  });
  const { queryClient, wrapper } = createQueryWrapper();
  seedSearches(queryClient);
  queryClient.setQueryData(QUERY_KEYS.dietaryProfile, {});
  const { result } = renderHook(useHook, { wrapper });
  await act(async () => {
    await write(result.current);
  });
  return staleSearches(queryClient);
}

beforeEach(() => vi.clearAllMocks());

describe("a pantry change refreshes only pantry searches", () => {
  it("adding an item", async () => {
    expect(
      await staleAfter(useCreatePantryItem, (h) =>
        h.mutateAsync({ name: "Flour" }),
      ),
    ).toEqual(["pantry"]);
  });

  it("editing an item", async () => {
    expect(
      await staleAfter(useUpdatePantryItem, (h) =>
        h.mutateAsync({ id: 1, name: "Rice" }),
      ),
    ).toEqual(["pantry"]);
  });

  it("deleting an item", async () => {
    expect(
      await staleAfter(useDeletePantryItem, (h) => h.mutateAsync(1)),
    ).toEqual(["pantry"]);
  });

  it("moving a grocery item to the pantry", async () => {
    expect(
      await staleAfter(useAddGroceryItemToPantry, (h) =>
        h.mutateAsync({ listId: 1, itemId: 2 }),
      ),
    ).toEqual(["pantry"]);
  });

  it("saving a batch scan to the pantry", async () => {
    expect(
      await staleAfter(useBatchConfirm, (h) =>
        h.mutateAsync({ items: [], destination: "pantry" }),
      ),
    ).toEqual(["pantry"]);
  });

  it("confirming a receipt", async () => {
    expect(
      await staleAfter(useReceiptConfirm, (h) => h.mutateAsync([]), {
        added: 1,
        items: [],
      }),
    ).toEqual(["pantry"]);
  });

  it("saving a Coach pantry card", async () => {
    expect(
      await staleAfter(
        () => useWriteCard("card", "pantry"),
        (h) => h.save({}),
      ),
    ).toEqual(["pantry"]);
  });
});

describe("an allergy change refreshes only Safe for me searches", () => {
  it("saving the dietary profile", async () => {
    expect(
      await staleAfter(useDietaryProfileForm, (h) => h.handleSave()),
    ).toEqual(["safeForMe"]);
  });

  it("saving a Coach allergy card", async () => {
    expect(
      await staleAfter(
        () => useWriteCard("card", "allergy"),
        (h) => h.save({}),
      ),
    ).toEqual(["safeForMe"]);
  });
});

describe("a new recipe refreshes every search", () => {
  const all = Object.keys(SEARCHES);

  it("creating one", async () => {
    expect(
      await staleAfter(useCreateMealPlanRecipe, (h) =>
        h.mutateAsync({ title: "Soup" }),
      ),
    ).toEqual(all);
  });

  it("importing one", async () => {
    expect(
      await staleAfter(useImportRecipeFromUrl, (h) =>
        h.mutateAsync("https://example.com/soup"),
      ),
    ).toEqual(all);
  });

  it("planning one that is created with the plan item", async () => {
    const item = { plannedDate: "2026-12-22", mealType: "lunch" };
    expect(
      await staleAfter(useAddMealPlanItem, (h) =>
        h.mutateAsync({ ...item, recipe: { title: "Soup" } }),
      ),
    ).toEqual(all);
    expect(
      await staleAfter(useAddMealPlanItem, (h) =>
        h.mutateAsync({ ...item, recipeId: 1 }),
      ),
    ).toEqual([]);
  });

  it("saving a generated meal plan", async () => {
    expect(
      await staleAfter(useSaveGeneratedMealPlan, (h) => h.mutateAsync([])),
    ).toEqual(all);
  });

  it("saving a Coach plan card", async () => {
    expect(
      await staleAfter(
        () => useWriteCard("card", "plan"),
        (h) => h.save({}),
      ),
    ).toEqual(all);
  });

  // A private generated recipe is never in the search index.
  it.each([
    { shareToPublic: true, stale: all },
    { shareToPublic: false, stale: [] },
  ])(
    "generating one from a photo, shared: $shareToPublic",
    async ({ shareToPublic, stale }) => {
      const input = {
        productName: "Oats",
        servings: 2,
        dietPreferences: [],
        shareToPublic,
      };
      const run = async () => {
        const { queryClient } = createQueryWrapper();
        seedSearches(queryClient);
        await runPhotoGeneration(
          {
            queryClient,
            toast: { error: vi.fn() },
            haptics: { notification: vi.fn() },
          },
          input,
        );
        return staleSearches(queryClient);
      };
      mockApiRequest.mockResolvedValue({ json: async () => ({ id: 1 }) });
      expect(await run()).toEqual(stale);
      // A lost reply: the server may have saved the recipe anyway.
      mockApiRequest.mockRejectedValue(new Error("Network request failed"));
      expect(await run()).toEqual(stale);
    },
  );
});
