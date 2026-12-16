import { describe, expect, it, vi } from "vitest";

import { runCoachBlockAction } from "../coach-block-actions";

function nav() {
  return { navigate: vi.fn() };
}

describe("runCoachBlockAction", () => {
  it("opens Quick Log with the food filled in", () => {
    const n = nav();
    runCoachBlockAction({ type: "log_food", description: "2 eggs" }, n, {});
    expect(n.navigate).toHaveBeenCalledWith("QuickLog", {
      initialText: "2 eggs",
    });
  });

  it("maps the Coach's screen names to routes", () => {
    const n = nav();
    runCoachBlockAction(
      { type: "navigate", screen: "GroceryListsModal" },
      n,
      {},
    );
    expect(n.navigate).toHaveBeenCalledWith("GroceryLists");
  });

  it("stops the voice before cook mode", () => {
    const n = nav();
    const beforeCookMode = vi.fn();
    runCoachBlockAction(
      { type: "navigate", screen: "CookMode", params: { recipeId: 1 } },
      n,
      { beforeCookMode },
    );
    expect(beforeCookMode).toHaveBeenCalled();
    expect(n.navigate).toHaveBeenCalledWith("CookMode", { recipeId: 1 });
  });

  it("ignores an unknown screen or action", () => {
    const n = nav();
    runCoachBlockAction({ type: "navigate", screen: "Nowhere" }, n, {});
    runCoachBlockAction({ type: "mystery" }, n, {});
    expect(n.navigate).not.toHaveBeenCalled();
  });

  it("opens the allergy editor with the allergen", () => {
    const n = nav();
    runCoachBlockAction({ type: "add_allergy", allergen: "peanut" }, n, {});
    expect(n.navigate).toHaveBeenCalledWith("EditDietaryProfile", {
      addAllergen: "peanut",
    });
  });
});
