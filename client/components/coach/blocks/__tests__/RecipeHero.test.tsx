// @vitest-environment jsdom
import React from "react";
import { fireEvent, screen } from "@testing-library/react";
import { renderComponent } from "../../../../../test/utils/render-component";
import RecipeHero from "../RecipeHero";
import type { RecipeCard } from "@shared/schemas/coach-blocks";

const { query, seen } = vi.hoisted(() => ({
  query: {
    current: { data: undefined, isError: false, isLoading: false } as unknown,
  },
  seen: [] as { queryKey: unknown[]; enabled?: boolean }[],
}));
vi.mock("@tanstack/react-query", async (orig) => ({
  ...(await orig<typeof import("@tanstack/react-query")>()),
  useQuery: (opts: { queryKey: unknown[]; enabled?: boolean }) =>
    seen.push(opts) && opts.enabled === false
      ? { data: undefined, isError: false, isLoading: false }
      : query.current,
}));
vi.mock("@/hooks/useHaptics", () => ({
  useHaptics: () => ({
    selection: vi.fn(),
    impact: vi.fn(),
    notification: vi.fn(),
  }),
}));

const block: RecipeCard = {
  type: "recipe_card",
  recipe: {
    title: "Berry smoothie",
    calories: 320,
    protein: 18,
    prepTime: "5 min",
    imageUrl: null,
    recipeId: 42,
    source: "generated",
  },
};

const full = {
  id: 42,
  title: "Berry smoothie",
  servings: 2,
  ingredients: [
    { name: "berries", quantity: "1", unit: "cup" },
    { name: "yogurt", quantity: "1/2", unit: "cup" },
  ],
  instructions: ["Add everything to the blender.", "Blend until smooth."],
};

function setup() {
  const onAction = vi.fn();
  const onAsk = vi.fn();
  renderComponent(
    <RecipeHero block={block} onAction={onAction} onAsk={onAsk} />,
  );
  return { onAction, onAsk };
}

beforeEach(() => {
  query.current = { data: full, isError: false, isLoading: false };
  seen.length = 0;
});

describe("RecipeHero", () => {
  it("previews the recipe and reads its facts in words", () => {
    setup();
    expect(screen.getByText("Berry smoothie")).toBeDefined();
    expect(screen.getByText("5 min · 320 kcal · 18 g protein")).toBeDefined();
    expect(
      screen.getByLabelText(
        "Recipe: Berry smoothie. 5 min, 320 calories, 18 grams of protein",
      ),
    ).toBeDefined();
    expect(screen.queryByText("Blend until smooth.")).toBeNull();
  });

  it("grows into the full recipe: yield, ingredients and steps", () => {
    setup();
    fireEvent.click(screen.getByLabelText("Full recipe, Berry smoothie"));
    expect(screen.getByText("1 cup berries")).toBeDefined();
    expect(screen.getByText("Blend until smooth.")).toBeDefined();
    fireEvent.click(screen.getByLabelText("4 servings"));
    expect(screen.getByText("2 cup berries")).toBeDefined();
    expect(screen.getByText("1 cup yogurt")).toBeDefined();
  });

  it("asks the Coach to add to the plan and groceries, so a card confirms", () => {
    const { onAsk } = setup();
    fireEvent.click(screen.getByLabelText("Full recipe, Berry smoothie"));
    fireEvent.click(screen.getByLabelText("4 servings"));
    fireEvent.click(screen.getByLabelText("Add to plan"));
    expect(onAsk).toHaveBeenCalledWith('Add "Berry smoothie" to my meal plan');
    fireEvent.click(screen.getByLabelText("Add to groceries"));
    expect(onAsk).toHaveBeenCalledWith(
      'Add the ingredients for "Berry smoothie" (4 servings) to my grocery list',
    );
  });

  it("starts cook mode on the recipe", () => {
    const { onAction } = setup();
    fireEvent.click(screen.getByLabelText("Full recipe, Berry smoothie"));
    fireEvent.click(screen.getByLabelText("Start cooking Berry smoothie"));
    expect(onAction).toHaveBeenCalledWith({
      type: "navigate",
      screen: "CookMode",
      params: { recipeId: 42, recipeType: "community" },
    });
  });

  it("offers the recipe page when the full recipe can't load", () => {
    query.current = { data: undefined, isError: true, isLoading: false };
    const { onAction } = setup();
    fireEvent.click(screen.getByLabelText("Full recipe, Berry smoothie"));
    fireEvent.click(screen.getByLabelText("Open the recipe page"));
    expect(onAction).toHaveBeenCalledWith({
      type: "navigate",
      screen: "FeaturedRecipeDetail",
      params: { recipeId: 42, recipeType: "community" },
    });
  });

  it("is read-only without actions: no add or cook buttons", () => {
    renderComponent(<RecipeHero block={block} />);
    fireEvent.click(screen.getByLabelText("Full recipe, Berry smoothie"));
    expect(screen.queryByLabelText("Add to plan")).toBeNull();
    expect(screen.queryByLabelText("Start cooking Berry smoothie")).toBeNull();
  });

  it("reads the recipe page's own query, only once opened", () => {
    setup();
    expect(seen.at(-1)).toMatchObject({
      queryKey: ["/api/recipes/42"],
      enabled: false,
    });
    fireEvent.click(screen.getByLabelText("Full recipe, Berry smoothie"));
    expect(seen.at(-1)).toMatchObject({ enabled: true });
  });

  it("shows a skeleton while the recipe loads", () => {
    query.current = { data: undefined, isError: false, isLoading: true };
    setup();
    fireEvent.click(screen.getByLabelText("Full recipe, Berry smoothie"));
    expect(screen.getByLabelText("Getting the recipe")).toBeDefined();
  });

  it("with no stated yield: no servings chips, own amounts, no count asked", () => {
    query.current = {
      data: { ...full, servings: null },
      isError: false,
      isLoading: false,
    };
    const { onAsk } = setup();
    fireEvent.click(screen.getByLabelText("Full recipe, Berry smoothie"));
    expect(screen.queryByLabelText("2 servings")).toBeNull();
    expect(screen.getByText("1 cup berries")).toBeDefined();
    fireEvent.click(screen.getByLabelText("Add to groceries"));
    expect(onAsk).toHaveBeenCalledWith(
      'Add the ingredients for "Berry smoothie" to my grocery list',
    );
  });

  it("sends each ask once, and none while a reply is on its way", () => {
    const onAsk = vi.fn();
    const { rerender } = renderComponent(
      <RecipeHero block={block} onAsk={onAsk} busy />,
    );
    fireEvent.click(screen.getByLabelText("Full recipe, Berry smoothie"));
    fireEvent.click(screen.getByLabelText("Add to plan"));
    expect(onAsk).not.toHaveBeenCalled();
    rerender(<RecipeHero block={block} onAsk={onAsk} />);
    fireEvent.click(screen.getByLabelText("Add to plan"));
    fireEvent.click(screen.getByLabelText("Add to plan"));
    expect(onAsk).toHaveBeenCalledTimes(1);
  });
});
