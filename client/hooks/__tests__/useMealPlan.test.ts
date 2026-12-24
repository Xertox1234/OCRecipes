// @vitest-environment jsdom
import { renderHook, act, waitFor } from "@testing-library/react";

import {
  invalidateMealPlanItems,
  useAddMealPlanItem,
  useRemoveMealPlanItem,
  useConfirmMealPlanItem,
  useUndoConfirmMealPlanItem,
  useUpdateMealPlanItemAudience,
} from "../useMealPlan";
import { clearPendingAudience, setPendingAudience } from "@/lib/plan-audience";
import { onlineManager } from "@tanstack/react-query";
import { ApiError, OfflineError } from "@/lib/api-error";
import { createQueryWrapper } from "../../../test/utils/query-wrapper";

const { mockApiRequest } = vi.hoisted(() => ({
  mockApiRequest: vi.fn(),
}));

vi.mock("@/lib/query-client", () => ({
  apiRequest: (...args: unknown[]) => mockApiRequest(...args),
}));

type AddInput = Parameters<ReturnType<typeof useAddMealPlanItem>["mutate"]>[0];

describe("useMealPlan", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("invalidateMealPlanItems", () => {
    it("invalidates queries starting with /api/meal-plan but not /api/meal-plan/recipes", async () => {
      const { queryClient } = createQueryWrapper();

      // Seed both meal-plan item and recipe queries
      queryClient.setQueryData(
        ["/api/meal-plan", "2024-01-01", "2024-01-07"],
        [],
      );
      queryClient.setQueryData(["/api/meal-plan/recipes", 1], { id: 1 });
      queryClient.setQueryData(["/api/recipes/browse"], []);

      const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");

      invalidateMealPlanItems(queryClient);

      expect(invalidateSpy).toHaveBeenCalledWith({
        predicate: expect.any(Function),
      });

      // Verify the predicate function matches correctly.
      // Cast: `invalidateQueries` accepts a heterogeneous filter object; narrow
      // to the `{ predicate }` variant for direct invocation in the test.
      const call = invalidateSpy.mock.calls[0][0] as unknown as {
        predicate: (query: { queryKey: unknown[] }) => boolean;
      };
      const predicate = call.predicate;

      expect(
        predicate({ queryKey: ["/api/meal-plan", "2024-01-01", "2024-01-07"] }),
      ).toBe(true);
      expect(predicate({ queryKey: ["/api/meal-plan"] })).toBe(true);
      expect(predicate({ queryKey: ["/api/meal-plan/recipes", 1] })).toBe(
        false,
      );
      expect(predicate({ queryKey: ["/api/meal-plan/items"] })).toBe(false);
      expect(predicate({ queryKey: ["/api/recipes/browse"] })).toBe(false);
      expect(predicate({ queryKey: [] })).toBe(false);
    });
  });

  describe("useAddMealPlanItem", () => {
    it("calls correct API endpoint with item data", async () => {
      const { wrapper, queryClient } = createQueryWrapper();

      mockApiRequest.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ id: 1, plannedDate: "2024-01-01" }),
      });

      const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");
      const { result } = renderHook(() => useAddMealPlanItem(), { wrapper });

      const item = {
        recipeId: 5,
        plannedDate: "2024-01-01",
        mealType: "lunch",
        servings: 2,
      };

      await act(async () => {
        result.current.mutate(item);
      });

      await waitFor(() => {
        expect(result.current.isSuccess).toBe(true);
      });

      expect(mockApiRequest).toHaveBeenCalledWith(
        "POST",
        "/api/meal-plan/items",
        item,
      );
      expect(invalidateSpy).toHaveBeenCalled();
    });

    it("refreshes the user's recipes after a community recipe, which is copied into them", async () => {
      const { wrapper, queryClient } = createQueryWrapper();
      mockApiRequest.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ id: 1 }),
      });
      const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");
      const { result } = renderHook(() => useAddMealPlanItem(), { wrapper });
      await act(async () => {
        await result.current.mutateAsync({
          communityRecipeId: 44,
          plannedDate: "2024-01-01",
          mealType: "dinner",
        });
      });
      expect(invalidateSpy).toHaveBeenCalledWith({
        queryKey: ["/api/meal-plan/recipes"],
      });
    });

    it("also invalidates recipe lists when an inline recipe is sent", async () => {
      const { wrapper, queryClient } = createQueryWrapper();
      mockApiRequest.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ id: 1 }),
      });
      const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");
      const { result } = renderHook(() => useAddMealPlanItem(), { wrapper });

      const item = {
        recipe: { title: "Overnight oats", instructions: ["Soak"] },
        plannedDate: "2024-01-01",
        mealType: "breakfast",
      };
      await act(async () => {
        result.current.mutate(item);
      });
      await waitFor(() => {
        expect(result.current.isSuccess).toBe(true);
      });

      expect(mockApiRequest).toHaveBeenCalledWith(
        "POST",
        "/api/meal-plan/items",
        item,
      );
      expect(invalidateSpy).toHaveBeenCalledWith({
        queryKey: ["/api/meal-plan/recipes"],
      });
      expect(invalidateSpy).toHaveBeenCalledWith({
        queryKey: ["/api/recipes/browse"],
      });
    });

    it("throws on non-ok response", async () => {
      const { wrapper } = createQueryWrapper();

      // apiRequest throws on non-ok before returning, so the mock rejects
      // (matching production) rather than resolving a non-ok response.
      mockApiRequest.mockRejectedValue(new Error("400: Bad Request"));

      const { result } = renderHook(() => useAddMealPlanItem(), { wrapper });

      await act(async () => {
        result.current.mutate({
          plannedDate: "2024-01-01",
          mealType: "lunch",
        });
      });

      await waitFor(() => {
        expect(result.current.isError).toBe(true);
      });

      expect(result.current.error?.message).toBe("400: Bad Request");
    });
  });

  describe("useAddMealPlanItem audience", () => {
    const ivy = { audience: "profile" as const, familyProfileId: 7 };
    const slot = { plannedDate: "2024-01-01", mealType: "lunch" };

    beforeEach(() => {
      clearPendingAudience();
      mockApiRequest.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ id: 1 }),
      });
    });

    async function add(item: AddInput) {
      const { wrapper } = createQueryWrapper();
      const { result } = renderHook(() => useAddMealPlanItem(), { wrapper });
      await act(async () => {
        result.current.mutate(item);
      });
      await waitFor(() => {
        expect(result.current.isSuccess || result.current.isError).toBe(true);
      });
      return result;
    }

    it("sends the pending choice for the same slot", async () => {
      setPendingAudience(slot, ivy);
      await add({ recipeId: 5, ...slot });
      expect(mockApiRequest).toHaveBeenCalledWith(
        "POST",
        "/api/meal-plan/items",
        { recipeId: 5, ...slot, ...ivy },
      );
    });

    it("sends nothing for an add to another slot", async () => {
      setPendingAudience(slot, ivy);
      await add({ recipeId: 5, plannedDate: "2024-01-02", mealType: "lunch" });
      expect(mockApiRequest).toHaveBeenCalledWith(
        "POST",
        "/api/meal-plan/items",
        { recipeId: 5, plannedDate: "2024-01-02", mealType: "lunch" },
      );
    });

    it("lets an explicit audience win and leaves the pending choice alone", async () => {
      setPendingAudience(slot, ivy);
      await add({
        recipeId: 5,
        ...slot,
        audience: "shared",
        familyProfileId: null,
      });
      expect(mockApiRequest).toHaveBeenCalledWith(
        "POST",
        "/api/meal-plan/items",
        { recipeId: 5, ...slot, audience: "shared", familyProfileId: null },
      );
      mockApiRequest.mockClear();
      await add({ recipeId: 6, ...slot });
      expect(mockApiRequest).toHaveBeenCalledWith(
        "POST",
        "/api/meal-plan/items",
        { recipeId: 6, ...slot, ...ivy },
      );
    });

    it("puts the choice back when the add fails, so a retry still carries it", async () => {
      setPendingAudience(slot, ivy);
      mockApiRequest.mockRejectedValueOnce(new Error("500: boom"));
      await add({ recipeId: 5, ...slot });
      mockApiRequest.mockClear();
      await add({ recipeId: 5, ...slot });
      expect(mockApiRequest).toHaveBeenCalledWith(
        "POST",
        "/api/meal-plan/items",
        { recipeId: 5, ...slot, ...ivy },
      );
    });
  });

  describe("useUpdateMealPlanItemAudience", () => {
    it("PATCHes the item's audience and invalidates meal plan queries", async () => {
      const { wrapper, queryClient } = createQueryWrapper();
      mockApiRequest.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ id: 9, audience: "profile" }),
      });
      const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");
      const { result } = renderHook(() => useUpdateMealPlanItemAudience(), {
        wrapper,
      });

      await act(async () => {
        result.current.mutate({
          id: 9,
          audience: "profile",
          familyProfileId: 7,
        });
      });
      await waitFor(() => {
        expect(result.current.isSuccess).toBe(true);
      });

      expect(mockApiRequest).toHaveBeenCalledWith(
        "PATCH",
        "/api/meal-plan/items/9",
        { audience: "profile", familyProfileId: 7 },
      );
      expect(invalidateSpy).toHaveBeenCalled();
    });
  });

  describe("useRemoveMealPlanItem", () => {
    it("calls DELETE endpoint and invalidates meal plan queries", async () => {
      const { wrapper, queryClient } = createQueryWrapper();

      mockApiRequest.mockResolvedValue({ ok: true, status: 204 });

      const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");
      const { result } = renderHook(() => useRemoveMealPlanItem(), { wrapper });

      await act(async () => {
        result.current.mutate(42);
      });

      await waitFor(() => {
        expect(result.current.isSuccess).toBe(true);
      });

      expect(mockApiRequest).toHaveBeenCalledWith(
        "DELETE",
        "/api/meal-plan/items/42",
      );
      expect(invalidateSpy).toHaveBeenCalled();
    });
  });

  describe("useConfirmMealPlanItem", () => {
    it("calls confirm endpoint and invalidates daily-summary", async () => {
      const { wrapper, queryClient } = createQueryWrapper();

      mockApiRequest.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ confirmed: true }),
      });

      const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");
      const { result } = renderHook(() => useConfirmMealPlanItem(), {
        wrapper,
      });

      await act(async () => {
        result.current.mutate(7);
      });

      await waitFor(() => {
        expect(result.current.isSuccess).toBe(true);
      });

      // The X-Timezone header is load-bearing, not decorative: the server
      // buckets this item's duplicate-confirmation check by the civil day of
      // its `plannedDate` in the DEVICE's zone. `apiRequest` does not add the
      // header on its own, so dropping it here silently sends the server back
      // to UTC day bounds — asserted rather than left implicit.
      expect(mockApiRequest).toHaveBeenCalledWith(
        "POST",
        "/api/meal-plan/items/7/confirm",
        undefined,
        expect.objectContaining({
          headers: expect.objectContaining({
            // Not expect.any(String): that passes on "", which would not
            // distinguish "sends the device zone" from "sends garbage".
            "X-Timezone": expect.stringMatching(/^\S+$/),
          }),
        }),
      );
      expect(invalidateSpy).toHaveBeenCalledWith({
        queryKey: ["/api/daily-summary"],
      });
      // Confirming writes a daily log, so the calorie header must refresh.
      expect(invalidateSpy).toHaveBeenCalledWith({
        queryKey: ["/api/daily-budget"],
      });
    });
  });

  describe("Log it and its Undo", () => {
    afterEach(() => onlineManager.setOnline(true));

    const run = async (
      hook: typeof useConfirmMealPlanItem | typeof useUndoConfirmMealPlanItem,
    ) => {
      const { wrapper, queryClient } = createQueryWrapper();
      const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");
      const { result } = renderHook(() => hook(), { wrapper });
      await act(async () => {
        result.current.mutate(7);
      });
      await waitFor(() => expect(result.current.isPending).toBe(false));
      return { result, invalidateSpy };
    };

    it.each([useConfirmMealPlanItem, useUndoConfirmMealPlanItem])(
      "counts the day again in the Coach chat (%#)",
      async (hook) => {
        mockApiRequest.mockResolvedValue({ ok: true });
        const { invalidateSpy } = await run(hook);
        expect(invalidateSpy).toHaveBeenCalledWith({
          queryKey: ["/api/chat/days"],
        });
      },
    );

    it("undo removes the log and refreshes the day", async () => {
      mockApiRequest.mockResolvedValue({ ok: true });
      const { result, invalidateSpy } = await run(useUndoConfirmMealPlanItem);
      expect(result.current.isSuccess).toBe(true);
      expect(mockApiRequest).toHaveBeenCalledWith(
        "DELETE",
        "/api/meal-plan/items/7/confirm",
      );
      expect(invalidateSpy).toHaveBeenCalledWith({
        queryKey: ["/api/daily-summary"],
      });
      expect(invalidateSpy).toHaveBeenCalledWith({
        queryKey: ["/api/daily-budget"],
      });
    });

    it.each([
      ["already logged", useConfirmMealPlanItem, "ALREADY_CONFIRMED", 409],
      ["already undone", useUndoConfirmMealPlanItem, "NOT_FOUND", 404],
    ] as const)("%s elsewhere is not a failure", async (_n, hook, code, st) => {
      mockApiRequest.mockRejectedValue(new ApiError(`${st}: x`, code, st));
      const { result, invalidateSpy } = await run(hook);
      expect(result.current.isSuccess).toBe(true);
      expect(invalidateSpy).toHaveBeenCalledWith({
        queryKey: ["/api/daily-summary"],
      });
    });

    it("a planned meal that is gone is still a failure to log", async () => {
      mockApiRequest.mockRejectedValue(
        new ApiError("404: x", "NOT_FOUND", 404),
      );
      const { result } = await run(useConfirmMealPlanItem);
      expect(result.current.isError).toBe(true);
    });

    it.each([useConfirmMealPlanItem, useUndoConfirmMealPlanItem])(
      "offline, fails at once: sent later it would log on another day",
      async (hook) => {
        onlineManager.setOnline(false);
        const { result } = await run(hook);
        expect(result.current.error).toBeInstanceOf(OfflineError);
        expect(mockApiRequest).not.toHaveBeenCalled();
      },
    );
  });
});
