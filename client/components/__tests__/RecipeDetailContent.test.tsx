// @vitest-environment jsdom
import React from "react";
import { act, fireEvent, screen } from "@testing-library/react";
import { renderComponent } from "../../../test/utils/render-component";
import { RecipeDetailContent } from "../RecipeDetailContent";

// The instructions section records what it was handed; every other heavy
// child is a thin double so only RecipeDetailContent's own state is tested.
const { instructionsProps, mockNavigate, coach, cookInChat } = vi.hoisted(
  () => ({
    coach: { v2: false },
    cookInChat: vi.fn(),
    mockNavigate: vi.fn(),
    instructionsProps: {
      current: null as {
        expandable?: {
          expandedStep: number | null;
          onToggleStep: (index: number) => void;
        };
      } | null,
    },
  }),
);

vi.mock("@/components/recipe-detail", () => ({
  NutritionCard: () => null,
  RecipeMetaChips: () => null,
  RecipeIngredientsList: (props: { headerAccessory?: React.ReactNode }) => (
    <>{props.headerAccessory}</>
  ),
  RecipeDietTags: () => null,
  FoodFacts: () => null,
  RecipeInstructions: (props: typeof instructionsProps.current) => {
    instructionsProps.current = props;
    return (
      <span data-testid="expanded-step">
        {String(props?.expandable?.expandedStep ?? "none")}
      </span>
    );
  },
}));

vi.mock("expo-web-browser", () => ({ openBrowserAsync: vi.fn() }));
vi.mock("@react-navigation/native", () => ({
  useNavigation: () => ({ navigate: mockNavigate }),
}));
vi.mock("@/hooks/useCoachV2", () => ({
  useCoachV2: () => ({ enabled: coach.v2 }),
}));
vi.mock("@/context/AuthContext", () => ({
  useAuthContext: () => ({ user: { id: "41" } }),
}));
vi.mock("@/navigation/openCooking", () => ({ openCookingInChat: cookInChat }));
vi.mock("@/context/PremiumContext", () => ({
  usePremiumContext: () => ({
    isPremium: false,
    isPremiumResolved: true,
    refreshSubscription: vi.fn(),
  }),
}));
vi.mock("@/context/ToastContext", () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }),
}));
vi.mock("@/hooks/useAllergenCheck", () => ({
  useAllergenCheck: () => ({ data: undefined }),
}));
vi.mock("@/hooks/useFavouriteRecipes", () => ({
  useIsRecipeFavourited: () => false,
}));
vi.mock("@/components/CookbookPickerModal", () => ({
  CookbookPickerModal: () => null,
}));
vi.mock("@/components/UpgradeModal", () => ({ UpgradeModal: () => null }));
vi.mock("@/components/AskCoachSection", () => ({
  AskCoachSection: () => null,
}));
vi.mock("@/components/RecipeCommunityStats", () => ({
  RecipeCommunityStats: () => null,
}));
vi.mock("@/components/RecipeActionBar", () => ({
  RecipeActionBar: () => null,
}));

describe("RecipeDetailContent — expanded step", () => {
  const ui = (recipeId: number) => (
    <RecipeDetailContent
      recipeId={recipeId}
      recipeType="community"
      title="Soup"
      instructions={["Chop", "Simmer"]}
      instructionDetails={["Small dice", "Low heat"]}
      isCanonical
    />
  );

  it("collapses the expanded step when another recipe is shown", () => {
    const { rerender } = renderComponent(ui(1));
    act(() => instructionsProps.current!.expandable!.onToggleStep(1));
    expect(screen.getByTestId("expanded-step").textContent).toBe("1");

    // Same recipe re-rendered: the step stays open.
    rerender(ui(1));
    expect(screen.getByTestId("expanded-step").textContent).toBe("1");

    rerender(ui(2));
    expect(screen.getByTestId("expanded-step").textContent).toBe("none");
  });
});

describe("RecipeDetailContent — start cooking", () => {
  const ui = (
    recipeType: "community" | "mealPlan",
    instructions: string[] | null,
    recipeId = 5,
  ) => (
    <RecipeDetailContent
      recipeId={recipeId}
      recipeType={recipeType}
      title="Soup"
      instructions={instructions}
    />
  );

  beforeEach(() => mockNavigate.mockClear());

  it.each(["community", "mealPlan"] as const)(
    "opens cook mode for a %s recipe",
    (recipeType) => {
      renderComponent(ui(recipeType, ["Chop", "Simmer"]));
      fireEvent.click(screen.getByLabelText("Start cooking"));
      expect(mockNavigate).toHaveBeenCalledExactlyOnceWith("CookMode", {
        recipeId: 5,
        recipeType,
      });
    },
  );

  it("cooks in the chat with the new Coach", () => {
    coach.v2 = true;
    try {
      renderComponent(ui("mealPlan", ["Chop", "Simmer"]));
      fireEvent.click(screen.getByLabelText("Start cooking"));
    } finally {
      coach.v2 = false;
    }
    expect(cookInChat).toHaveBeenCalledExactlyOnceWith("41", {
      recipeId: 5,
      recipeType: "mealPlan",
      title: "Soup",
      servings: 1,
    });
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it("cooks for the servings the page shows, also back at the recipe's own", () => {
    coach.v2 = true;
    try {
      renderComponent(
        <RecipeDetailContent
          recipeId={5}
          recipeType="community"
          title="Soup"
          servings={4}
          ingredients={[{ name: "beans", quantity: "2", unit: "cups" }]}
          instructions={["Chop"]}
        />,
      );
      const start = () =>
        fireEvent.click(screen.getByLabelText("Start cooking"));
      const sent = () => cookInChat.mock.lastCall?.[1].servings;
      fireEvent.click(screen.getByLabelText("4 servings"));
      fireEvent.click(screen.getByLabelText("Increase servings"));
      start();
      expect(sent()).toBe(5);
      fireEvent.click(screen.getByLabelText("Decrease servings"));
      start();
      // Said, not left out: 5 would stand.
      expect(sent()).toBe(4);
    } finally {
      coach.v2 = false;
    }
  });

  it("offers no cook mode for a recipe with no steps", () => {
    renderComponent(ui("community", []));
    expect(screen.queryByLabelText("Start cooking")).toBeNull();
    renderComponent(ui("community", null));
    expect(screen.queryByLabelText("Start cooking")).toBeNull();
    renderComponent(ui("community", ["  "]));
    expect(screen.queryByLabelText("Start cooking")).toBeNull();
  });

  it("offers no cook mode for a recipe that is not saved yet", () => {
    renderComponent(ui("community", ["Chop"], 0));
    expect(screen.queryByLabelText("Start cooking")).toBeNull();
  });
});

describe("RecipeDetailContent — canonical gallery", () => {
  it("renders gallery photos through expo-image with their labels", () => {
    renderComponent(
      <RecipeDetailContent
        recipeId={1}
        recipeType="community"
        title="Soup"
        instructions={["Chop"]}
        isCanonical
        canonicalImages={[
          "https://cdn.example.com/a.jpg",
          "https://cdn.example.com/b.jpg",
        ]}
      />,
    );
    const photo = screen.getByLabelText("Photo 2 of 2 of Soup");
    expect(photo.getAttribute("src")).toBe("https://cdn.example.com/b.jpg");
    // data-content-fit is only emitted by the expo-image mock.
    expect(photo.getAttribute("data-content-fit")).toBe("cover");
  });

  it("shows a placeholder in place of a gallery photo that fails to load", () => {
    renderComponent(
      <RecipeDetailContent
        recipeId={1}
        recipeType="community"
        title="Soup"
        instructions={["Chop"]}
        isCanonical
        canonicalImages={[
          "https://cdn.example.com/a.jpg",
          "https://cdn.example.com/b.jpg",
        ]}
      />,
    );
    expect(screen.queryByTestId("gallery-photo-fallback-0")).toBeNull();

    fireEvent.error(screen.getByLabelText("Photo 1 of 2 of Soup"));

    expect(screen.getByTestId("gallery-photo-fallback-0")).toBeTruthy();
    expect(screen.queryByLabelText("Photo 1 of 2 of Soup")).toBeNull();
    // The photo that loaded is left alone.
    expect(screen.getByLabelText("Photo 2 of 2 of Soup")).toBeTruthy();
  });

  it("drops the dark photo scrim once every gallery photo has failed", () => {
    // The expo-linear-gradient mock passes testID through as a plain attribute.
    const scrim = () => document.querySelector('[testid="hero-scrim"]');
    renderComponent(
      <RecipeDetailContent
        recipeId={1}
        recipeType="community"
        title="Soup"
        instructions={["Chop"]}
        isCanonical
        canonicalImages={[
          "https://cdn.example.com/a.jpg",
          "https://cdn.example.com/b.jpg",
        ]}
      />,
    );
    expect(scrim()).not.toBeNull();

    fireEvent.error(screen.getByLabelText("Photo 1 of 2 of Soup"));
    // One photo still shows: the scrim stays.
    expect(scrim()).not.toBeNull();

    fireEvent.error(screen.getByLabelText("Photo 2 of 2 of Soup"));
    expect(scrim()).toBeNull();
  });
});

describe("RecipeDetailContent — description", () => {
  const long =
    "A refreshing Italian vegetarian pasta dish featuring creamy ricotta, fresh spinach, and toasted pine nuts. Perfect for a light yet satisfying meal.";
  const ui = (description: string) => (
    <RecipeDetailContent
      recipeId={1}
      recipeType="community"
      title="Soup"
      description={description}
      instructions={["Chop"]}
    />
  );

  it("opens and closes a long description", () => {
    renderComponent(ui(long));
    const more = screen.getByRole("button", {
      name: "More, show full description",
    });
    expect(more.getAttribute("aria-expanded")).toBe("false");

    fireEvent.click(more);

    const less = screen.getByRole("button", {
      name: "Less, show less description",
    });
    expect(less.getAttribute("aria-expanded")).toBe("true");
  });

  it("offers no toggle for a short description", () => {
    renderComponent(ui("A quick soup."));
    expect(
      screen.queryByRole("button", { name: "More, show full description" }),
    ).toBeNull();
  });
});

describe("RecipeDetailContent — after the steps", () => {
  it("renders the screen's slot after the instructions", () => {
    renderComponent(
      <RecipeDetailContent
        recipeId={1}
        recipeType="community"
        title="Soup"
        instructions={["Chop"]}
        afterInstructions={<button>I tried it</button>}
      />,
    );
    expect(screen.getByRole("button", { name: "I tried it" })).toBeTruthy();
  });
});
