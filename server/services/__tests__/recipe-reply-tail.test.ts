import { describe, it, expect } from "vitest";
import {
  buildRecipeReply,
  emptyRecipeReply,
  foldRecipeEvent,
} from "../recipe-reply-tail";
import type { RecipeChatRecipe } from "../recipe-chat";

const SOUP: RecipeChatRecipe = {
  title: "Soup",
  description: "Warm soup",
  difficulty: "Easy",
  timeEstimate: "20 min",
  servings: 2,
  ingredients: [{ name: "water", quantity: "1", unit: "l" }],
  instructions: ["Heat."],
  dietTags: [],
  spiceLevel: null,
};

describe("recipe-reply-tail", () => {
  it("folds content, recipe and image events and ignores the rest", () => {
    const state = emptyRecipeReply();
    expect(foldRecipeEvent(state, { content: "Hi " })).toBe(true);
    expect(foldRecipeEvent(state, { content: "there" })).toBe(true);
    expect(
      foldRecipeEvent(state, {
        recipe: SOUP,
        allergenWarning: "x",
      }),
    ).toBe(true);
    expect(foldRecipeEvent(state, { imageUrl: "u" })).toBe(true);
    expect(foldRecipeEvent(state, { done: true })).toBe(false);
    expect(state.text).toBe("Hi there");
    expect(state.allergenWarning).toBe("x");
    expect(state.imageUrl).toBe("u");
  });

  it("strips the fenced json, keeps metadata, and uses the fallback when empty", () => {
    const state = emptyRecipeReply();
    state.text = "Enjoy\n```json\n{}\n```";
    state.recipe = SOUP;
    const out = buildRecipeReply(state, "fallback");
    expect(out.content).toBe("Enjoy");
    expect(out.metadata).toMatchObject({ metadataVersion: 1 });

    const empty = emptyRecipeReply();
    empty.text = "```json\n{}\n```";
    expect(buildRecipeReply(empty, "fallback")).toMatchObject({
      content: "fallback",
      metadata: null,
    });
  });
});
