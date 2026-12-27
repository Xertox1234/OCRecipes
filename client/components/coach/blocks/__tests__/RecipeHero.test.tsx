// @vitest-environment jsdom
import React from "react";
import { fireEvent, screen } from "@testing-library/react";
import { renderComponent } from "../../../../../test/utils/render-component";
import RecipeHero from "../RecipeHero";
import type { MyRecipeBlock, RecipeCard } from "@shared/schemas/coach-blocks";

const { query, seen } = vi.hoisted(() => ({
  query: {
    current: { data: undefined, isError: false, isLoading: false } as unknown,
  },
  seen: [] as {
    queryKey: unknown[];
    enabled?: boolean;
    queryFn?: () => Promise<unknown>;
  }[],
}));
const { apiRequest } = vi.hoisted(() => ({ apiRequest: vi.fn() }));
vi.mock("@/lib/query-client", async (orig) => ({
  ...(await orig<typeof import("@/lib/query-client")>()),
  apiRequest,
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

it("reports its Cook button, so the Coach knows", () => {
  const onTap = vi.fn();
  renderComponent(
    <RecipeHero block={block} onAction={vi.fn()} onTap={onTap} />,
  );
  fireEvent.click(screen.getByLabelText("Show recipe, Berry smoothie"));
  fireEvent.click(screen.getByRole("button", { name: /cook/i }));
  expect(onTap).toHaveBeenCalledExactlyOnceWith("cook");
});

it("reports the way to the recipe page", () => {
  query.current = { data: undefined, isError: true, isLoading: false };
  const onTap = vi.fn();
  renderComponent(
    <RecipeHero block={block} onAction={vi.fn()} onTap={onTap} />,
  );
  fireEvent.click(screen.getByLabelText("Show recipe, Berry smoothie"));
  fireEvent.click(screen.getByLabelText("Open the recipe page"));
  expect(onTap).toHaveBeenCalledExactlyOnceWith("view");
});

// The user's own recipes are another table, with ids of their own.
describe("the user's own recipe", () => {
  const own: MyRecipeBlock = {
    type: "my_recipe",
    recipe: {
      recipeId: 42,
      title: "Red curry tofu",
      calories: 550,
      protein: null,
      minutes: null,
      imageUrl: null,
    },
  };
  const open = (onAction = vi.fn()) => {
    renderComponent(<RecipeHero block={own} onAction={onAction} />);
    fireEvent.click(screen.getByLabelText("Show recipe, Red curry tofu"));
    return onAction;
  };

  it("shows only the figures it was saved with", () => {
    renderComponent(<RecipeHero block={own} />);
    expect(screen.getByText("550 kcal")).toBeDefined();
    expect(
      screen.getByLabelText("Recipe: Red curry tofu. 550 calories"),
    ).toBeDefined();
  });

  it("has no line of figures when it was saved with none", () => {
    renderComponent(
      <RecipeHero
        block={{ ...own, recipe: { ...own.recipe, calories: null } }}
      />,
    );
    expect(screen.getByLabelText("Recipe: Red curry tofu")).toBeDefined();
  });

  it("reads the user's recipe, not the community one with its number", async () => {
    open();
    const read = seen.filter((q) => q.enabled !== false);
    expect(read.length).toBeGreaterThan(0);
    for (const q of read) {
      expect(q.queryKey).toEqual(["/api/meal-plan/recipes", 42]);
    }
    apiRequest.mockResolvedValue({ json: async () => full });
    expect(await read[0].queryFn?.()).toEqual(full);
    expect(apiRequest).toHaveBeenCalledWith("GET", "/api/meal-plan/recipes/42");
  });

  it("shows its stored amounts as a cook would write them", () => {
    query.current = {
      data: {
        ...full,
        ingredients: [
          { name: "tofu", quantity: "250.00", unit: "g" },
          { name: "basil", quantity: null, unit: null },
        ],
      },
      isError: false,
    };
    open();
    expect(screen.getByText("250 g tofu")).toBeDefined();
    expect(screen.getByText("basil")).toBeDefined();
  });

  it("starts cooking the user's recipe", () => {
    const onAction = open();
    fireEvent.click(screen.getByLabelText("Start cooking Red curry tofu"));
    expect(onAction).toHaveBeenCalledWith({
      type: "navigate",
      screen: "CookMode",
      params: {
        recipeId: 42,
        recipeType: "mealPlan",
        title: "Red curry tofu",
        servings: 2,
      },
    });
  });

  it("has no headings or buttons for what it was saved without", () => {
    query.current = {
      data: { ...full, ingredients: [], instructions: [" "] },
      isError: false,
      isLoading: false,
    };
    renderComponent(
      <RecipeHero block={own} onAction={vi.fn()} onAsk={vi.fn()} />,
    );
    fireEvent.click(screen.getByText("Show recipe"));
    expect(screen.queryByText("Ingredients")).toBeNull();
    expect(screen.queryByText("Steps")).toBeNull();
    expect(screen.queryByText("Start cooking")).toBeNull();
    expect(screen.queryByText("Add to groceries")).toBeNull();
    expect(screen.getByText("Add to plan")).toBeDefined();
    expect(
      screen.getByText("No ingredients or steps were saved with this one."),
    ).toBeDefined();
  });

  it("opens the user's recipe page when it can't load here", () => {
    query.current = { data: undefined, isError: true };
    const onAction = open();
    fireEvent.click(screen.getByLabelText("Open the recipe page"));
    expect(onAction).toHaveBeenCalledWith({
      type: "navigate",
      screen: "FeaturedRecipeDetail",
      params: { recipeId: 42, recipeType: "mealPlan" },
    });
  });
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
    fireEvent.click(screen.getByLabelText("Show recipe, Berry smoothie"));
    expect(screen.getByText("1 cup berries")).toBeDefined();
    expect(screen.getByText("Blend until smooth.")).toBeDefined();
    fireEvent.click(screen.getByLabelText("4 servings"));
    expect(screen.getByText("2 cup berries")).toBeDefined();
    expect(screen.getByText("1 cup yogurt")).toBeDefined();
  });

  it("asks the Coach to add to the plan and groceries, so a card confirms", () => {
    const { onAsk } = setup();
    fireEvent.click(screen.getByLabelText("Show recipe, Berry smoothie"));
    fireEvent.click(screen.getByLabelText("4 servings"));
    fireEvent.click(screen.getByLabelText("Add to plan"));
    expect(onAsk).toHaveBeenCalledWith(
      'Add "Berry smoothie" to my meal plan',
      "plan",
    );
    fireEvent.click(screen.getByLabelText("Add to groceries"));
    expect(onAsk).toHaveBeenCalledWith(
      'Add the ingredients for "Berry smoothie" (4 servings) to my grocery list:\n- 2 cup berries\n- 1 cup yogurt',
      "groceries",
    );
  });

  it("starts cook mode on the recipe, for the servings picked", () => {
    const { onAction } = setup();
    fireEvent.click(screen.getByLabelText("Show recipe, Berry smoothie"));
    fireEvent.click(screen.getByLabelText("4 servings"));
    fireEvent.click(screen.getByLabelText("Start cooking Berry smoothie"));
    expect(onAction).toHaveBeenCalledWith({
      type: "navigate",
      screen: "CookMode",
      params: {
        recipeId: 42,
        recipeType: "community",
        title: "Berry smoothie",
        servings: 4,
      },
    });
  });

  it("offers the recipe page when the full recipe can't load", () => {
    query.current = { data: undefined, isError: true, isLoading: false };
    const { onAction } = setup();
    fireEvent.click(screen.getByLabelText("Show recipe, Berry smoothie"));
    fireEvent.click(screen.getByLabelText("Open the recipe page"));
    expect(onAction).toHaveBeenCalledWith({
      type: "navigate",
      screen: "FeaturedRecipeDetail",
      params: { recipeId: 42, recipeType: "community" },
    });
  });

  it("is read-only without actions: no add or cook buttons", () => {
    renderComponent(<RecipeHero block={block} />);
    fireEvent.click(screen.getByLabelText("Show recipe, Berry smoothie"));
    expect(screen.queryByLabelText("Add to plan")).toBeNull();
    expect(screen.queryByLabelText("Start cooking Berry smoothie")).toBeNull();
  });

  it("reads the recipe page's own query, only once opened", () => {
    setup();
    expect(seen.at(-1)).toMatchObject({
      queryKey: ["/api/recipes/42"],
      enabled: false,
    });
    fireEvent.click(screen.getByLabelText("Show recipe, Berry smoothie"));
    expect(seen.at(-1)).toMatchObject({ enabled: true });
  });

  it("shows a skeleton while the recipe loads", () => {
    query.current = { data: undefined, isError: false, isLoading: true };
    setup();
    fireEvent.click(screen.getByLabelText("Show recipe, Berry smoothie"));
    expect(screen.getByLabelText("Getting the recipe")).toBeDefined();
  });

  it("with no stated yield: no servings chips, own amounts, no count asked", () => {
    query.current = {
      data: { ...full, servings: null },
      isError: false,
      isLoading: false,
    };
    const { onAsk } = setup();
    fireEvent.click(screen.getByLabelText("Show recipe, Berry smoothie"));
    expect(screen.queryByLabelText("2 servings")).toBeNull();
    expect(screen.getByText("1 cup berries")).toBeDefined();
    fireEvent.click(screen.getByLabelText("Add to groceries"));
    expect(onAsk).toHaveBeenCalledWith(
      'Add the ingredients for "Berry smoothie" to my grocery list:\n- 1 cup berries\n- 1/2 cup yogurt',
      "groceries",
    );
  });

  it("sends each ask once, and none while a reply is on its way", () => {
    const onAsk = vi.fn();
    const { rerender } = renderComponent(
      <RecipeHero block={block} onAsk={onAsk} busy />,
    );
    fireEvent.click(screen.getByLabelText("Show recipe, Berry smoothie"));
    fireEvent.click(screen.getByLabelText("Add to plan"));
    expect(onAsk).not.toHaveBeenCalled();
    rerender(<RecipeHero block={block} onAsk={onAsk} />);
    fireEvent.click(screen.getByLabelText("Add to plan"));
    // The button now reads (and is named) "Asked the Coach", and is off.
    fireEvent.click(screen.getByLabelText("Asked the Coach"));
    expect(onAsk).toHaveBeenCalledTimes(1);
  });

  it("gives the ask back when the message could not be sent", async () => {
    const onAsk = vi.fn().mockResolvedValue(false);
    renderComponent(<RecipeHero block={block} onAsk={onAsk} />);
    fireEvent.click(screen.getByLabelText("Show recipe, Berry smoothie"));
    fireEvent.click(screen.getByLabelText("Add to plan"));
    // Not marked as asked: nothing went to the Coach.
    expect(await screen.findByLabelText("Add to plan")).toBeDefined();
    fireEvent.click(screen.getByLabelText("Add to plan"));
    expect(onAsk).toHaveBeenCalledTimes(2);
    expect(onAsk).toHaveBeenLastCalledWith(
      'Add "Berry smoothie" to my meal plan',
      "plan",
    );
  });

  it("stays asked after the list has redrawn the card", () => {
    // The screen remembers what was sent; the list unmounts rows.
    renderComponent(
      <RecipeHero block={block} onAsk={vi.fn()} asked={new Set(["plan"])} />,
    );
    fireEvent.click(screen.getByLabelText("Show recipe, Berry smoothie"));
    // The spoken name is the visible text, not a fixed "Add to plan".
    expect(screen.getByLabelText("Asked the Coach")).toBeDefined();
    expect(screen.queryByLabelText("Add to plan")).toBeNull();
    expect(screen.getByLabelText("Add to groceries")).toBeDefined();
  });
});

describe("a recipe that can't be read", () => {
  it("shows the failure line when the answer is not a recipe", () => {
    query.current = {
      data: { error: "nope" },
      isError: false,
      isLoading: false,
    };
    setup();
    fireEvent.click(screen.getByLabelText("Show recipe, Berry smoothie"));
    expect(
      screen.getByText("The full recipe didn't load here.", {
        exact: false,
      }),
    ).toBeDefined();
  });

  it.each([0, -1])("offers no full recipe for id %i", (recipeId) => {
    renderComponent(
      <RecipeHero
        block={{ ...block, recipe: { ...block.recipe, recipeId } }}
      />,
    );
    expect(screen.queryByText("Show recipe")).toBeNull();
  });
});

describe("the toggle's spoken name", () => {
  it("starts with the words on it, closed and open", () => {
    setup();
    fireEvent.click(screen.getByLabelText("Show recipe, Berry smoothie"));
    expect(screen.getByLabelText("Show less, Berry smoothie")).toBeDefined();
  });
});
