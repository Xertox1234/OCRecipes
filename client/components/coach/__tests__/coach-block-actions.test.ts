import { describe, expect, it, vi } from "vitest";

import { runCoachBlockAction } from "../coach-block-actions";

function nav() {
  return { navigate: vi.fn() };
}

const openScanner = vi.fn();

describe("runCoachBlockAction", () => {
  // The scanner answers a waiting chat turn, so opening its screen directly
  // would lose the scan: the host starts the turn.
  it("hands the scanner to the chat instead of navigating", () => {
    const n = nav();
    openScanner.mockClear();
    runCoachBlockAction({ type: "open_scanner" }, n, { openScanner });
    expect(openScanner).toHaveBeenCalledOnce();
    expect(n.navigate).not.toHaveBeenCalled();
  });

  it("opens Quick Log with the food filled in", () => {
    const n = nav();
    runCoachBlockAction({ type: "log_food", description: "2 eggs" }, n, {
      openScanner,
    });
    expect(n.navigate).toHaveBeenCalledWith("QuickLog", {
      initialText: "2 eggs",
    });
  });

  it("maps the Coach's screen names to routes", () => {
    const n = nav();
    runCoachBlockAction({ type: "navigate", screen: "GroceryListsModal" }, n, {
      openScanner,
    });
    expect(n.navigate).toHaveBeenCalledWith("GroceryLists");
  });

  it("stops the voice before cook mode", () => {
    const n = nav();
    const beforeCookMode = vi.fn();
    runCoachBlockAction(
      { type: "navigate", screen: "CookMode", params: { recipeId: 1 } },
      n,
      { beforeCookMode, openScanner },
    );
    expect(beforeCookMode).toHaveBeenCalled();
    expect(n.navigate).toHaveBeenCalledWith("CookMode", { recipeId: 1 });
  });

  it("ignores an unknown screen or action", () => {
    const n = nav();
    runCoachBlockAction({ type: "navigate", screen: "Nowhere" }, n, {
      openScanner,
    });
    runCoachBlockAction({ type: "mystery" }, n, { openScanner });
    expect(n.navigate).not.toHaveBeenCalled();
  });

  it("opens the allergy editor with the allergen", () => {
    const n = nav();
    runCoachBlockAction({ type: "add_allergy", allergen: "peanut" }, n, {
      openScanner,
    });
    expect(n.navigate).toHaveBeenCalledWith("EditDietaryProfile", {
      addAllergen: "peanut",
    });
  });
});
