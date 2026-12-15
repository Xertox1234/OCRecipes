// @vitest-environment jsdom
//
// The item page ended after its nutrition card. Below it now: Log again, a
// neutral line on how the item fits the day's calorie goal, and the same
// actions as the History row (owner request 2026-12-15).
import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
import { renderComponent } from "../../../test/utils/render-component";
import ItemDetailScreen from "../ItemDetailScreen";

const item = {
  id: 12,
  productName: "Greek Yogurt",
  brandName: "Fage",
  calories: "320",
  protein: "20",
  carbs: "9",
  fat: "10",
  scannedAt: "2026-12-15T08:00:00Z",
  isFavourited: false,
};

const h = vi.hoisted(() => ({
  goBack: vi.fn(),
  toggle: vi.fn(),
  calorieGoal: 2000 as number | undefined,
  actionOptions: undefined as
    | { onDiscardConfirmed?: (i: unknown) => void }
    | undefined,
  actions: {
    isRecipeLocked: false,
    isQuickLogLocked: false,
    discardPendingItemId: undefined,
    upgradeModalVisible: false,
    setUpgradeModalVisible: vi.fn(),
    groceryPickerVisible: false,
    setGroceryPickerVisible: vi.fn(),
    groceryItemName: "",
    handleQuickLog: vi.fn(),
    handleGroceryList: vi.fn(),
    handleGenerateRecipe: vi.fn(),
    handleShare: vi.fn(),
    handleDiscard: vi.fn(),
  },
}));

vi.mock("@react-navigation/native", () => ({
  useRoute: () => ({ params: { itemId: 12 } }),
  useNavigation: () => ({ goBack: h.goBack }),
}));
vi.mock("@tanstack/react-query", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-query")>()),
  useQuery: () => ({ data: item, isLoading: false, error: null }),
}));
vi.mock("@/hooks/useDailyBudget", () => ({
  useDailyBudget: () => ({
    data: h.calorieGoal ? { calorieGoal: h.calorieGoal } : undefined,
  }),
}));
vi.mock("@/hooks/useScannedItemActions", () => ({
  useScannedItemActions: (options: typeof h.actionOptions) => {
    h.actionOptions = options;
    return h.actions;
  },
}));
vi.mock("@/hooks/useFavourites", () => ({
  useToggleFavourite: () => ({ mutate: h.toggle, isPending: false }),
}));
vi.mock("@/components/UpgradeModal", () => ({ UpgradeModal: () => null }));
vi.mock("@/components/GroceryListPickerModal", () => ({
  GroceryListPickerModal: () => null,
}));

beforeEach(() => {
  vi.clearAllMocks();
  h.calorieGoal = 2000;
  h.actions.isQuickLogLocked = false;
});

describe("ItemDetailScreen — lower half", () => {
  it("Log again opens Quick Log for this item", () => {
    renderComponent(<ItemDetailScreen />);
    fireEvent.click(screen.getByText("Log again"));
    expect(h.actions.handleQuickLog).toHaveBeenCalledWith(item);
  });

  // Quick Log is Premium: a free user would only meet the upgrade screen.
  it("hides Log again for a free user", () => {
    h.actions.isQuickLogLocked = true;
    renderComponent(<ItemDetailScreen />);
    expect(screen.queryByText("Log again")).toBeNull();
  });

  it("says how the item fits the daily calorie goal", () => {
    renderComponent(<ItemDetailScreen />);
    expect(screen.getByText("16% of your 2,000 kcal daily goal")).toBeTruthy();
  });

  it("leaves the goal line out while there is no goal", () => {
    h.calorieGoal = undefined;
    renderComponent(<ItemDetailScreen />);
    expect(screen.queryByText(/daily goal/)).toBeNull();
  });

  it("offers the History row's actions on this item", () => {
    renderComponent(<ItemDetailScreen />);
    fireEvent.click(screen.getByLabelText("Favourite"));
    expect(h.toggle).toHaveBeenCalledWith(12);
    fireEvent.click(screen.getByLabelText("Share"));
    expect(h.actions.handleShare).toHaveBeenCalledWith(item);
    fireEvent.click(screen.getByLabelText("Discard"));
    expect(h.actions.handleDiscard).toHaveBeenCalledWith(item);
  });

  it("goes back once a discard is confirmed", () => {
    renderComponent(<ItemDetailScreen />);
    h.actionOptions?.onDiscardConfirmed?.(item);
    expect(h.goBack).toHaveBeenCalled();
  });
});
