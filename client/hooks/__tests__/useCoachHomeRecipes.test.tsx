// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { AccessibilityInfo } from "react-native";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useCoachHomeRecipes } from "../useCoachHomeRecipes";
import { SAVED_ITEMS_FULL_MESSAGE } from "@/lib/saved-items-full";

const { navigate, save, toggle, add, toast, favourites, refresh, invalidate } =
  vi.hoisted(() => ({
    navigate: vi.fn(),
    save: vi.fn(),
    toggle: vi.fn(),
    add: vi.fn(),
    toast: { success: vi.fn(), info: vi.fn(), error: vi.fn() },
    favourites: { data: { ids: [] as object[] } },
    refresh: vi.fn(async () => true),
    invalidate: vi.fn(async () => {}),
  }));

vi.mock("@react-navigation/native", () => {
  const navigation = { navigate };
  return { useNavigation: () => navigation };
});
vi.mock("@tanstack/react-query", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-query")>()),
  useQueryClient: () => ({ invalidateQueries: invalidate }),
}));
vi.mock("@/hooks/useChat", () => ({
  useSaveRecipeFromChat: () => ({ mutateAsync: save }),
}));
vi.mock("@/hooks/useCoachTimeline", () => ({ refreshCoachTimeline: refresh }));
vi.mock("@/hooks/useFavouriteRecipes", () => ({
  useFavouriteRecipeIds: () => favourites,
  useToggleFavouriteRecipe: () => ({ mutate: toggle }),
  useAddFavouriteRecipe: () => add,
}));
vi.mock("@/hooks/useHaptics", () => ({
  useHaptics: () => ({ notification: vi.fn() }),
}));
vi.mock("@/context/ToastContext", () => ({ useToast: () => toast }));

const recipe = (id: number, allergenWarning: string | null = null) => ({
  id,
  title: `Soup ${id}`,
  allergenWarning,
});

function setup() {
  return renderHook(
    (p: Parameters<typeof useCoachHomeRecipes>[0]) => useCoachHomeRecipes(p),
    {
      initialProps: {
        loaded: true,
        newestReplyId: 5,
        newestRecipe: null,
      } as Parameters<typeof useCoachHomeRecipes>[0],
    },
  );
}

describe("useCoachHomeRecipes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    save.mockReset().mockResolvedValue({ id: 90, savedItemStatus: "saved" });
    add.mockReset().mockResolvedValue(undefined);
    favourites.data = { ids: [] };
  });

  it("saves with the message's own conversation, and keeps the saved recipe", async () => {
    const { result } = setup();
    await act(async () => result.current.onSave(5, 33));
    expect(save).toHaveBeenCalledWith({ messageId: 5, conversationId: 33 });
    expect(result.current.savedIds.get(5)).toBe(90);
    expect(result.current.savingIds.size).toBe(0);
    expect(toast.success).toHaveBeenCalledWith("Recipe saved");
    // The chat's own copy learns it too, for the next time it is opened.
    expect(refresh).toHaveBeenCalled();
    // And the day's count, also when the newest messages stay the same.
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["/api/chat/days"] });
  });

  it("saves once for two quick taps", async () => {
    let finish = (_: object) => {};
    save.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const { result } = setup();
    await act(async () => result.current.onSave(5, 33));
    expect(result.current.savingIds.has(5)).toBe(true);
    await act(async () => result.current.onSave(5, 33));
    expect(save).toHaveBeenCalledTimes(1);
    await act(async () => finish({ id: 90 }));
    expect(result.current.savingIds.has(5)).toBe(false);
  });

  it("says when the saved list is full", async () => {
    save.mockResolvedValue({ id: 90, savedItemStatus: "limit_reached" });
    const { result } = setup();
    await act(async () => result.current.onSave(5, 33));
    expect(toast.info).toHaveBeenCalledWith(SAVED_ITEMS_FULL_MESSAGE);
    expect(result.current.savedIds.get(5)).toBe(90);
  });

  it.each([
    ["a refusal, which the app's own message skips", "429: slow down", 1],
    ["no server fault, which that message covers", "500: down", 0],
  ])("a failed save speaks up for %s", async (_name, message, times) => {
    save.mockRejectedValue(new Error(message));
    const { result } = setup();
    await act(async () => result.current.onSave(5, 33));
    expect(toast.error).toHaveBeenCalledTimes(times);
    expect(result.current.savedIds.has(5)).toBe(false);
    // And it can be tried again.
    await act(async () => result.current.onSave(5, 33));
    expect(save).toHaveBeenCalledTimes(2);
  });

  it("the heart saves first, then adds the favourite", async () => {
    const { result } = setup();
    await act(async () => result.current.onFavourite(5, 33, null));
    expect(save).toHaveBeenCalledTimes(1);
    expect(add).toHaveBeenCalledWith({ recipeId: 90, recipeType: "community" });
    expect(toggle).not.toHaveBeenCalled();
  });

  it("the heart does nothing more when the save failed", async () => {
    save.mockRejectedValue(new Error("500: down"));
    const { result } = setup();
    await act(async () => result.current.onFavourite(5, 33, null));
    expect(save).toHaveBeenCalledTimes(1);
    expect(add).not.toHaveBeenCalled();
  });

  it("the heart of a saved recipe turns it on or off", async () => {
    favourites.data = {
      ids: [
        { recipeId: 90, recipeType: "community" },
        { recipeId: 91, recipeType: "mealPlan" },
      ],
    };
    const { result } = setup();
    expect([...result.current.favouriteIds]).toEqual([90]);
    await act(async () => result.current.onFavourite(5, 33, 90));
    expect(toggle).toHaveBeenCalledWith({
      recipeId: 90,
      recipeType: "community",
    });
    expect(save).not.toHaveBeenCalled();
  });

  it("opens the saved recipe's page", () => {
    const { result } = setup();
    result.current.onOpen(90);
    expect(navigate).toHaveBeenCalledWith("FeaturedRecipeDetail", {
      recipeId: 90,
      recipeType: "community",
    });
  });

  describe("says a new recipe out loud", () => {
    const spoken = () =>
      vi.mocked(AccessibilityInfo.announceForAccessibility).mock.calls.flat();
    beforeEach(() => {
      vi.spyOn(AccessibilityInfo, "announceForAccessibility");
    });

    it("once, with its allergen warning", () => {
      const { rerender } = setup();
      const next = {
        loaded: true,
        newestReplyId: 7,
        newestRecipe: recipe(7, "Contains milk"),
      };
      rerender(next);
      rerender({ ...next, newestRecipe: { ...next.newestRecipe } });
      expect(spoken()).toEqual([
        "Recipe ready: Soup 7. Allergen warning: Contains milk",
      ]);
    });

    it("but not one that was there when the chat opened", () => {
      const { rerender } = renderHook(
        (p: Parameters<typeof useCoachHomeRecipes>[0]) =>
          useCoachHomeRecipes(p),
        {
          initialProps: {
            loaded: false,
            newestReplyId: null,
            newestRecipe: null,
          } as Parameters<typeof useCoachHomeRecipes>[0],
        },
      );
      rerender({ loaded: true, newestReplyId: 5, newestRecipe: recipe(5) });
      expect(spoken()).toEqual([]);
      // The same chat, a new recipe: now it speaks.
      rerender({ loaded: true, newestReplyId: 7, newestRecipe: recipe(7) });
      expect(spoken()).toEqual(["Recipe ready: Soup 7"]);
    });
  });
});
