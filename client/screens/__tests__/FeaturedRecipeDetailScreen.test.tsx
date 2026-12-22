// @vitest-environment jsdom
//
// P2-2026-09-23 (M19, 2026-09-23 front-end audit): FeaturedRecipeDetailScreen
// previously collapsed EVERY query failure (network, 5xx, a genuine 404) into
// the same static "Recipe not found" copy with no retry — a network blip and
// a permanently-missing recipe are not the same failure, and telling the user
// "not found" for a transient error asserts a false cause (see
// docs/solutions/logic-errors/network-failure-rendered-as-wrong-credentials-2026-08-08.md).
//
// The error-branching suites exercise the `recipeType: "mealPlan"` branch
// which has an explicit `apiRequest`-backed queryFn that's easy to mock and
// reject with a real `ApiError`. The `community` branch uses the QueryClient's
// default queryFn (`getQueryFn`), which `renderComponent`'s bare test
// QueryClient does not register — the error-branching logic under test
// (isNotFoundError / EmptyState / retry) is shared by both branches
// regardless of which query supplies the error, so this is full coverage of
// the fix, not a narrowed one.
import React from "react";
import {
  act,
  cleanup,
  render,
  screen,
  fireEvent,
  waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import * as RN from "react-native";
import { renderComponent } from "../../../test/utils/render-component";
import FeaturedRecipeDetailScreen from "../FeaturedRecipeDetailScreen";
import { ApiError } from "@/lib/api-error";
import { recipeStatsKey } from "@/lib/query-keys";
import { ErrorCode } from "@shared/constants/error-codes";
import {
  getUnreadGeneratedRecipeIds,
  markGeneratedRecipeUnread,
} from "@/hooks/useGeneratedRecipeNotices";

const {
  mockApiRequest,
  mockRouteParams,
  mockNavigate,
  mockReset,
  mockReplace,
  mockDetailProps,
} = vi.hoisted(() => ({
  mockApiRequest: vi.fn(),
  mockRouteParams: {
    current: {
      recipeId: 42,
      recipeType: "mealPlan",
    } as {
      recipeId: number;
      recipeType: "mealPlan" | "community";
    },
  },
  mockNavigate: vi.fn(),
  mockReset: vi.fn(),
  mockReplace: vi.fn(),
  mockDetailProps: { current: null as Record<string, unknown> | null },
}));

// The sheet's top inset: 0 as on iOS (a page sheet starts below the status
// bar); a test sets it to stand in for Android's edge-to-edge status bar.
const { mockSheetTop } = vi.hoisted(() => ({ mockSheetTop: { current: 0 } }));
vi.mock("@/components/page-sheet-utils", () => ({
  pageSheetTopInset: () => mockSheetTop.current,
}));

vi.mock("@react-navigation/native", () => ({
  useNavigation: () => ({
    navigate: mockNavigate,
    reset: mockReset,
    replace: mockReplace,
  }),
  useRoute: () => ({ params: mockRouteParams.current }),
}));

vi.mock("@/lib/query-client", async (importOriginal) => ({
  // The real predicate: the screen defers to it to know when the global
  // error toast will announce a failure itself.
  shouldSurfaceQueryError: (
    await importOriginal<typeof import("@/lib/query-client")>()
  ).shouldSurfaceQueryError,
  apiRequest: (...args: unknown[]) => mockApiRequest(...args),
  resolveImageUrl: (uri: string | null | undefined) => uri ?? null,
}));

// Thin double — this screen's own error/loading/not-found branching is the
// system under test; RecipeDetailContent's internals (nutrition cards,
// favouriting, cookbook picker, etc.) are a different component's concern.
vi.mock("@/components/RecipeDetailContent", () => ({
  RecipeDetailContent: (props: { title: string } & Record<string, unknown>) => {
    mockDetailProps.current = props;
    return (
      <div data-testid="recipe-detail-content">
        {props.title}
        {props.afterInstructions as React.ReactNode}
      </div>
    );
  },
}));

// Its own test covers it; here only its place on the page matters.
vi.mock("@/components/RecipeTriedBar", () => ({ RecipeTriedBar: () => null }));

vi.mock("@/components/recipe-detail", () => ({
  RecipeDetailSkeleton: () => <div data-testid="recipe-detail-skeleton" />,
}));

beforeEach(() => {
  mockSheetTop.current = 0;
  mockRouteParams.current = { recipeId: 42, recipeType: "mealPlan" };
  mockApiRequest.mockReset();
});

afterEach(() => {
  cleanup();
});

describe("FeaturedRecipeDetailScreen — generic errors get a retry, not 'Recipe not found'", () => {
  it("shows generic error copy + Try Again for a network failure", async () => {
    mockApiRequest.mockRejectedValue(new TypeError("Network request failed"));

    renderComponent(<FeaturedRecipeDetailScreen />);

    expect(await screen.findByText("Couldn't load this recipe")).toBeDefined();
    expect(screen.getByText("Try Again")).toBeDefined();
    expect(screen.queryByText("Recipe not found")).toBeNull();
  });

  it("shows generic error copy + Try Again for a 500", async () => {
    mockApiRequest.mockRejectedValue(
      new ApiError("500: Internal Server Error", ErrorCode.INTERNAL_ERROR, 500),
    );

    renderComponent(<FeaturedRecipeDetailScreen />);

    expect(await screen.findByText("Couldn't load this recipe")).toBeDefined();
    expect(screen.getByText("Try Again")).toBeDefined();
  });

  it("calls the query's refetch when Try Again is pressed", async () => {
    mockApiRequest.mockRejectedValue(new TypeError("Network request failed"));

    renderComponent(<FeaturedRecipeDetailScreen />);
    await screen.findByText("Try Again");
    const callsBeforeRetry = mockApiRequest.mock.calls.length;

    fireEvent.click(screen.getByText("Try Again"));

    await waitFor(() => {
      expect(mockApiRequest.mock.calls.length).toBeGreaterThan(
        callsBeforeRetry,
      );
    });
  });
});

describe("FeaturedRecipeDetailScreen — a genuine 404 is 'not found', not a retryable error", () => {
  it("shows 'Recipe not found' with no retry button for a 404", async () => {
    mockApiRequest.mockRejectedValue(
      new ApiError("404: Recipe not found", ErrorCode.NOT_FOUND, 404),
    );

    renderComponent(<FeaturedRecipeDetailScreen />);

    expect(await screen.findByText("Recipe not found")).toBeDefined();
    expect(screen.queryByText("Try Again")).toBeNull();
    expect(screen.queryByText("Couldn't load this recipe")).toBeNull();
  });
});

describe("FeaturedRecipeDetailScreen — generic error is announced for screen readers", () => {
  let announceSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    announceSpy = vi.spyOn(RN.AccessibilityInfo, "announceForAccessibility");
  });

  afterEach(() => {
    announceSpy.mockRestore();
  });

  it("announces once when the generic-error state is reached", async () => {
    mockApiRequest.mockRejectedValue(new TypeError("Network request failed"));

    renderComponent(<FeaturedRecipeDetailScreen />);
    await screen.findByText("Couldn't load this recipe");

    expect(announceSpy).toHaveBeenCalledExactlyOnceWith(
      "Couldn't load this recipe. Try again.",
    );
  });

  it("announces 'Recipe not found.' (not the generic-error copy) for a 404", async () => {
    mockApiRequest.mockRejectedValue(
      new ApiError("404: Recipe not found", ErrorCode.NOT_FOUND, 404),
    );

    renderComponent(<FeaturedRecipeDetailScreen />);
    await screen.findByText("Recipe not found");

    expect(announceSpy).toHaveBeenCalledExactlyOnceWith("Recipe not found.");
  });

  it("does not announce on the happy path", async () => {
    mockApiRequest.mockResolvedValue({
      json: async () => ({ id: 42, title: "Pancakes", ingredients: [] }),
    });

    renderComponent(<FeaturedRecipeDetailScreen />);
    await screen.findByText("Pancakes");

    expect(announceSpy).not.toHaveBeenCalled();
  });
});

// The community query keeps the global error toast (RecipeChatScreen shares
// its key and has no error UI of its own). Toast.tsx announces its message on
// iOS, and it lands in the same commit as this screen's own announcement —
// iOS drops one of two same-commit announcements. So when the toast will
// surface the error (network/5xx), the screen stays quiet; a 404 is
// suppressed by the toast net, so the screen still announces it.
describe("FeaturedRecipeDetailScreen — community errors don't double-announce with the global toast", () => {
  let announceSpy: ReturnType<typeof vi.spyOn>;

  function renderCommunity(queryError: Error) {
    mockRouteParams.current = {
      recipeId: 42,
      recipeType: "community",
    } as unknown as typeof mockRouteParams.current;
    const queryClient = new QueryClient({
      defaultOptions: {
        queries: {
          retry: false,
          queryFn: () => Promise.reject(queryError),
        },
      },
    });
    render(
      <QueryClientProvider client={queryClient}>
        <FeaturedRecipeDetailScreen />
      </QueryClientProvider>,
    );
  }

  beforeEach(() => {
    announceSpy = vi.spyOn(RN.AccessibilityInfo, "announceForAccessibility");
  });

  afterEach(() => {
    announceSpy.mockRestore();
    cleanup();
    mockRouteParams.current = { recipeId: 42, recipeType: "mealPlan" };
  });

  it("does not announce a network failure the global toast will announce", async () => {
    renderCommunity(new TypeError("Network request failed"));
    await screen.findByText("Couldn't load this recipe");

    expect(announceSpy).not.toHaveBeenCalled();
  });

  it("still announces a 404, which the global toast suppresses", async () => {
    renderCommunity(
      new ApiError("404: Recipe not found", ErrorCode.NOT_FOUND, 404),
    );
    await screen.findByText("Recipe not found");

    expect(announceSpy).toHaveBeenCalledExactlyOnceWith("Recipe not found.");
  });
});

// The meal-plan recipe query renders its own error UI (above) and its key has
// no other live reader (useMealPlanRecipeDetail has no production call site),
// so it opts out of the global QueryCache error toast — otherwise a failure
// shows BOTH the inline error and a toast. The community query must NOT opt
// out: RecipeChatScreen shares `/api/recipes/${id}` with no error UI of its
// own and relies on the global toast.
describe("FeaturedRecipeDetailScreen — global error toast opt-out", () => {
  it("marks the meal-plan recipe query silentError, but not the shared community query", async () => {
    mockApiRequest.mockRejectedValue(new TypeError("Network request failed"));
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <FeaturedRecipeDetailScreen />
      </QueryClientProvider>,
    );
    await screen.findByText("Couldn't load this recipe");

    const cache = queryClient.getQueryCache();
    expect(
      cache.find({ queryKey: ["/api/meal-plan/recipes", 42] })?.meta,
    ).toEqual({ silentError: true });
    const communityQuery = cache.find({ queryKey: ["/api/recipes/42"] });
    expect(communityQuery).toBeDefined();
    expect(communityQuery?.meta?.silentError).toBeUndefined();
  });
});

describe("FeaturedRecipeDetailScreen — happy path is unaffected", () => {
  it("renders the loaded recipe via RecipeDetailContent", async () => {
    mockApiRequest.mockResolvedValue({
      json: async () => ({
        id: 42,
        title: "Pancakes",
        ingredients: [],
      }),
    });

    renderComponent(<FeaturedRecipeDetailScreen />);

    expect(await screen.findByText("Pancakes")).toBeDefined();
    expect(screen.queryByText("Recipe not found")).toBeNull();
    expect(screen.queryByText("Couldn't load this recipe")).toBeNull();
  });

  // Owner 2026-12-14: no sticky title band. Only the close button floats.
  it("shows no title band over the content after scrolling", async () => {
    mockApiRequest.mockResolvedValue({
      json: async () => ({ id: 42, title: "Pancakes", ingredients: [] }),
    });

    renderComponent(<FeaturedRecipeDetailScreen />);
    expect(await screen.findByText("Pancakes")).toBeDefined();

    const onScrollOffset = mockDetailProps.current?.onScrollOffset as
      | ((y: number) => void)
      | undefined;
    act(() => onScrollOffset?.(400));

    expect(screen.getAllByText("Pancakes")).toHaveLength(1);
    expect(screen.getByLabelText("Close recipe")).toBeDefined();
  });

  it("backs the status bar once scrolled when the sheet runs under it", async () => {
    mockSheetTop.current = 24;
    mockApiRequest.mockResolvedValue({
      json: async () => ({ id: 42, title: "Pancakes", ingredients: [] }),
    });

    renderComponent(<FeaturedRecipeDetailScreen />);
    expect(await screen.findByText("Pancakes")).toBeDefined();
    // At the top the hero photo runs under the status bar: no backing.
    expect(screen.queryByTestId("status-bar-backing")).toBeNull();

    const onScrollOffset = mockDetailProps.current?.onScrollOffset as
      | ((y: number) => void)
      | undefined;
    act(() => onScrollOffset?.(400));

    expect(screen.getByTestId("status-bar-backing")).toBeDefined();
  });

  it("adds no status-bar backing when the sheet starts below it", async () => {
    mockApiRequest.mockResolvedValue({
      json: async () => ({ id: 42, title: "Pancakes", ingredients: [] }),
    });

    renderComponent(<FeaturedRecipeDetailScreen />);
    expect(await screen.findByText("Pancakes")).toBeDefined();
    const onScrollOffset = mockDetailProps.current?.onScrollOffset as
      | ((y: number) => void)
      | undefined;
    act(() => onScrollOffset?.(400));

    expect(screen.queryByTestId("status-bar-backing")).toBeNull();
  });

  it("forwards every normalized field to RecipeDetailContent", async () => {
    mockApiRequest.mockResolvedValue({
      json: async () => ({
        id: 42,
        title: "Pancakes",
        description: "Fluffy",
        difficulty: "Easy",
        servings: 4,
        dietTags: ["vegetarian"],
        instructions: ["Mix", "Fry"],
        ingredients: [],
        imageUrl: "https://cdn.example/p.jpg",
        caloriesPerServing: "350",
        allergens: ["egg"],
      }),
    });

    renderComponent(<FeaturedRecipeDetailScreen />);
    await screen.findByText("Pancakes");

    expect(mockDetailProps.current).toMatchObject({
      recipeId: 42,
      recipeType: "mealPlan",
      title: "Pancakes",
      description: "Fluffy",
      difficulty: "Easy",
      servings: 4,
      dietTags: ["vegetarian"],
      instructions: ["Mix", "Fry"],
      imageUrl: "https://cdn.example/p.jpg",
      nutrition: expect.objectContaining({ calories: 350 }),
      allergens: ["egg"],
      isCanonical: false,
      cuisineOrigin: null,
    });
  });
});

// Opening a generated recipe (always a community recipe) is reading it: its
// Profile-tab mark goes, and only its own.
describe("FeaturedRecipeDetailScreen — generated recipe unread mark", () => {
  afterEach(() => {
    mockRouteParams.current = { recipeId: 42, recipeType: "mealPlan" };
  });

  it("clears this recipe's unread mark when opened as a community recipe", async () => {
    mockRouteParams.current = { recipeId: 42, recipeType: "community" };
    const queryClient = new QueryClient({
      defaultOptions: {
        queries: {
          retry: false,
          queryFn: () =>
            Promise.resolve({ id: 42, title: "Pancakes", ingredients: [] }),
        },
      },
    });
    markGeneratedRecipeUnread(queryClient, 42);
    markGeneratedRecipeUnread(queryClient, 43);

    render(
      <QueryClientProvider client={queryClient}>
        <FeaturedRecipeDetailScreen />
      </QueryClientProvider>,
    );
    await screen.findByText("Pancakes");

    expect(getUnreadGeneratedRecipeIds(queryClient)).toEqual([43]);
  });

  it("leaves the marks alone for a meal-plan recipe with the same id", async () => {
    mockApiRequest.mockResolvedValue({
      json: async () => ({ id: 42, title: "Pancakes", ingredients: [] }),
    });
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    markGeneratedRecipeUnread(queryClient, 42);

    render(
      <QueryClientProvider client={queryClient}>
        <FeaturedRecipeDetailScreen />
      </QueryClientProvider>,
    );
    await screen.findByText("Pancakes");

    expect(getUnreadGeneratedRecipeIds(queryClient)).toEqual([42]);
  });
});

describe("FeaturedRecipeDetailScreen — reporting a shared recipe", () => {
  function renderCommunityRecipe() {
    mockRouteParams.current = { recipeId: 42, recipeType: "community" };
    const queryClient = new QueryClient({
      defaultOptions: {
        queries: {
          retry: false,
          queryFn: () =>
            Promise.resolve({ id: 42, title: "Pancakes", ingredients: [] }),
        },
      },
    });
    render(
      <QueryClientProvider client={queryClient}>
        <FeaturedRecipeDetailScreen />
      </QueryClientProvider>,
    );
  }

  it("offers a report on a recipe other people can see", async () => {
    mockApiRequest.mockResolvedValue({
      json: () =>
        Promise.resolve({
          triedCount: 0,
          triedByMe: false,
          favouritedCount: 0,
          variantCount: 0,
        }),
    });
    renderCommunityRecipe();
    expect(
      await screen.findByRole("button", { name: "Report this recipe" }),
    ).toBeTruthy();
  });

  // "Remixed from X" swaps recipeId on this same screen. With the next recipe
  // already cached nothing unmounts in between, so state could carry over.
  it("starts fresh when the screen moves to another recipe", async () => {
    const stats = {
      triedCount: 0,
      triedByMe: false,
      favouritedCount: 0,
      variantCount: 0,
    };
    mockApiRequest.mockResolvedValue({ json: () => Promise.resolve(stats) });
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: Infinity } },
    });
    for (const id of [42, 43]) {
      queryClient.setQueryData([`/api/recipes/${id}`], {
        id,
        title: `Recipe ${id}`,
        ingredients: [],
      });
      queryClient.setQueryData(recipeStatsKey(id), stats);
    }
    const screenAt = (recipeId: number) => {
      mockRouteParams.current = { recipeId, recipeType: "community" };
      return (
        <QueryClientProvider client={queryClient}>
          <FeaturedRecipeDetailScreen />
        </QueryClientProvider>
      );
    };
    const { rerender } = render(screenAt(42));
    fireEvent.click(screen.getByRole("button", { name: "Report this recipe" }));
    fireEvent.click(screen.getByRole("button", { name: "Offensive" }));
    await screen.findByText("Reported. Thank you.");

    rerender(screenAt(43));

    expect(screen.getByText("Recipe 43")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Report this recipe" }),
    ).toBeTruthy();
  });

  it("offers none on a private recipe (the stats request answers 404)", async () => {
    mockApiRequest.mockRejectedValue(
      new ApiError("404: Recipe not found", ErrorCode.NOT_FOUND, 404),
    );
    renderCommunityRecipe();
    await screen.findByText("Pancakes");
    await waitFor(() => expect(mockApiRequest).toHaveBeenCalled());
    expect(
      screen.queryByRole("button", { name: "Report this recipe" }),
    ).toBeNull();
  });
});
