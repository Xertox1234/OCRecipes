// @vitest-environment jsdom
//
// Today's Nutrition had no way forward except the back arrow; after checking
// the day's totals the next move is usually to log something else.
import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
import { renderComponent } from "../../../test/utils/render-component";
import DailyNutritionDetailScreen from "../DailyNutritionDetailScreen";

const h = vi.hoisted(() => ({
  navigate: vi.fn(),
  isError: false,
  isPremiumResolved: true,
  canQuickLog: true,
}));

vi.mock("@/context/PremiumContext", () => ({
  usePremiumContext: () => ({ isPremiumResolved: h.isPremiumResolved }),
}));
vi.mock("@/hooks/usePremiumFeatures", () => ({
  usePremiumFeature: () => h.canQuickLog,
}));

vi.mock("@react-navigation/native", () => ({
  useNavigation: () => ({ navigate: h.navigate }),
}));
vi.mock("@/hooks/useDailyBudget", () => ({
  useDailyBudget: () => ({
    data: { calorieGoal: 2000, remaining: 800 },
    isLoading: false,
    isError: h.isError,
    refetch: vi.fn(),
  }),
}));
vi.mock("@/hooks/useDailySummary", () => ({
  useDailySummary: () => ({
    data: {
      totalCalories: 1200,
      totalProtein: 60,
      totalCarbs: 150,
      totalFat: 40,
      itemCount: 3,
    },
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  }),
}));
vi.mock("@tanstack/react-query", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-query")>()),
  useQuery: () => ({
    data: {
      dailyCalorieGoal: 2000,
      dailyProteinGoal: 120,
      dailyCarbsGoal: 250,
      dailyFatGoal: 70,
    },
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  }),
}));
vi.mock("@/components/CalorieRing", () => ({ CalorieRing: () => null }));

beforeEach(() => {
  h.navigate.mockReset();
  h.isError = false;
  h.isPremiumResolved = true;
  h.canQuickLog = true;
});

describe("DailyNutritionDetailScreen — Log another", () => {
  it("opens Quick Log", () => {
    renderComponent(<DailyNutritionDetailScreen />);
    fireEvent.click(screen.getByText("Log another"));
    expect(h.navigate).toHaveBeenCalledWith("QuickLog");
  });

  // Quick Log is Premium: a free user would only meet the upgrade screen
  // (owner, 2026-12-15).
  it("is hidden for a free user", () => {
    h.canQuickLog = false;
    renderComponent(<DailyNutritionDetailScreen />);
    expect(screen.queryByText("Log another")).toBeNull();
  });

  it("stays while the plan is still loading", () => {
    h.canQuickLog = false;
    h.isPremiumResolved = false;
    renderComponent(<DailyNutritionDetailScreen />);
    expect(screen.getByText("Log another")).toBeTruthy();
  });

  it("is not offered on the error screen", () => {
    h.isError = true;
    renderComponent(<DailyNutritionDetailScreen />);
    expect(screen.queryByText("Log another")).toBeNull();
  });
});
