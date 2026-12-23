// @vitest-environment jsdom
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

  it("scales the amounts to the servings chosen", async () => {
    const eight = await cook(RECIPE, 8);
    expect(eight.cards[0]).toMatchObject({
      ingredients: ["4 cups kidney beans", "salt"],
    });
    expect(eight.ingredients[0].line).toBe("4 cups kidney beans");
  });

  it("leaves the amounts alone when the recipe states no servings", async () => {
    const own = await cook({ ...RECIPE, servings: null }, 8);
    expect(own.ingredients[0].line).toBe("2 cups kidney beans");
  });
});
