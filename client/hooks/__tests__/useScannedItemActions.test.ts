// @vitest-environment jsdom
import { renderHook, act } from "@testing-library/react";
import { Alert, Share } from "react-native";
import { useScannedItemActions } from "../useScannedItemActions";
import type { ScannedItemResponse } from "@/types/api";

const { mockNavigate, mockDiscard, mockImpact, mockToast } = vi.hoisted(() => ({
  mockNavigate: vi.fn(),
  mockDiscard: vi.fn(),
  mockImpact: vi.fn(),
  mockToast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

const premium = vi.hoisted(() => ({
  isPremium: false,
  isPremiumResolved: true,
  refreshSubscription: vi.fn(),
  features: { textFoodParsing: false } as Record<string, boolean>,
}));

vi.mock("@react-navigation/native", () => ({
  useNavigation: () => ({ navigate: mockNavigate }),
}));
vi.mock("@/context/PremiumContext", () => ({
  usePremiumContext: () => premium,
}));
vi.mock("@/hooks/usePremiumFeatures", () => ({
  usePremiumFeature: (key: string) => premium.features[key] ?? false,
}));
vi.mock("@/context/ToastContext", () => ({
  useToast: () => mockToast,
}));
vi.mock("@/hooks/useHaptics", () => ({
  useHaptics: () => ({
    impact: mockImpact,
    notification: vi.fn(),
    selection: vi.fn(),
  }),
}));
vi.mock("@/hooks/useDiscardItem", () => ({
  useDiscardItem: () => ({ mutate: mockDiscard, isPending: false }),
}));

const item = {
  id: 4,
  productName: "Greek Yogurt",
  brandName: "Fage",
  calories: "149.6",
  scannedAt: "2026-12-15T08:00:00Z",
  isFavourited: false,
} as ScannedItemResponse;

beforeEach(() => {
  vi.clearAllMocks();
  premium.isPremium = false;
  premium.isPremiumResolved = true;
  premium.features = { textFoodParsing: false };
});

describe("useScannedItemActions", () => {
  it("Log again opens Quick Log with the name filled in", () => {
    const { result } = renderHook(() => useScannedItemActions());
    act(() => result.current.handleQuickLog(item));
    expect(mockNavigate).toHaveBeenCalledWith("QuickLog", {
      initialText: "Greek Yogurt",
    });
  });

  it("locks Quick Log and Recipe for a known-free user only", () => {
    const free = renderHook(() => useScannedItemActions());
    expect(free.result.current.isQuickLogLocked).toBe(true);
    expect(free.result.current.isRecipeLocked).toBe(true);

    premium.isPremiumResolved = false;
    const loading = renderHook(() => useScannedItemActions());
    expect(loading.result.current.isQuickLogLocked).toBe(false);
    expect(loading.result.current.isRecipeLocked).toBe(false);
  });

  it("Grocery opens the list picker for the item", () => {
    const { result } = renderHook(() => useScannedItemActions());
    act(() => result.current.handleGroceryList(item));
    expect(result.current.groceryPickerVisible).toBe(true);
    expect(result.current.groceryItemName).toBe("Greek Yogurt");
  });

  it("Recipe opens the upgrade screen for a free user", () => {
    const { result } = renderHook(() => useScannedItemActions());
    act(() => result.current.handleGenerateRecipe(item));
    expect(result.current.upgradeModalVisible).toBe(true);
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it("Share sends name, brand and rounded calories", async () => {
    const share = vi.spyOn(Share, "share").mockResolvedValue({
      action: "sharedAction",
      activityType: undefined,
    });
    const { result } = renderHook(() => useScannedItemActions());
    await act(() => result.current.handleShare(item));
    expect(share).toHaveBeenCalledWith({
      message: "Greek Yogurt - Fage - 150 kcal",
      title: "Greek Yogurt",
    });
  });

  it("Discard asks first, then removes the item and calls back", () => {
    const alert = vi.spyOn(Alert, "alert").mockImplementation(() => {});
    const onDiscardConfirmed = vi.fn();
    const { result } = renderHook(() =>
      useScannedItemActions({ onDiscardConfirmed }),
    );

    act(() => result.current.handleDiscard(item));
    expect(mockDiscard).not.toHaveBeenCalled();

    const buttons = alert.mock.calls[0][2] as {
      text: string;
      onPress?: () => void;
    }[];
    act(() => buttons.find((b) => b.text === "Discard")?.onPress?.());

    expect(onDiscardConfirmed).toHaveBeenCalledWith(item);
    expect(mockDiscard).toHaveBeenCalledWith(4, expect.any(Object));
  });
});
