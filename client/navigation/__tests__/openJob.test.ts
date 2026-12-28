import { QueryClient } from "@tanstack/react-query";

import {
  getHeldRecipeDraft,
  setHeldRecipeDraft,
  type HeldRecipeDraft,
} from "@/hooks/useGeneratedRecipeNotices";
import { openJob } from "../openJob";

const { nav } = vi.hoisted(() => ({
  nav: { isReady: vi.fn(() => true), navigate: vi.fn() },
}));
vi.mock("@/navigation/navigationRef", () => ({ navigationRef: nav }));

const draft = {
  prefill: { title: "Lemon Soup" },
  returnToMealPlan: { mealType: "dinner", plannedDate: "2026-10-20" },
} as unknown as HeldRecipeDraft;

describe("openJob", () => {
  const client = new QueryClient();
  beforeEach(() => {
    nav.navigate.mockClear();
    nav.isReady.mockReturnValue(true);
  });

  it("opens the chat the answer is in", () => {
    expect(openJob(client, { kind: "reply", conversationId: 5 })).toBe(true);
    expect(nav.navigate).toHaveBeenCalledExactlyOnceWith(
      "Main",
      {
        screen: "CoachTab",
        params: {
          screen: "CoachPro",
          params: { selectedConversationId: 5 },
          pop: true,
        },
      },
      { pop: true },
    );
  });

  // A root page, so the bare form reaches it from anywhere, also from under a
  // page that opens as a card.
  it("opens the recipe", () => {
    openJob(client, { kind: "recipe", recipeId: 42 });
    expect(nav.navigate).toHaveBeenCalledExactlyOnceWith(
      "FeaturedRecipeDetail",
      { recipeId: 42, recipeType: "community" },
    );
  });

  it("opens the draft in the editor, and lets go of it", () => {
    setHeldRecipeDraft(client, draft);
    expect(openJob(client, { kind: "draft" })).toBe(true);
    expect(nav.navigate).toHaveBeenCalledExactlyOnceWith(
      "Main",
      {
        screen: "MealPlanTab",
        params: { screen: "RecipeCreate", params: draft, pop: true },
      },
      { pop: true },
    );
    expect(getHeldRecipeDraft(client)).toBeNull();
  });

  it("opens Saved items with its own page under it", () => {
    openJob(client, { kind: "saved" });
    expect(nav.navigate).toHaveBeenCalledExactlyOnceWith(
      "Main",
      {
        screen: "ProfileTab",
        params: { screen: "SavedItems", initial: false, pop: true },
      },
      { pop: true },
    );
  });

  // `pop`: back to the photo's own page if it is still there, under another.
  it("opens the photo's page", () => {
    const params = { imageUri: "file:///meal.jpg", intent: "log" } as const;
    openJob(client, { kind: "photo", ...params });
    expect(nav.navigate).toHaveBeenCalledExactlyOnceWith(
      "PhotoAnalysis",
      params,
      { pop: true },
    );
  });

  it("opens the receipt's page", () => {
    const photoUris = ["file:///1.jpg", "file:///2.jpg"];
    openJob(client, { kind: "receipt", photoUris });
    expect(nav.navigate).toHaveBeenCalledExactlyOnceWith(
      "ReceiptReview",
      { photoUris },
      { pop: true },
    );
  });

  it("does nothing, and says so, before the pages are there", () => {
    nav.isReady.mockReturnValue(false);
    setHeldRecipeDraft(client, draft);
    for (const target of [
      { kind: "reply", conversationId: 5 },
      { kind: "recipe", recipeId: 42 },
      { kind: "draft" },
      { kind: "saved" },
      { kind: "photo", imageUri: "file:///meal.jpg", intent: "log" },
      { kind: "receipt", photoUris: ["file:///1.jpg"] },
    ] as const)
      expect(openJob(client, target)).toBe(false);
    expect(nav.navigate).not.toHaveBeenCalled();
    expect(getHeldRecipeDraft(client)).toEqual(draft);
  });
});
