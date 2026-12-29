// @vitest-environment jsdom
import React from "react";
import { act, fireEvent, screen } from "@testing-library/react";
import { AccessibilityInfo, type ViewInstance } from "react-native";
import { renderComponent } from "../../../../../test/utils/render-component";
import { ApiError } from "@/lib/api-error";
import { clearCardMemory } from "@/components/kit/card-memory";
import { CardPressContext } from "@/components/coach/card-press-context";
import { ReplyRetryContext } from "@/components/coach/reply-retry-context";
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
    meta?: Record<string, unknown>;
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

const { favourites, toggle } = vi.hoisted(() => ({
  favourites: {
    current: { ids: [] } as
      | { ids: { recipeId: number; recipeType: string }[] }
      | undefined,
    isError: false,
  },
  toggle: vi.fn(),
}));
const { toastError } = vi.hoisted(() => ({ toastError: vi.fn() }));
vi.mock("@/context/ToastContext", () => ({
  useToast: () => ({ error: toastError }),
}));
vi.mock("@/hooks/useFavouriteRecipes", () => ({
  useFavouriteRecipeIds: () => ({
    data: favourites.current,
    isError: favourites.isError,
  }),
  useToggleFavouriteRecipe: () => ({ mutateAsync: toggle }),
}));
// Animations that finish, so what closed is taken away.
vi.mock("@/components/kit/motion", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/components/kit/motion")>()),
  kitAnimate: (
    to: number,
    _name: string,
    _reduced: boolean,
    done?: (finished: boolean) => void,
  ) => {
    done?.(true);
    return to;
  },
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

type Props = React.ComponentProps<typeof RecipeHero>;
const ready = { isError: false, isLoading: false, refetch: vi.fn() };

function setup(props: Partial<Props> = {}, retry?: () => void) {
  const calls = {
    onAction: vi.fn(),
    onOpenPage: vi.fn(),
    onAsk: vi.fn(),
    onTap: vi.fn(),
    onSave: vi.fn(),
  };
  const all: Props = { block, live: true, cardKey: "5-0", ...calls, ...props };
  const ui = (p: Props) => (
    <ReplyRetryContext.Provider value={retry}>
      <RecipeHero {...p} />
    </ReplyRetryContext.Provider>
  );
  const view = renderComponent(ui(all));
  return {
    ...calls,
    unmount: view.unmount,
    redraw: (more: Partial<Props>) => view.rerender(ui({ ...all, ...more })),
  };
}
/** An older reply's card, opened again: nothing on it acts. */
const older: Partial<Props> = {
  live: false,
  cardKey: undefined,
  onAction: undefined,
  onAsk: undefined,
  onTap: undefined,
  onSave: undefined,
};
const button = (name: string | RegExp) =>
  screen.queryByRole("button", { name });
const press = (name: string | RegExp) => fireEvent.click(button(name)!);
const row = () => button(/^Recipe: /)!;
const openRow = () => fireEvent.click(row());
const PLAN = "Plan it or shop for it";

beforeEach(() => {
  vi.clearAllMocks();
  clearCardMemory();
  query.current = { data: full, ...ready };
  favourites.current = { ids: [] };
  favourites.isError = false;
  toggle.mockResolvedValue(undefined);
  seen.length = 0;
});

describe("the recipe's row", () => {
  it("arrives as one row that says what it is", () => {
    setup();
    expect(screen.getByText("Berry smoothie")).toBeDefined();
    expect(screen.getByText("5 min · 320 kcal · 18 g protein")).toBeDefined();
    expect(row().getAttribute("aria-label")).toBe(
      "Recipe: Berry smoothie. 5 min, 320 calories, 18 grams of protein",
    );
    expect(row().getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("Ingredients")).toBeNull();
    // No photo, and no space kept for one.
    expect(screen.queryByTestId("recipe-photo")).toBeNull();
  });

  it("has its photo when there is one", () => {
    setup({
      block: {
        ...block,
        recipe: { ...block.recipe, imageUrl: "https://x.test/a.jpg" },
      },
    });
    expect(screen.getByTestId("recipe-photo")).toBeDefined();
  });

  it("shows only the figures the user's own recipe was saved with", () => {
    setup({ block: own });
    expect(row().getAttribute("aria-label")).toBe(
      "Recipe: Red curry tofu. 550 calories",
    );
    expect(screen.getByText("550 kcal")).toBeDefined();
  });

  it("says no figures when it has none", () => {
    setup({ block: { ...own, recipe: { ...own.recipe, calories: null } } });
    expect(row().getAttribute("aria-label")).toBe("Recipe: Red curry tofu");
  });

  it("hands over its row for a screen reader", () => {
    const rowRef = React.createRef<ViewInstance>();
    setup({ rowRef });
    expect(rowRef.current).toBe(row());
  });
});

describe("the recipe's parts", () => {
  it("says how much each holds", () => {
    setup();
    openRow();
    expect(button("Servings, 2")).toBeTruthy();
    expect(button("Ingredients, 2")).toBeTruthy();
    expect(button("Steps, 2")).toBeTruthy();
    expect(button(PLAN)).toBeTruthy();
  });

  it("opens one at a time", () => {
    setup();
    openRow();
    press("Ingredients, 2");
    expect(screen.getByText("1 cup berries")).toBeDefined();
    press("Steps, 2");
    expect(screen.queryByText("1 cup berries")).toBeNull();
    expect(screen.getByLabelText("Step 2. Blend until smooth.")).toBeDefined();
  });

  it("carries the servings into the amounts, the list and cook mode, and keeps them", () => {
    const first = setup();
    openRow();
    press("Servings, 2");
    fireEvent.click(screen.getByLabelText("4 servings"));
    first.unmount();

    // The chat scrolled away and back.
    const { onAsk, onAction } = setup();
    expect(button("Servings, 4")).toBeTruthy();
    press("Ingredients, 2");
    expect(screen.getByText("2 cup berries")).toBeDefined();
    press(PLAN);
    press("Add to groceries");
    expect(onAsk).toHaveBeenCalledWith(
      'Add the ingredients for "Berry smoothie" (4 servings) to my grocery list:\n- 2 cup berries\n- 1 cup yogurt',
      "groceries",
    );
    press("Make Berry smoothie");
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

  it("has no Servings when the recipe states no yield", () => {
    query.current = { data: { ...full, servings: null }, ...ready };
    const { onAsk } = setup();
    openRow();
    expect(button(/^Servings/)).toBeNull();
    press("Ingredients, 2");
    expect(screen.getByText("1 cup berries")).toBeDefined();
    press(PLAN);
    press("Add to groceries");
    expect(onAsk).toHaveBeenCalledWith(
      'Add the ingredients for "Berry smoothie" to my grocery list:\n- 1 cup berries\n- 1/2 cup yogurt',
      "groceries",
    );
  });

  it("leaves out a part with nothing in it", () => {
    query.current = { data: { ...full, instructions: [" "] }, ...ready };
    const { redraw } = setup();
    openRow();
    expect(button(/^Steps/)).toBeNull();
    expect(button(/^Make/)).toBeNull();
    query.current = { data: { ...full, ingredients: [] }, ...ready };
    redraw({});
    expect(button(/^Ingredients/)).toBeNull();
    expect(button(/^Servings/)).toBeNull();
    press(PLAN);
    expect(button("Add to groceries")).toBeNull();
    expect(button("Add to plan")).toBeTruthy();
  });

  it("says so when neither was saved", () => {
    query.current = {
      data: { ...full, ingredients: [], instructions: [] },
      ...ready,
    };
    setup({ block: own });
    openRow();
    press("Ingredients and steps");
    expect(
      screen.getByText("No ingredients or steps were saved with this one."),
    ).toBeDefined();
  });

  it("shows stored amounts as a cook would write them", () => {
    query.current = {
      data: {
        ...full,
        ingredients: [
          { name: "tofu", quantity: "250.00", unit: "g" },
          { name: "basil", quantity: null, unit: null },
        ],
      },
      ...ready,
    };
    setup({ block: own });
    openRow();
    press("Ingredients, 2");
    expect(screen.getByText("250 g tofu")).toBeDefined();
    expect(screen.getByText("basil")).toBeDefined();
  });
});

it("tells the chat what was pressed, and what opens with it", () => {
  const onPress = vi.fn();
  renderComponent(
    <CardPressContext.Provider value={onPress}>
      <RecipeHero block={block} live />
    </CardPressContext.Provider>,
  );
  openRow();
  press("Steps, 2");
  const [[pressedRow, card], [heading, part]] = onPress.mock.calls;
  expect(pressedRow).toBe(row());
  expect(card.contains(pressedRow)).toBe(true);
  expect(heading).toBe(button("Steps, 2"));
  expect(part.contains(screen.getByText("Blend until smooth."))).toBe(true);
});

describe("reading the recipe", () => {
  it("starts when the card arrives, with the recipe page's own query", () => {
    setup();
    expect(seen.at(-1)).toMatchObject({
      queryKey: ["/api/recipes/42"],
      enabled: true,
    });
  });

  it("keeps its failure to itself for the user's own recipe, not the community one", () => {
    // The recipe chat reads the community one with this same key, and has no
    // words of its own when that fails.
    setup();
    expect(seen.at(-1)?.meta).toBeUndefined();
    setup({ block: own });
    expect(seen.at(-1)?.meta).toEqual({ silentError: true });
  });

  it("reads the user's own recipe, not the community one with its number", async () => {
    setup({ block: own });
    for (const q of seen) {
      expect(q.queryKey).toEqual(["/api/meal-plan/recipes", 42]);
    }
    apiRequest.mockResolvedValue({ json: async () => full });
    expect(await seen[0].queryFn?.()).toEqual(full);
    expect(apiRequest).toHaveBeenCalledWith("GET", "/api/meal-plan/recipes/42");
  });

  it("says nothing on its own when it arrives", () => {
    const say = vi.spyOn(AccessibilityInfo, "announceForAccessibility");
    query.current = { data: undefined, ...ready, isLoading: true };
    const { redraw } = setup();
    query.current = { data: full, ...ready };
    redraw({});
    expect(say).not.toHaveBeenCalled();
  });

  it("shows that it is loading, and offers no Make yet", () => {
    query.current = { data: undefined, ...ready, isLoading: true };
    setup();
    expect(button(/^Make/)).toBeNull();
    openRow();
    press("Ingredients");
    expect(screen.getByLabelText("Loading Ingredients")).toBeDefined();
  });

  it.each([
    ["the read failed", { data: undefined, isError: true }],
    ["the answer is no recipe", { data: { error: "nope" }, isError: false }],
  ])("offers another try when %s, and the page still opens", (_why, answer) => {
    const refetch = vi.fn();
    query.current = { ...ready, ...answer, refetch };
    const { onOpenPage, onTap } = setup();
    openRow();
    press("Steps");
    press("This didn't load. Try again");
    expect(refetch).toHaveBeenCalledOnce();
    press(PLAN);
    press("Open the recipe page");
    expect(onTap).toHaveBeenCalledExactlyOnceWith("view");
    expect(onOpenPage).toHaveBeenCalledWith({
      type: "navigate",
      screen: "FeaturedRecipeDetail",
      params: { recipeId: 42, recipeType: "community" },
    });
  });

  it("keeps a recipe it has when reading it again fails", () => {
    query.current = { ...ready, data: full, isError: true };
    setup();
    openRow();
    press("Ingredients, 2");
    expect(screen.getByText("1 cup berries")).toBeDefined();
  });

  it.each([0, -1])(
    "reads nothing for id %i, which is no recipe",
    (recipeId) => {
      setup({ block: { ...block, recipe: { ...block.recipe, recipeId } } });
      expect(seen.at(-1)).toMatchObject({ enabled: false });
      openRow();
      expect(button(/^Ingredients/)).toBeNull();
      expect(button(/^Save/)).toBeNull();
      press(PLAN);
      expect(button("Add to plan")).toBeTruthy();
      expect(button("Open the recipe page")).toBeNull();
    },
  );
});

describe("asking the Coach", () => {
  const openPlan = () => {
    openRow();
    press(PLAN);
  };

  it("sends each ask once, and none while a reply is on its way", () => {
    const { onAsk, redraw } = setup({ busy: true });
    openPlan();
    press("Add to plan");
    expect(onAsk).not.toHaveBeenCalled();
    redraw({ busy: false });
    press("Add to plan");
    expect(onAsk).toHaveBeenCalledWith(
      'Add "Berry smoothie" to my meal plan',
      "plan",
    );
    // It now reads, and is named, "Asked the Coach", and is off.
    press("Asked the Coach");
    expect(onAsk).toHaveBeenCalledTimes(1);
  });

  it("offers it again when the message didn't go", async () => {
    const onAsk = vi.fn().mockResolvedValue(false);
    setup({ onAsk });
    openPlan();
    press("Add to plan");
    expect(
      await screen.findByRole("button", { name: "Add to plan" }),
    ).toBeDefined();
    press("Add to plan");
    expect(onAsk).toHaveBeenCalledTimes(2);
    await act(async () => {});
  });

  it("stays asked after the list has redrawn the card", () => {
    setup({ asked: new Set(["plan"] as const) });
    openPlan();
    expect(button("Asked the Coach")).toBeTruthy();
    expect(button("Add to plan")).toBeNull();
    expect(button("Add to groceries")).toBeTruthy();
  });
});

describe("under the card", () => {
  it("makes the recipe, open or closed, and tells the Coach", () => {
    const { onAction, onTap } = setup({ block: own });
    press("Make Red curry tofu");
    expect(onTap).toHaveBeenCalledExactlyOnceWith("cook");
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

  const SAVE = "Save Berry smoothie to your favourites";
  const SAVED = "Saved, Berry smoothie";
  const dal = { recipeId: 42, recipeType: "community" };

  it("saves it to the favourites, and takes it back", () => {
    const { onSave, redraw } = setup();
    press(SAVE);
    expect(toggle).toHaveBeenCalledExactlyOnceWith(dal);
    expect(onSave).toHaveBeenCalledOnce();
    favourites.current = { ids: [dal] };
    redraw({});
    expect(button(SAVE)).toBeNull();
    press(SAVED);
    expect(toggle).toHaveBeenCalledTimes(2);
    expect(onSave).toHaveBeenCalledOnce();
  });

  describe("a save that fails", () => {
    const busy = new ApiError("429: Too many requests", "RATE_LIMITED", 429);
    const full = new ApiError("403: Limit", "LIMIT_REACHED", 403);
    const broken = new ApiError("500: Oops", undefined, 500);
    /** Saves, and hands over what ends that save. */
    const save = () => {
      const release = vi.fn();
      const view = setup({ onSave: () => release });
      let fail: (error: Error) => Promise<void> = async () => {};
      toggle.mockImplementationOnce(
        () =>
          new Promise((_, reject) => {
            fail = (error) => act(async () => reject(error));
          }),
      );
      press(SAVE);
      return { ...view, release, fail: (error: Error) => fail(error) };
    };

    it("says so when the server refused, and gives Try again back", async () => {
      const { fail, release } = save();
      expect(release).not.toHaveBeenCalled();
      await fail(busy);
      expect(toastError).toHaveBeenCalledExactlyOnceWith(
        "Couldn't save that. Please try again.",
      );
      expect(release).toHaveBeenCalledOnce();
    });

    it("says it couldn't be removed when that was refused", async () => {
      favourites.current = { ids: [dal] };
      setup();
      toggle.mockRejectedValueOnce(busy);
      await act(async () => press(SAVED));
      expect(toastError).toHaveBeenCalledExactlyOnceWith(
        "Couldn't remove that. Please try again.",
      );
    });

    it("says so once the row has left the list, too", async () => {
      const { fail, unmount } = save();
      unmount();
      await fail(busy);
      expect(toastError).toHaveBeenCalledOnce();
    });

    it("says so when it was tapped again before the answer", async () => {
      const { fail, redraw } = save();
      favourites.current = { ids: [dal] };
      redraw({});
      press(SAVED);
      await fail(busy);
      expect(toastError).toHaveBeenCalledOnce();
    });

    it("leaves the limit to its own alert, but nothing was saved", async () => {
      const { fail, release } = save();
      await fail(full);
      expect(toastError).not.toHaveBeenCalled();
      expect(release).toHaveBeenCalledOnce();
    });

    it("leaves a server error to the app: it may have been saved", async () => {
      const { fail, release } = save();
      await fail(broken);
      expect(toastError).not.toHaveBeenCalled();
      expect(release).not.toHaveBeenCalled();
    });
  });

  it("waits until it knows what is saved: a tap would take a saved one away", () => {
    favourites.current = undefined;
    const { redraw } = setup();
    press(SAVE);
    expect(toggle).not.toHaveBeenCalled();
    favourites.isError = true;
    redraw({});
    expect(button(SAVE)).toBeNull();
  });

  it("doesn't count one that was saved before as saved from here", () => {
    favourites.current = { ids: [dal] };
    const { onSave } = setup();
    expect(button(SAVED)).toBeTruthy();
    expect(onSave).not.toHaveBeenCalled();
  });

  it("has no Save for the user's own recipe", () => {
    setup({ block: own });
    expect(button(/^Save/)).toBeNull();
  });

  it("offers Try again only where the reply can be asked again", () => {
    const retry = vi.fn();
    const { unmount } = setup({}, retry);
    press("Try again");
    expect(retry).toHaveBeenCalledOnce();
    unmount();
    setup();
    expect(button("Try again")).toBeNull();
  });
});

describe("on an older reply", () => {
  it("starts at its headings and only reads, but opens the page", () => {
    const { onOpenPage } = setup(older, vi.fn());
    expect(row().getAttribute("aria-expanded")).toBe("true");
    press("Servings, 2");
    fireEvent.click(screen.getByLabelText("4 servings"));
    press("Ingredients, 2");
    expect(screen.getByText("2 cup berries")).toBeDefined();
    for (const name of [PLAN, /^Make/, /^Save/, "Try again"]) {
      expect(button(name)).toBeNull();
    }
    press("The recipe page");
    expect(button("Add to plan")).toBeNull();
    press("Open the recipe page");
    expect(onOpenPage).toHaveBeenCalledOnce();
  });
});
