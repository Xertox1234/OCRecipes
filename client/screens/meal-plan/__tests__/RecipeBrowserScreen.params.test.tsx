// @vitest-environment jsdom
//
// AC #4 of todos/P2-2026-08-15-recipe-browser-modal-param-contract-unenforced.md:
// prove a planned date ARRIVES AS A VALUE THE SCREEN READS. Asserting a
// navigate call's arguments does not prove this — only driving the screen's
// own `isBrowseOnly` branch (RecipeBrowserScreen.tsx:437, handleRecipePress
// at :552-564) does. This is the regression net for Step 3's RootStackNavigator
// rename (`date?` -> `plannedDate?`) — it stays GREEN against the screen's
// current (pre-rename) code too, since the screen already reads
// `plannedDate` off `route.params`; a future `date`-shaped param landing back
// in either navigator's param list would silently fall into the browse-only
// branch, and this test is what would catch that.
//
// Mocking approach mirrors MealPlanHomeScreen.test.tsx's in-repo template:
// render the REAL screen with every collaborator mocked via vi.mock, hooks
// wired through vi.hoisted() so factory closures can reference them.
//
// `@/components/meal-plan/RecipeDiscoveryFeed` is mocked even though the
// task brief's collaborator list doesn't name it. Neither test's routeParams
// includes `searchQuery`, so `debouncedQuery` starts empty and
// `isBlankBrowseState` is true on first render — the screen always shows the
// Discover feed, never the SectionList of search results, no matter what
// `useRecipeSearch` returns. The real feed drills into DiscoveryRow ->
// PresetRecipeRow -> CarouselRecipeCard, all backed by their own
// `useRecipeSearch` calls, which would each render our single stubbed
// recipe — producing duplicate "Test Personal Recipe" text and breaking
// `screen.findByText`. Replacing the whole feed with a single clickable
// element wired to the real `onOpenRecipe` prop (== the screen's own
// `handleRecipePress`, the actual system under test) sidesteps that
// rendering-fanout problem without weakening the assertion: the click still
// runs the screen's real param-driven branch.
//
// `@/hooks/useTheme`, `@/hooks/useHaptics`, and `@/hooks/useAccessibility`
// are deliberately NOT mocked (unlike the brief's suggested list) — all
// three work for real under this harness (useTheme falls back to the
// "light" colorScheme mock; useHaptics/useAccessibility resolve through the
// already-mocked expo-haptics / react-native-reanimated / RN AccessibilityInfo
// primitives) and mocking them added no safety, only more surface to keep in
// sync with the real hooks' shapes.
import React from "react";
import { screen, fireEvent, waitFor, act } from "@testing-library/react";
import { renderComponent } from "../../../../test/utils/render-component";
import * as Haptics from "expo-haptics";
import { AccessibilityInfo } from "react-native";
import { FLATLIST_DEFAULTS } from "@/constants/performance";
import { ApiError } from "@/lib/api-error";
import RecipeBrowserScreen from "../RecipeBrowserScreen";

const {
  mockMutateAsync,
  mockNavigate,
  mockGoBack,
  mockRouteParams,
  mockSearchState,
  DEFAULT_SEARCH_STATE,
  capturedSectionListProps,
  TEST_RECIPE,
  capturedFilterSheetRef,
} = vi.hoisted(() => {
  const TEST_RECIPE = {
    id: "mealPlan:42",
    // NOTE: the task brief's draft test described this as
    // `source: "mealPlan"`, but SearchableRecipe's actual `source` union
    // (shared/types/recipe-search.ts) is "personal" | "community" —
    // "personal" is what routes handleRecipePress into the
    // add-to-plan / browse-only branch this test targets. The `id` prefix
    // itself is not read for that branching (only `.split(":")[1]` is
    // parsed as the numeric recipe id), so "mealPlan:42" is kept verbatim.
    source: "personal" as const,
    userId: "test-user-id",
    title: "Test Personal Recipe",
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
    allergens: [],
  };
  const DEFAULT_SEARCH_STATE = {
    data: { results: [] as (typeof TEST_RECIPE)[], total: 0 },
    isLoading: false,
    loadMore: undefined as (() => void) | undefined,
    isFetchingNextPage: false,
  };
  return {
    mockMutateAsync: vi.fn(),
    mockNavigate: vi.fn(),
    mockGoBack: vi.fn(),
    mockRouteParams: { value: {} as Record<string, unknown> },
    mockSearchState: { value: { ...DEFAULT_SEARCH_STATE } },
    DEFAULT_SEARCH_STATE,
    capturedSectionListProps: {
      value: undefined as Record<string, unknown> | undefined,
    },
    TEST_RECIPE,
    // Populated by the @gorhom/bottom-sheet override below — lets the
    // Android-trap-release test call the filter sheet's real `.dismiss()`
    // (mirroring the real user gesture that closes it: backdrop tap or
    // swipe-down — SearchFilterSheet has no in-content close button, unlike
    // ImportRecipeSheetContent's, so this is the only way to exercise the
    // close edge without touching SearchFilterSheet.tsx, which is outside
    // this todo's Scope Contract).
    capturedFilterSheetRef: {
      current: null as { dismiss: () => void } | null,
    },
  };
});

// The system text size the screen sees; `useWindowDimensions` reports it.
const systemText = vi.hoisted(() => ({ fontScale: 1 }));

// L9 (2026-09-23 front-end audit): the search-results `AnimatedSectionList`
// must spread FLATLIST_DEFAULTS. The shared jsdom `SectionList` test mock
// (test/mocks/react-native.ts) deliberately destructures only the props
// existing tests need and drops everything else via no `...rest` — so a DOM
// assertion can never see whether `removeClippedSubviews`/`maxToRenderPerBatch`/
// `windowSize` were spread onto it. Rather than touch that shared mock (out of
// this todo's Scope Contract), override just `SectionList` here to capture the
// exact props the screen passes and render nothing — this also sidesteps
// having to support every `renderItem` dependency (FallbackImage, icons, etc.)
// for a test that only cares about the props reaching the list itself.
vi.mock("react-native", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-native")>();
  const SectionList = React.forwardRef<unknown, Record<string, unknown>>(
    (props, _ref) => {
      capturedSectionListProps.value = props;
      return null;
    },
  );
  SectionList.displayName = "SectionList";
  return {
    ...actual,
    SectionList,
    useWindowDimensions: () => ({
      width: 402,
      height: 874,
      scale: 3,
      fontScale: systemText.fontScale,
    }),
  };
});

// Wraps the shared BottomSheetModal mock (test/mocks/gorhom-bottom-sheet.ts,
// aliased in vitest.config.mts) only to capture its imperative handle into
// capturedFilterSheetRef above, forwarding the ref through unchanged so
// production's own filterSheetRef.current?.present() still works.
vi.mock("@gorhom/bottom-sheet", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@gorhom/bottom-sheet")>();
  const CapturingBottomSheetModal = React.forwardRef<
    unknown,
    Record<string, unknown>
  >((props, forwardedRef) =>
    React.createElement(
      actual.BottomSheetModal as unknown as React.ComponentType<
        Record<string, unknown>
      >,
      {
        ...props,
        ref: (instance: { dismiss: () => void } | null) => {
          capturedFilterSheetRef.current = instance;
          if (typeof forwardedRef === "function") forwardedRef(instance);
          else if (forwardedRef)
            (forwardedRef as React.MutableRefObject<unknown>).current =
              instance;
        },
      },
    ),
  );
  CapturingBottomSheetModal.displayName = "CapturingBottomSheetModal";
  return { ...actual, BottomSheetModal: CapturingBottomSheetModal };
});

vi.mock("@react-navigation/native", () => ({
  useNavigation: () => ({
    navigate: mockNavigate,
    goBack: mockGoBack,
    setOptions: vi.fn(),
  }),
  useRoute: () => ({ params: mockRouteParams.value }),
}));

const { mockFeedRecipe } = vi.hoisted(() => ({
  mockFeedRecipe: { value: { title: "" } },
}));
const { mockToastSuccess, mockToastError } = vi.hoisted(() => ({
  mockToastSuccess: vi.fn(),
  mockToastError: vi.fn(),
}));

vi.mock("@/context/ToastContext", () => ({
  useToast: () => ({
    success: mockToastSuccess,
    error: mockToastError,
    info: vi.fn(),
  }),
}));

vi.mock("@/context/PremiumContext", () => ({
  usePremiumContext: () => ({ isPremium: false, isPremiumResolved: true }),
}));

const { mockConfirmPick } = vi.hoisted(() => ({
  mockConfirmPick: vi.fn(async () => ({
    proceed: true,
    note: null as string | null,
  })),
}));
vi.mock("@/hooks/useConfirmPlanPick", () => ({
  useConfirmPlanPick: () => mockConfirmPick,
}));

vi.mock("@/hooks/useMealPlan", () => ({
  useAddMealPlanItem: () => ({
    mutateAsync: mockMutateAsync,
    isPending: false,
  }),
}));

vi.mock("@/hooks/useFavouriteRecipes", () => ({
  useFavouriteRecipeIds: () => ({ data: { ids: [] } }),
  useToggleFavouriteRecipe: () => ({ mutate: vi.fn() }),
}));

// Screen-level call only (localSearch = useRecipeSearch(showDiscovery ? null
// : searchParams)) — always invoked regardless of showDiscovery, so it must
// resolve without hitting the real network. Its return value is NOT how
// "Test Personal Recipe" reaches the screen — see the RecipeDiscoveryFeed
// mock below for why.
vi.mock("@/hooks/useRecipeSearch", () => ({
  useRecipeSearch: () => mockSearchState.value,
}));

vi.mock("@/hooks/useInspiredSuggestions", () => {
  // Stable identities, as TanStack's mutate/reset/mutateAsync are.
  const listing = {
    data: undefined,
    isPending: false,
    error: null,
    mutate: vi.fn(),
    reset: vi.fn(),
  };
  const make = { mutateAsync: vi.fn() };
  return {
    useCreateSuggestionListing: () => listing,
    useMakeSuggestion: () => make,
  };
});

// `useAnimatedScrollHandler` isn't exported by test/mocks/react-native-reanimated.ts
// (only useSharedValue/useAnimatedStyle/etc are) — the real hook crashes
// with "useAnimatedScrollHandler is not a function" under jsdom.
vi.mock("@/hooks/useScrollLinkedHeader", () => ({
  useScrollLinkedHeader: () => ({
    scrollHandler: vi.fn(),
    headerAnimatedStyle: {},
    isBarVisible: false,
  }),
}));

vi.mock("@/hooks/useSheetBackHandler", () => ({
  useSheetBackHandler: () => ({
    onSheetChange: vi.fn(),
    onSheetAnimate: vi.fn(),
  }),
}));

vi.mock("@/components/meal-plan/SearchFilterSheet", () => ({
  SearchFilterSheet: () => null,
}));

vi.mock("@/components/meal-plan/OnlineSearchCta", () => ({
  OnlineSearchCta: () => null,
}));

vi.mock("@/components/UpgradeModal", () => ({
  UpgradeModal: () => null,
}));

vi.mock("@/components/meal-plan/RecipeDiscoveryFeed", () => ({
  RecipeDiscoveryFeed: ({
    onOpenRecipe,
    adds,
    addingId,
  }: {
    onOpenRecipe: (recipe: object) => void;
    adds?: boolean;
    addingId?: string | null;
  }) =>
    React.createElement(
      "button",
      {
        onClick: () => onOpenRecipe(mockFeedRecipe.value),
        "data-adds": String(!!adds),
        "data-adding": String(addingId),
      },
      mockFeedRecipe.value.title,
    ),
}));

describe("RecipeBrowserScreen param contract", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFeedRecipe.value = TEST_RECIPE;
    mockMutateAsync.mockResolvedValue({ id: 1 });
  });

  it("adds to the plan using the plannedDate param the screen reads", async () => {
    mockRouteParams.value = { mealType: "dinner", plannedDate: "2026-09-01" };
    renderComponent(<RecipeBrowserScreen />);

    fireEvent.click(await screen.findByText("Test Personal Recipe"));

    await waitFor(() => {
      expect(mockMutateAsync).toHaveBeenCalledWith({
        recipeId: 42,
        plannedDate: "2026-09-01",
        mealType: "dinner",
      });
    });
    expect(mockNavigate).not.toHaveBeenCalledWith(
      "FeaturedRecipeDetail",
      expect.anything(),
    );
  });

  // The screen closes on add, so the confirmation is a toast (it fires its own
  // Success haptic). Before this, a personal-recipe add closed silently.
  it("a successful add toasts the day and meal before closing", async () => {
    mockRouteParams.value = { mealType: "dinner", plannedDate: "2026-09-02" };
    renderComponent(<RecipeBrowserScreen />);

    fireEvent.click(await screen.findByText("Test Personal Recipe"));

    await waitFor(() => {
      expect(mockGoBack).toHaveBeenCalledOnce();
    });
    expect(mockToastSuccess).toHaveBeenCalledExactlyOnceWith(
      "Added to Wednesday Dinner",
    );
  });

  // Owner decision 2026-11-20: the allergen check runs before the add.
  it("checks the recipe's allergens for this slot before adding", async () => {
    mockRouteParams.value = { mealType: "dinner", plannedDate: "2026-09-02" };
    renderComponent(<RecipeBrowserScreen />);
    fireEvent.click(await screen.findByText("Test Personal Recipe"));
    await waitFor(() => expect(mockMutateAsync).toHaveBeenCalled());
    expect(mockConfirmPick).toHaveBeenCalledWith({
      slot: { plannedDate: "2026-09-02", mealType: "dinner" },
      meal: { recipeId: 42 },
    });
  });

  it("adds nothing and stays open when the user cancels at the allergy warning", async () => {
    mockRouteParams.value = { mealType: "dinner", plannedDate: "2026-09-02" };
    mockConfirmPick.mockResolvedValueOnce({ proceed: false, note: null });
    renderComponent(<RecipeBrowserScreen />);
    fireEvent.click(await screen.findByText("Test Personal Recipe"));
    await waitFor(() => expect(mockConfirmPick).toHaveBeenCalled());
    expect(mockMutateAsync).not.toHaveBeenCalled();
    expect(mockGoBack).not.toHaveBeenCalled();
    expect(mockToastSuccess).not.toHaveBeenCalled();
  });

  it("says in the success toast when allergens could not be checked", async () => {
    mockRouteParams.value = { mealType: "dinner", plannedDate: "2026-09-02" };
    mockConfirmPick.mockResolvedValueOnce({
      proceed: true,
      note: "Allergens not checked",
    });
    renderComponent(<RecipeBrowserScreen />);
    fireEvent.click(await screen.findByText("Test Personal Recipe"));
    await waitFor(() =>
      expect(mockToastSuccess).toHaveBeenCalledExactlyOnceWith(
        "Added to Wednesday Dinner. Allergens not checked.",
      ),
    );
  });

  it("a failed add shows the error toast, no success toast, and stays open", async () => {
    mockRouteParams.value = { mealType: "dinner", plannedDate: "2026-09-02" };
    mockMutateAsync.mockRejectedValue(new Error("500"));
    renderComponent(<RecipeBrowserScreen />);

    fireEvent.click(await screen.findByText("Test Personal Recipe"));

    await waitFor(() => {
      expect(mockToastError).toHaveBeenCalledOnce();
    });
    expect(mockToastSuccess).not.toHaveBeenCalled();
    expect(mockGoBack).not.toHaveBeenCalled();
  });

  // The first tap is still being answered, and says how it went.
  it("stays quiet when the server is already adding it", async () => {
    mockRouteParams.value = { mealType: "dinner", plannedDate: "2026-09-02" };
    mockMutateAsync.mockRejectedValue(
      new ApiError("409: saving", "REQUEST_IN_FLIGHT", 409),
    );
    renderComponent(<RecipeBrowserScreen />);
    const card = await screen.findByText("Test Personal Recipe");
    fireEvent.click(card);
    await waitFor(() => expect(mockMutateAsync).toHaveBeenCalled());
    await waitFor(() => expect(card.getAttribute("data-adding")).toBe("null"));
    expect(mockToastError).not.toHaveBeenCalled();
    expect(mockGoBack).not.toHaveBeenCalled();
  });

  it("shows and says which recipe is being added until it is", async () => {
    const say = vi.spyOn(AccessibilityInfo, "announceForAccessibility");
    mockRouteParams.value = { mealType: "dinner", plannedDate: "2026-09-02" };
    let answer = () => {};
    mockMutateAsync.mockReturnValue(
      new Promise((resolve) => {
        answer = () => resolve({ id: 1 });
      }),
    );
    renderComponent(<RecipeBrowserScreen />);
    const card = await screen.findByText("Test Personal Recipe");
    expect(card.getAttribute("data-adding")).toBe("null");
    fireEvent.click(card);
    await waitFor(() =>
      expect(card.getAttribute("data-adding")).toBe("mealPlan:42"),
    );
    expect(say).toHaveBeenCalledExactlyOnceWith("Adding Test Personal Recipe");
    await act(async () => answer());
    expect(card.getAttribute("data-adding")).toBe("null");
  });

  describe("a community recipe", () => {
    const COMMUNITY = {
      ...TEST_RECIPE,
      id: "community:44",
      source: "community" as const,
      title: "Community Stew",
      ingredients: ["peanuts"],
      allergens: [{ id: "peanuts" as const, viaDerived: false }],
    };
    beforeEach(() => {
      mockFeedRecipe.value = COMMUNITY;
      mockRouteParams.value = { mealType: "dinner", plannedDate: "2026-09-02" };
    });

    it("is added to the day too, after its own allergens are checked", async () => {
      renderComponent(<RecipeBrowserScreen />);
      fireEvent.click(await screen.findByText("Community Stew"));
      await waitFor(() => expect(mockGoBack).toHaveBeenCalledOnce());
      // Never by id: the same number is another recipe among the user's own.
      expect(mockConfirmPick).toHaveBeenCalledWith({
        slot: { plannedDate: "2026-09-02", mealType: "dinner" },
        meal: { allergens: COMMUNITY.allergens },
      });
      expect(mockMutateAsync).toHaveBeenCalledExactlyOnceWith({
        communityRecipeId: 44,
        plannedDate: "2026-09-02",
        mealType: "dinner",
      });
      expect(mockNavigate).not.toHaveBeenCalled();
    });

    it("with no ingredients counts as not checked, never as safe", async () => {
      mockFeedRecipe.value = {
        ...COMMUNITY,
        ingredients: [],
        allergens: [],
      } as typeof COMMUNITY;
      renderComponent(<RecipeBrowserScreen />);
      fireEvent.click(await screen.findByText("Community Stew"));
      await waitFor(() =>
        expect(mockConfirmPick).toHaveBeenCalledWith(
          expect.objectContaining({ meal: { allergens: null } }),
        ),
      );
    });

    it("is not added when the user cancels at the allergy warning", async () => {
      mockConfirmPick.mockResolvedValueOnce({ proceed: false, note: null });
      renderComponent(<RecipeBrowserScreen />);
      fireEvent.click(await screen.findByText("Community Stew"));
      await waitFor(() => expect(mockConfirmPick).toHaveBeenCalled());
      expect(mockMutateAsync).not.toHaveBeenCalled();
      expect(mockGoBack).not.toHaveBeenCalled();
    });

    it("still opens when no day is given", async () => {
      mockRouteParams.value = {};
      renderComponent(<RecipeBrowserScreen />);
      fireEvent.click(await screen.findByText("Community Stew"));
      await waitFor(() =>
        expect(mockNavigate).toHaveBeenCalledWith(
          "FeaturedRecipeDetail",
          expect.objectContaining({ recipeId: 44 }),
        ),
      );
      expect(mockMutateAsync).not.toHaveBeenCalled();
    });
  });

  it("adds one recipe however fast two taps come", async () => {
    mockRouteParams.value = { mealType: "dinner", plannedDate: "2026-09-02" };
    let answer = () => {};
    mockMutateAsync.mockReturnValue(
      new Promise((resolve) => {
        answer = () => resolve({ id: 1 });
      }),
    );
    renderComponent(<RecipeBrowserScreen />);
    const card = await screen.findByText("Test Personal Recipe");
    fireEvent.click(card);
    fireEvent.click(card);
    await waitFor(() => expect(mockMutateAsync).toHaveBeenCalled());
    await act(async () => answer());
    expect(mockMutateAsync).toHaveBeenCalledOnce();
    expect(mockGoBack).toHaveBeenCalledOnce();
  });

  it("says what a tap does, only when it adds", async () => {
    mockRouteParams.value = { mealType: "dinner", plannedDate: "2026-09-02" };
    const { unmount } = renderComponent(<RecipeBrowserScreen />);
    expect(
      screen.getByText("Tap a recipe to add it to Wednesday Dinner"),
    ).toBeTruthy();
    expect(
      screen.getByText("Test Personal Recipe").getAttribute("data-adds"),
    ).toBe("true");
    unmount();
    mockRouteParams.value = {};
    renderComponent(<RecipeBrowserScreen />);
    expect(screen.queryByText(/Tap a recipe to add/)).toBeNull();
    expect(
      screen.getByText("Test Personal Recipe").getAttribute("data-adds"),
    ).toBe("false");
  });

  it("falls back to browse-only when no plannedDate is supplied", async () => {
    mockRouteParams.value = {};
    renderComponent(<RecipeBrowserScreen />);

    fireEvent.click(await screen.findByText("Test Personal Recipe"));

    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith("FeaturedRecipeDetail", {
        recipeId: 42,
        recipeType: "mealPlan",
      });
    });
    expect(mockMutateAsync).not.toHaveBeenCalled();
  });
});

describe("RecipeBrowserScreen — filter sheet iOS a11y-leaf fix", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockMutateAsync.mockResolvedValue({ id: 1 });
    mockRouteParams.value = {};
  });

  it("passes accessible={false} to the filter sheet (prevents the iOS a11y-leaf collapse; jsdom cannot verify the native effect)", () => {
    // On new-arch iOS, @gorhom/bottom-sheet's default accessible=true makes the
    // wrapper an accessibility LEAF, hiding the filter sheet's content from
    // VoiceOver AND Maestro (jsdom renders children plainly and cannot see
    // the native leaf-collapse — this only pins that the prop is passed). See
    // docs/solutions/logic-errors/
    // gorhom-bottomsheetmodal-collapses-a11y-subtree-on-ios-2026-09-05.md.
    renderComponent(<RecipeBrowserScreen />);
    expect(
      screen.getByTestId("bottom-sheet-modal").getAttribute("data-accessible"),
    ).toBe("false");
  });
});

describe("RecipeBrowserScreen — filter chips tick once per tap", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRouteParams.value = {};
  });

  it.each([
    "Curated",
    "Safe for me",
    "Italian",
    "Vegan",
    "Easy",
    "From my pantry",
    "Quick meals",
  ])("%s gives one selection tick", (label) => {
    renderComponent(<RecipeBrowserScreen />);
    fireEvent.click(screen.getByText(label));
    expect(Haptics.selectionAsync).toHaveBeenCalledTimes(1);
  });
});

// AC #1 of
// todos/P3-2026-09-23-perf-minor-recipe-browser-windowing-and-stream-rescan.md
// (2026-09-23 front-end audit finding L9): the search-results
// `AnimatedSectionList` (RecipeBrowserScreen.tsx, rendered when a query or
// filter is active) must spread `FLATLIST_DEFAULTS` for scroll-perf
// virtualization on long result lists.
describe("RecipeBrowserScreen — FlatList windowing defaults (L9)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    capturedSectionListProps.value = undefined;
    // A non-empty searchQuery seeds `debouncedQuery`, which makes
    // `isBlankBrowseState` false — that renders the search-results
    // AnimatedSectionList branch instead of RecipeDiscoveryFeed.
    mockRouteParams.value = { searchQuery: "chicken" };
    mockSearchState.value = {
      ...DEFAULT_SEARCH_STATE,
      data: { results: [TEST_RECIPE], total: 1 },
    };
  });

  afterEach(() => {
    mockSearchState.value = { ...DEFAULT_SEARCH_STATE };
  });

  it("spreads FLATLIST_DEFAULTS onto the results AnimatedSectionList", () => {
    renderComponent(<RecipeBrowserScreen />);

    expect(capturedSectionListProps.value).toBeDefined();
    expect(capturedSectionListProps.value).toMatchObject(FLATLIST_DEFAULTS);
  });
});

// Android TalkBack background focus trap: iOS already has a working trap via
// accessibilityViewIsModal on the sheet's own content root (PR #1000); the
// Android lever is importantForAccessibility="no-hide-descendants" on the
// screen's OWN background content, applied only while the sheet is open. The
// root View here already carries accessibilityViewIsModal (pre-existing,
// unrelated to the filter sheet — see docs/solutions/conventions/
// a11y-viewismodal-on-sheet-content-not-bottomsheetmodal-2026-07-02.md), so
// it's the same per-element target for the new Android prop. jsdom can't
// assert real a11y-tree exclusion — it maps the hiding-prop pair to
// aria-hidden (test/mocks/react-native.ts's ariaHiddenProps), so these tests
// pin THAT, per docs/solutions/conventions/
// jsdom-rn-render-tests-cannot-assert-a11y-tree-hiding-2026-07-03.md.
describe("RecipeBrowserScreen — Android TalkBack background trap", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockMutateAsync.mockResolvedValue({ id: 1 });
    mockRouteParams.value = {};
    capturedFilterSheetRef.current = null;
  });

  it("does not hide the background content before the filter sheet opens", () => {
    renderComponent(<RecipeBrowserScreen />);
    expect(
      screen.getByTestId("recipe-browser-root").getAttribute("aria-hidden"),
    ).toBeNull();
  });

  it("hides the background content from the Android accessibility tree while the filter sheet is open", () => {
    renderComponent(<RecipeBrowserScreen />);
    fireEvent.click(screen.getByRole("button", { name: "Advanced filters" }));
    expect(
      screen.getByTestId("recipe-browser-root").getAttribute("aria-hidden"),
    ).toBe("true");
  });

  it("releases the background trap once the filter sheet is dismissed — a trap that never releases makes the screen unusable to TalkBack", () => {
    renderComponent(<RecipeBrowserScreen />);
    fireEvent.click(screen.getByRole("button", { name: "Advanced filters" }));
    expect(
      screen.getByTestId("recipe-browser-root").getAttribute("aria-hidden"),
    ).toBe("true");
    act(() => {
      capturedFilterSheetRef.current?.dismiss();
    });
    expect(
      screen.getByTestId("recipe-browser-root").getAttribute("aria-hidden"),
    ).toBeNull();
  });
});

describe("RecipeBrowserScreen — search field label", () => {
  it('floats "Search recipes" on the search bar and shows an example once focused', () => {
    mockRouteParams.value = {};
    renderComponent(<RecipeBrowserScreen />);
    expect(
      screen.getAllByTestId("focus-field-label").map((l) => l.textContent),
    ).toContain("Search recipes");
    const input = screen.getByLabelText("Search recipes");
    expect(input.getAttribute("placeholder")).toBeNull();
    fireEvent.focus(input);
    expect(input.getAttribute("placeholder")).toBe(
      "e.g. pasta or high protein",
    );
  });
});

describe("RecipeBrowserScreen — search field at the largest text size", () => {
  beforeEach(() => {
    mockRouteParams.value = {};
    systemText.fontScale = 3.1;
  });
  afterEach(() => {
    systemText.fontScale = 1;
  });

  it("puts a short hint inside the input instead of the floating label, which runs under the microphone", () => {
    renderComponent(<RecipeBrowserScreen />);

    expect(screen.queryByTestId("focus-field-label")).toBeNull();
    const input = screen.getByLabelText("Search recipes");
    expect(input.getAttribute("placeholder")).toBe("Search");
    fireEvent.focus(input);
    expect(input.getAttribute("placeholder")).toBe("Search");
  });
});
