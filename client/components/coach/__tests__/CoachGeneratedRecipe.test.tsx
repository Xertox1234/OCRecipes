// @vitest-environment jsdom
import React from "react";
import { fireEvent, screen } from "@testing-library/react";
import { AccessibilityInfo } from "react-native";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { renderComponent } from "../../../../test/utils/render-component";
import { CoachGeneratedRecipe } from "../CoachGeneratedRecipe";
import { generatedRecipe } from "../generated-recipe-utils";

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
    made: generatedRecipe(metadata)!,
    live: true,
    savedId: null as number | null,
    saving: false,
    favourited: false,
    onSave: vi.fn(),
    onFavourite: vi.fn(),
    onOpen: vi.fn(),
  };
  beforeEach(() => vi.clearAllMocks());

  it("shows the newest recipe open, and saves it from its own chat", () => {
    renderComponent(<CoachGeneratedRecipe {...props} />);
    expect(screen.getByText("Contains celery")).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", { name: "Save Roasted tomato soup recipe" }),
    );
    expect(props.onSave).toHaveBeenCalledWith(5, 33);
    fireEvent.click(
      screen.getByRole("button", {
        name: "Add Roasted tomato soup to favourites",
      }),
    );
    expect(props.onFavourite).toHaveBeenCalledWith(5, 33, null);
    expect(screen.queryByRole("button", { name: /Open recipe/ })).toBeNull();
  });

  it("opens the page once it is saved", () => {
    renderComponent(<CoachGeneratedRecipe {...props} savedId={90} />);
    fireEvent.click(
      screen.getByRole("button", {
        name: "Open recipe: Roasted tomato soup",
      }),
    );
    expect(props.onOpen).toHaveBeenCalledWith(90);
  });

  it("folds on an older reply, and opens with Save still working", () => {
    renderComponent(<CoachGeneratedRecipe {...props} live={false} />);
    expect(screen.queryByText("Contains celery")).toBeNull();
    fireEvent.click(
      screen.getByRole("button", { name: "Recipe, Roasted tomato soup" }),
    );
    expect(screen.getByText("Contains celery")).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", { name: "Save Roasted tomato soup recipe" }),
    );
    expect(props.onSave).toHaveBeenCalledWith(5, 33);
  });

  it("says nothing by itself: the list draws it again on every scroll", () => {
    const say = vi.spyOn(AccessibilityInfo, "announceForAccessibility");
    renderComponent(<CoachGeneratedRecipe {...props} />);
    expect(say).not.toHaveBeenCalled();
    expect(document.querySelector("[aria-live]")).toBeNull();
  });
});
