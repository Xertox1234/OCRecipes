// @vitest-environment jsdom
import { renderHook, act } from "@testing-library/react";
import * as Haptics from "expo-haptics";
import { createQueryWrapper } from "../../../test/utils/query-wrapper";
import { QUERY_KEYS } from "@/lib/query-keys";
import { useHistoryData } from "../useHistoryData";

const { mockMutate, mockImpact, mockNotification, mockNavigate } = vi.hoisted(
  () => ({
    mockNavigate: vi.fn(),
    mockMutate: vi.fn(),
    mockImpact: vi.fn(),
    mockNotification: vi.fn(),
  }),
);

const premium = vi.hoisted(() => ({
  isPremium: false,
  isPremiumResolved: true,
  features: { textFoodParsing: false } as Record<string, boolean>,
}));

vi.mock("@react-navigation/native", () => ({
  useNavigation: () => ({ navigate: mockNavigate }),
}));
// No user: both queries stay disabled and read the seeded cache only.
vi.mock("@/context/AuthContext", () => ({
  useAuthContext: () => ({ user: null }),
}));
vi.mock("@/context/PremiumContext", () => ({
  usePremiumContext: () => premium,
}));
vi.mock("@/context/ToastContext", () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }),
}));
vi.mock("@/hooks/useAccessibility", () => ({
  useAccessibility: () => ({ reducedMotion: false }),
}));
vi.mock("@/hooks/useHaptics", () => ({
  useHaptics: () => ({
    impact: mockImpact,
    notification: mockNotification,
    selection: vi.fn(),
  }),
}));
vi.mock("@/hooks/useFavourites", () => ({
  useToggleFavourite: () => ({
    mutate: mockMutate,
    isPending: false,
    variables: undefined,
  }),
}));
vi.mock("@/hooks/useDiscardItem", () => ({
  useDiscardItem: () => ({ mutate: vi.fn(), isPending: false }),
}));

function renderWithItems(items: { id: number; isFavourited: boolean }[]) {
  const { queryClient, wrapper } = createQueryWrapper();
  queryClient.setQueryData(QUERY_KEYS.scannedItems, {
    pages: [{ items, total: items.length }],
    pageParams: [0],
  });
  return renderHook(() => useHistoryData(), { wrapper });
}

beforeEach(() => {
  vi.clearAllMocks();
  premium.isPremium = false;
  premium.isPremiumResolved = true;
  premium.features = { textFoodParsing: false };
});

// The toggle is optimistic (useToggleFavourite.onMutate), so the heart flips
// at tap: favouriting is a Success moment, unfavouriting a light tap.
describe("useHistoryData — favourite haptics", () => {
  it("favouriting fires one Success haptic and no tap", () => {
    const { result } = renderWithItems([{ id: 7, isFavourited: false }]);

    act(() => result.current.handleFavourite(7));

    expect(mockMutate).toHaveBeenCalledWith(7);
    expect(mockNotification).toHaveBeenCalledExactlyOnceWith(
      Haptics.NotificationFeedbackType.Success,
    );
    expect(mockImpact).not.toHaveBeenCalled();
  });

  it("unfavouriting fires a light tap and no Success", () => {
    const { result } = renderWithItems([{ id: 7, isFavourited: true }]);

    act(() => result.current.handleFavourite(7));

    expect(mockMutate).toHaveBeenCalledWith(7);
    expect(mockImpact).toHaveBeenCalledExactlyOnceWith(
      Haptics.ImpactFeedbackStyle.Light,
    );
    expect(mockNotification).not.toHaveBeenCalled();
  });
});

describe("useHistoryData — Favourites filter", () => {
  it("shows the Favourites-only list once the filter is on", () => {
    const { queryClient, wrapper } = createQueryWrapper();
    queryClient.setQueryData(QUERY_KEYS.scannedItems, {
      pages: [{ items: [{ id: 1, isFavourited: false }], total: 1 }],
      pageParams: [0],
    });
    queryClient.setQueryData(QUERY_KEYS.scannedItemsFavourites, {
      pages: [{ items: [{ id: 9, isFavourited: true }], total: 1 }],
      pageParams: [0],
    });
    const { result } = renderHook(() => useHistoryData(), { wrapper });

    expect(result.current.favouritesOnly).toBe(false);
    expect(result.current.displayItems.map((i) => i.id)).toEqual([1]);

    act(() => result.current.setFavouritesOnly(true));

    expect(result.current.displayItems.map((i) => i.id)).toEqual([9]);
  });

  it("reads the heart state from the list on screen", () => {
    const { queryClient, wrapper } = createQueryWrapper();
    queryClient.setQueryData(QUERY_KEYS.scannedItemsFavourites, {
      pages: [{ items: [{ id: 9, isFavourited: true }], total: 1 }],
      pageParams: [0],
    });
    const { result } = renderHook(() => useHistoryData(), { wrapper });
    act(() => result.current.setFavouritesOnly(true));

    act(() => result.current.handleFavourite(9));

    // Unfavouriting: a light tap, not the Success buzz.
    expect(mockImpact).toHaveBeenCalledExactlyOnceWith(
      Haptics.ImpactFeedbackStyle.Light,
    );
    expect(mockNotification).not.toHaveBeenCalled();
  });
});

describe("useHistoryData — quick-add", () => {
  it("opens Quick Log with the item's name filled in", () => {
    const { result } = renderWithItems([]);

    act(() =>
      result.current.handleQuickLog({
        id: 3,
        productName: "Greek Yogurt",
      } as Parameters<typeof result.current.handleQuickLog>[0]),
    );

    expect(mockNavigate).toHaveBeenCalledWith("QuickLog", {
      initialText: "Greek Yogurt",
    });
  });
});

// Quick Log is Premium: the + would only open the upgrade screen for a free
// user, so it is hidden for them (owner, 2026-12-15).
describe("useHistoryData — quick-add lock", () => {
  it("locks quick-add for a free user", () => {
    const { result } = renderWithItems([]);
    expect(result.current.isQuickLogLocked).toBe(true);
  });

  it("unlocks it for a user with Quick Log", () => {
    premium.isPremium = true;
    premium.features = { textFoodParsing: true };
    const { result } = renderWithItems([]);
    expect(result.current.isQuickLogLocked).toBe(false);
  });

  it("does not lock while the plan is still loading", () => {
    premium.isPremiumResolved = false;
    const { result } = renderWithItems([]);
    expect(result.current.isQuickLogLocked).toBe(false);
  });
});
