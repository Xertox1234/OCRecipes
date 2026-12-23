import { describe, it, expect, vi, beforeEach } from "vitest";
import { coachBlockSchema } from "@shared/schemas/coach-blocks";
import { createMockMealPlanRecipe } from "../../__tests__/factories";
import { storage } from "../../storage";
import {
  getBlocksSystemPrompt,
  parseBlocksFromContent,
  validateBlocks,
  withOfferRecipeRule,
} from "../coach-blocks";
import { deriveCardCapability } from "../coach-pro-chat/card-capability";
import { describeShownBlock } from "../coach-pro-chat/card-lines";
import { cardTurnFlags } from "../coach-pro-chat/card-request";
import type { CoachChatParams } from "../coach-pro-chat/types";
import { buildMyRecipeBlock } from "../my-recipe-card";

vi.mock("../../storage", () => ({
  storage: { getMealPlanRecipe: vi.fn() },
}));

const curry = createMockMealPlanRecipe({
  id: 9,
  userId: "1",
  title: "Red curry tofu",
  caloriesPerServing: "549.60",
  proteinPerServing: "24.40",
  prepTimeMinutes: 10,
  cookTimeMinutes: 25,
  imageUrl: "https://img.test/curry.jpg",
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(storage.getMealPlanRecipe).mockResolvedValue(curry);
});

describe("buildMyRecipeBlock", () => {
  it("is the user's own recipe, with the figures it was saved with", async () => {
    const block = await buildMyRecipeBlock(9, "1");
    expect(block).toEqual({
      type: "my_recipe",
      recipe: {
        recipeId: 9,
        title: "Red curry tofu",
        calories: 550,
        protein: 24,
        minutes: 35,
        imageUrl: "https://img.test/curry.jpg",
      },
    });
    expect(coachBlockSchema.safeParse(block).success).toBe(true);
    expect(storage.getMealPlanRecipe).toHaveBeenCalledWith(9, "1");
  });

  it("leaves a figure the recipe doesn't state blank, never zero", async () => {
    vi.mocked(storage.getMealPlanRecipe).mockResolvedValue({
      ...curry,
      caloriesPerServing: null,
      proteinPerServing: null,
      prepTimeMinutes: null,
      cookTimeMinutes: null,
      imageUrl: null,
    });
    const block = await buildMyRecipeBlock(9, "1");
    expect(block.recipe).toMatchObject({
      calories: null,
      protein: null,
      minutes: null,
      imageUrl: null,
    });
    expect(coachBlockSchema.safeParse(block).success).toBe(true);
  });

  // One part of the time is not the whole: the app's own rule for total time.
  it.each([
    [10, null],
    [null, 25],
    [0, 0],
  ])("states no time for prep %s and cook %s", async (prep, cook) => {
    vi.mocked(storage.getMealPlanRecipe).mockResolvedValue({
      ...curry,
      prepTimeMinutes: prep,
      cookTimeMinutes: cook,
    });
    expect((await buildMyRecipeBlock(9, "1")).recipe.minutes).toBeNull();
  });

  it("makes no card for a recipe that isn't this user's", async () => {
    vi.mocked(storage.getMealPlanRecipe).mockResolvedValue(undefined);
    await expect(buildMyRecipeBlock(9, "1")).rejects.toThrow(
      "recipe 9 is not one of this user's recipes",
    );
  });

  // A stored card that doesn't parse is lost whole, so the build cuts to fit.
  it("cuts a long title and drops an oversized picture", async () => {
    vi.mocked(storage.getMealPlanRecipe).mockResolvedValue({
      ...curry,
      title: "x".repeat(500),
      imageUrl: `data:image/png;base64,${"A".repeat(5000)}`,
    });
    const block = await buildMyRecipeBlock(9, "1");
    expect(block.recipe.title).toHaveLength(200);
    expect(block.recipe.imageUrl).toBeNull();
    expect(coachBlockSchema.safeParse(block).success).toBe(true);
  });
});

describe("the my_recipe request", () => {
  const reply = (block: object) =>
    `Here it is.\n\`\`\`coach_blocks\n${JSON.stringify([block])}\n\`\`\``;

  it("keeps the id, and nothing else the model wrote", () => {
    const parsed = parseBlocksFromContent(
      reply({ type: "my_recipe", recipeId: 9, title: "Pie", calories: 1 }),
    );
    expect(parsed.myRecipe).toBe(9);
    expect(parsed.blocks).toEqual([]);
  });

  it.each([undefined, "9", 0, 1.5, 3000000000])(
    "is no request with the id %s",
    (recipeId) => {
      expect(
        parseBlocksFromContent(reply({ type: "my_recipe", recipeId })),
      ).not.toHaveProperty("myRecipe");
    },
  );

  it("drops a whole card the model wrote itself", async () => {
    expect(validateBlocks([await buildMyRecipeBlock(9, "1")])).toEqual([]);
  });
});

describe("what the Coach is told of a card it showed", () => {
  it("names the recipe as the user's own, for the plan", async () => {
    expect(describeShownBlock(await buildMyRecipeBlock(9, "1"))).toBe(
      "The user's own recipe: Red curry tofu, 550 cal, 24g protein, 35 min (recipe id 9, source 'mine')",
    );
  });

  it("leaves out what the recipe doesn't state", async () => {
    vi.mocked(storage.getMealPlanRecipe).mockResolvedValue({
      ...curry,
      caloriesPerServing: null,
      proteinPerServing: null,
      prepTimeMinutes: null,
      cookTimeMinutes: null,
    });
    expect(describeShownBlock(await buildMyRecipeBlock(9, "1"))).toBe(
      "The user's own recipe: Red curry tofu (recipe id 9, source 'mine')",
    );
  });
});

describe("offering the card", () => {
  const LINE = '- my_recipe: { type: "my_recipe", recipeId: id }';
  const RULE = "use one my_recipe block";

  it.each([
    ["finder off", getBlocksSystemPrompt(false, { myRecipe: true })],
    [
      "finder on",
      getBlocksSystemPrompt(true, { myRecipe: true, writeCards: true }),
    ],
    [
      "offer on",
      getBlocksSystemPrompt(true, {
        myRecipe: true,
        writeCards: true,
        offer: true,
      }),
    ],
    [
      "offer added later",
      withOfferRecipeRule(getBlocksSystemPrompt(true, { myRecipe: true })),
    ],
    [
      "beside every other card",
      getBlocksSystemPrompt(false, {
        myRecipe: true,
        writeCards: true,
        quickLog: true,
        dayProgress: true,
        weekProgress: true,
        weekPlan: true,
        groceryList: true,
        moreCharts: true,
        labelCompare: true,
        weeklyReport: true,
        layoutPanel: true,
        scanButton: true,
      }),
    ],
  ])("puts its line and its rule in the prompt once: %s", (_name, prompt) => {
    expect(prompt.split(LINE)).toHaveLength(2);
    expect(prompt.split(RULE)).toHaveLength(2);
    // The line belongs to the block list, the rule to the rules.
    expect(prompt.indexOf(LINE)).toBeLessThan(prompt.indexOf("\nRules:\n"));
    expect(prompt.indexOf(RULE)).toBeGreaterThan(prompt.indexOf("\nRules:\n"));
    expect(prompt.indexOf(RULE)).toBeLessThan(
      prompt.indexOf("Example response"),
    );
  });

  it("says nothing of it to an app that can't draw it", () => {
    const prompt = getBlocksSystemPrompt(false, { writeCards: true });
    expect(prompt).not.toContain(LINE);
    expect(prompt).not.toContain(RULE);
  });

  it("is on only for a Coach Pro turn from an app that names it", () => {
    const features = { pantryTracking: true, familyProfiles: true };
    const on = (cardKinds: "my_recipe"[] | undefined, isCoachPro = true) =>
      deriveCardCapability({
        ...cardTurnFlags({ writeCards: true, cardKinds }, features, false),
        isCoachPro,
      } as CoachChatParams).myRecipe;
    expect(on(["my_recipe"])).toBe(true);
    expect(on(undefined)).toBe(false);
    expect(on(["my_recipe"], false)).toBe(false);
  });
});
