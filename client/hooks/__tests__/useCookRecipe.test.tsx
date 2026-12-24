// @vitest-environment jsdom
import { onlineManager } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { createQueryWrapper } from "../../../test/utils/query-wrapper";
import { useCookRecipe } from "../useCookRecipe";

vi.mock("@/lib/query-client", () => ({ apiRequest: vi.fn() }));

const RECIPE = {
  title: "Bean chili",
  servings: 4,
  ingredients: [
    { name: "kidney beans", quantity: "2", unit: "cups" },
    { name: "salt", quantity: "", unit: "" },
  ],
  instructions: ["Add the beans."],
};

const cook = async (recipe: object, servings?: number | null) => {
  const { wrapper, queryClient } = createQueryWrapper();
  queryClient.setQueryData(["/api/recipes/7"], recipe);
  const { result } = renderHook(() => useCookRecipe(7, "community", servings), {
    wrapper,
  });
  await waitFor(() => expect(result.current.cards).toHaveLength(2));
  return result.current;
};

describe("useCookRecipe", () => {
  it("gives the recipe's own amounts", async () => {
    const own = await cook(RECIPE);
    expect(own.cards[0]).toEqual({
      kind: "ready",
      ingredients: ["2 cups kidney beans", "salt"],
    });
    expect(own.ingredients).toEqual([
      { name: "kidney beans", line: "2 cups kidney beans" },
      { name: "salt", line: "salt" },
    ]);
  });

  it("writes amounts as the recipe page does, not as they are stored", async () => {
    const own = await cook({
      ...RECIPE,
      ingredients: [
        { name: "yogurt", quantity: "250.00", unit: "g" },
        { name: "pepper", quantity: "0.50", unit: "tsp" },
        { name: "salt", quantity: "a pinch", unit: null },
        { name: "cream", quantity: "0.33", unit: "cup" },
      ],
    });
    expect(own.ingredients.map((i) => i.line)).toEqual([
      "250 g yogurt",
      "1/2 tsp pepper",
      "a pinch salt",
      "0.33 cup cream",
    ]);
  });

  it("scales the amounts to the servings chosen", async () => {
    const eight = await cook(RECIPE, 8);
    expect(eight.cards[0]).toMatchObject({
      ingredients: ["4 cups kidney beans", "salt"],
    });
    expect(eight.ingredients[0].line).toBe("4 cups kidney beans");
  });

  it("says which servings the steps are written for, only when scaled", async () => {
    expect((await cook(RECIPE, 8)).scaledFrom).toBe(4);
    expect((await cook(RECIPE, 4)).scaledFrom).toBeNull();
    expect((await cook(RECIPE)).scaledFrom).toBeNull();
  });

  it("marks an amount it could not scale", async () => {
    const recipe = {
      ...RECIPE,
      ingredients: [
        { name: "garlic", quantity: "2-3", unit: "cloves" },
        { name: "lemon", quantity: "½", unit: "" },
        { name: "salt", quantity: "a pinch", unit: "" },
      ],
    };
    expect((await cook(recipe, 8)).ingredients.map((i) => i.line)).toEqual([
      "2-3 cloves garlic (not adjusted)",
      "½ lemon (not adjusted)",
      "a pinch salt",
    ]);
    expect((await cook(recipe)).ingredients[0].line).toBe("2-3 cloves garlic");
  });

  it("tells offline from a recipe with no steps", () => {
    onlineManager.setOnline(false);
    const { wrapper } = createQueryWrapper();
    const { result, unmount } = renderHook(
      () => useCookRecipe(7, "community"),
      { wrapper },
    );
    expect(result.current).toMatchObject({ isOffline: true, isError: false });
    unmount();
    onlineManager.setOnline(true);
  });

  it("never rounds an amount away at the recipe's own size", async () => {
    const own = await cook({
      ...RECIPE,
      ingredients: [
        { name: "saffron", quantity: "0.04", unit: "g" },
        { name: "yeast", quantity: "0.01", unit: "g" },
        { name: "flour", quantity: "1.15", unit: "kg" },
        { name: "stock", quantity: "1.10", unit: "l" },
      ],
    });
    expect(own.ingredients.map((i) => i.line)).toEqual([
      "0.04 g saffron",
      "0.01 g yeast",
      "1.15 kg flour",
      "1.1 l stock",
    ]);
  });

  it("counts from one serving, as its page does, when the recipe states none", async () => {
    const recipe = { ...RECIPE, servings: null };
    const three = await cook(recipe, 3);
    expect(three.ingredients[0].line).toBe("6 cups kidney beans");
    expect(three.scaledFrom).toBe(1);
    expect((await cook(recipe)).ingredients[0].line).toBe(
      "2 cups kidney beans",
    );
  });
});
