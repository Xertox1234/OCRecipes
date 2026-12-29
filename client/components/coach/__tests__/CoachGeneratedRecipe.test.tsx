// @vitest-environment jsdom
import React from "react";
import { act, fireEvent, screen } from "@testing-library/react";
import { AccessibilityInfo } from "react-native";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { renderComponent } from "../../../../test/utils/render-component";
import { reactProps } from "../../../../test/utils/react-props";
import { CoachGeneratedRecipe } from "../CoachGeneratedRecipe";
import { generatedRecipe } from "../generated-recipe-utils";
import { CardPressContext } from "../card-press-context";
import { clearCardMemory } from "@/components/kit/card-memory";
import { MORPH_SHOWN_MS } from "@/components/kit/motion";

const { focused } = vi.hoisted(() => ({ focused: [] as (string | null)[] }));
vi.mock("@/lib/a11y-focus", () => ({
  focusForScreenReader: (ref: { current: HTMLElement | null }) =>
    void focused.push(ref.current?.getAttribute("aria-label") ?? null),
}));

const metadata = {
  metadataVersion: 1,
  recipe: {
    title: "Roasted tomato soup",
    description: "Smooth.",
    difficulty: "Easy",
    timeEstimate: "30 minutes",
    servings: 2,
    ingredients: [{ name: "tomatoes", quantity: "6", unit: "" }],
    instructions: ["Roast.", "Blend."],
    dietTags: [],
  },
  allergenWarning: "Contains celery",
  imageUrl: "https://example.com/soup.jpg",
};

describe("generatedRecipe", () => {
  it("reads the recipe, its picture, warning and saved copy", () => {
    expect(generatedRecipe({ ...metadata, savedRecipeId: 90 })).toEqual({
      recipe: { ...metadata.recipe, imageUrl: metadata.imageUrl },
      allergenWarning: "Contains celery",
      savedRecipeId: 90,
    });
    expect(generatedRecipe(metadata)?.savedRecipeId).toBeNull();
  });

  it("is nothing for any other reply", () => {
    expect(generatedRecipe(null)).toBeNull();
    expect(generatedRecipe({ blocks: [] })).toBeNull();
    expect(generatedRecipe({ ...metadata, recipe: {} })).toBeNull();
  });
});

describe("CoachGeneratedRecipe", () => {
  const props = {
    messageId: 5,
    conversationId: 33,
    made: generatedRecipe({
      ...metadata,
      recipe: { ...metadata.recipe, dietTags: ["Vegan"] },
    })!,
    live: true,
    savedId: null as number | null,
    saving: false,
    favourited: false,
    onSave: vi.fn(),
    onFavourite: vi.fn(),
    onOpen: vi.fn(),
  };
  const ROW = "Recipe: Roasted tomato soup. Easy, 30 minutes, 2 servings";
  const button = (name: string | RegExp) =>
    screen.getByRole("button", { name });
  const press = (name: string | RegExp) => fireEvent.click(button(name));
  beforeEach(() => {
    vi.clearAllMocks();
    focused.length = 0;
    clearCardMemory();
  });
  afterEach(() => vi.useRealTimers());

  it("arrives as one row, with its warning in view, and saves", () => {
    renderComponent(<CoachGeneratedRecipe {...props} />);
    expect(button(ROW).getAttribute("aria-expanded")).toBe("false");
    expect(screen.getByText("Easy · 30 minutes · 2 servings")).toBeTruthy();
    expect(screen.getByText("Contains celery")).toBeTruthy();
    expect(screen.queryByText("6 tomatoes")).toBeNull();
    press("Save Roasted tomato soup recipe");
    expect(props.onSave).toHaveBeenCalledWith(5, 33);
    press("Add Roasted tomato soup to favourites");
    expect(props.onFavourite).toHaveBeenCalledWith(5, 33, null);
    expect(screen.queryByRole("button", { name: /Open recipe/ })).toBeNull();
  });

  it("opens to its ingredients, its steps and what it is", () => {
    renderComponent(<CoachGeneratedRecipe {...props} />);
    press(ROW);
    press("Ingredients, 1");
    expect(screen.getByText("6 tomatoes")).toBeTruthy();
    press("Steps, 2");
    expect(screen.getByLabelText("Step 2. Blend.")).toBeTruthy();
    press("About this recipe");
    expect(screen.getByText("Smooth.")).toBeTruthy();
    expect(screen.getByText("Vegan")).toBeTruthy();
    expect(screen.getByText("Contains celery")).toBeTruthy();
  });

  it("never cuts the name of what Save saves", () => {
    renderComponent(<CoachGeneratedRecipe {...props} />);
    expect(
      reactProps(screen.getByText("Roasted tomato soup")).numberOfLines,
    ).toBeUndefined();
  });

  it("says one serving, and has no heading with nothing under it", () => {
    const recipe = {
      ...props.made.recipe,
      servings: 1,
      description: "",
      dietTags: [],
    };
    renderComponent(
      <CoachGeneratedRecipe
        {...props}
        made={{ ...props.made, recipe, allergenWarning: null }}
      />,
    );
    press("Recipe: Roasted tomato soup. Easy, 30 minutes, 1 serving");
    expect(button("Steps, 2")).toBeTruthy();
    expect(screen.queryByText("About this recipe")).toBeNull();
    expect(screen.queryByText("Contains celery")).toBeNull();
  });

  it("opens the page once it is saved", () => {
    renderComponent(<CoachGeneratedRecipe {...props} savedId={90} />);
    expect(
      button("Roasted tomato soup saved").getAttribute("aria-disabled"),
    ).toBe("true");
    press("Open recipe: Roasted tomato soup");
    expect(props.onOpen).toHaveBeenCalledWith(90);
  });

  it("can't be saved or hearted twice while it saves", () => {
    renderComponent(<CoachGeneratedRecipe {...props} saving />);
    press("Save Roasted tomato soup recipe");
    press("Add Roasted tomato soup to favourites");
    expect(props.onSave).not.toHaveBeenCalled();
    expect(props.onFavourite).not.toHaveBeenCalled();
  });

  it("folds on an older reply, and opens with Save still working", async () => {
    vi.useFakeTimers();
    const pressed = vi.fn();
    renderComponent(
      <CardPressContext.Provider value={pressed}>
        <CoachGeneratedRecipe {...props} live={false} />
      </CardPressContext.Provider>,
    );
    expect(screen.queryByText("Contains celery")).toBeNull();
    press("Recipe, Roasted tomato soup");
    // So the chat keeps it in view.
    expect(pressed).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Contains celery")).toBeTruthy();
    expect(button("Ingredients, 1")).toBeTruthy();
    // To its row, once that has faded in: TalkBack can't land on it sooner.
    expect(focused).toEqual([]);
    await act(() => vi.advanceTimersByTimeAsync(MORPH_SHOWN_MS));
    expect(focused).toEqual([ROW]);
    press("Save Roasted tomato soup recipe");
    expect(props.onSave).toHaveBeenCalledWith(5, 33);
    press("Ingredients, 1");
    expect(pressed).toHaveBeenCalledTimes(2);
  });

  it("is as it was left when the list draws it again", () => {
    const { unmount } = renderComponent(<CoachGeneratedRecipe {...props} />);
    press(ROW);
    unmount();
    renderComponent(<CoachGeneratedRecipe {...props} />);
    expect(button(ROW).getAttribute("aria-expanded")).toBe("true");
  });

  it("says nothing by itself: the list draws it again on every scroll", () => {
    const say = vi.spyOn(AccessibilityInfo, "announceForAccessibility");
    renderComponent(<CoachGeneratedRecipe {...props} />);
    expect(say).not.toHaveBeenCalled();
    expect(document.querySelector("[aria-live],[role=alert]")).toBeNull();
  });
});
