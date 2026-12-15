// @vitest-environment jsdom
//
// HistoryScreen had no test at all: importing it threw `SyntaxError: Unexpected
// token 'typeof'` (todo P2-2026-09-26 history-screen-not-importable-in-test-
// harness). This pins the screen's loading-skeleton screen-reader signal (todo
// P2-2026-09-23 skeleton-loaders-screen-reader-busy-state): both skeleton render
// sites are hidden from the accessibility tree, and the delayed "Loading"
// announcement is keyed on `isLoading && !isError`. The announcement's own
// timing is covered by client/hooks/__tests__/useDelayedLoadingAnnouncement.test.ts
// — this file pins only the screen's wiring of it.
//
// `@react-navigation/bottom-tabs`, `@react-navigation/elements`,
// `react-native-safe-area-context` and `react-native-reanimated` are globally
// aliased (vitest.config.mts), so only the screen's data hook and its two modal
// children get a local mock. UpgradeModal has to be stubbed (the way
// ScanScreen.test.tsx does): it pulls in @/lib/iap's runtime
// `require("./mock-iap")`, which Vite's module graph can't resolve, and it has
// its own tests. GroceryListPickerModal imports fine; it is stubbed only to keep
// its own list query out of these tests.
import React from "react";
import { screen, fireEvent } from "@testing-library/react";
import * as RN from "react-native";
import { renderComponent } from "../../../test/utils/render-component";
import { LOADING_ANNOUNCEMENT_DELAY_MS } from "@/hooks/useDelayedLoadingAnnouncement";
import type { useHistoryData } from "@/hooks/useHistoryData";
import HistoryScreen from "../HistoryScreen";

type HistoryData = ReturnType<typeof useHistoryData>;

const { mockUseHistoryData } = vi.hoisted(() => ({
  mockUseHistoryData: vi.fn(),
}));

vi.mock("@/hooks/useHistoryData", () => ({
  useHistoryData: mockUseHistoryData,
}));

vi.mock("@/components/UpgradeModal", () => ({
  UpgradeModal: () => null,
}));

vi.mock("@/components/GroceryListPickerModal", () => ({
  GroceryListPickerModal: () => null,
}));

const ERROR_ANNOUNCEMENT = "Couldn't load your history. Try again.";

/**
 * Hook state for the loading/error branches — every other field the screen
 * destructures is unread there, so it stays undefined. `displayItems` is read
 * unconditionally by the list branch.
 */
function historyState(overrides: Partial<HistoryData> = {}) {
  return {
    isLoading: true,
    isError: false,
    displayItems: [],
    ...overrides,
  };
}

describe("HistoryScreen — loading skeleton screen-reader signal", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.runOnlyPendingTimers();
    vi.useRealTimers();
  });

  it("hides the full-history skeleton from screen readers", () => {
    mockUseHistoryData.mockReturnValue(historyState());
    renderComponent(<HistoryScreen />);

    // Exactly one: the FlatList's ListEmptyComponent skeleton.
    const lists = screen.getAllByTestId("skeleton-list");
    expect(lists).toHaveLength(1);
    expect(lists[0].getAttribute("aria-hidden")).toBe("true");
  });

  it("announces Loading once after the delay on the skeleton, not synchronously", () => {
    const announceSpy = vi.spyOn(
      RN.AccessibilityInfo,
      "announceForAccessibility",
    );
    try {
      mockUseHistoryData.mockReturnValue(historyState());
      renderComponent(<HistoryScreen />);

      expect(announceSpy).not.toHaveBeenCalledWith("Loading");

      vi.advanceTimersByTime(LOADING_ANNOUNCEMENT_DELAY_MS);

      expect(announceSpy).toHaveBeenCalledExactlyOnceWith("Loading");
    } finally {
      announceSpy.mockRestore();
    }
  });

  // isLoading and isError come from two independent queries (useHistoryData),
  // so an error can land while the other query is still loading. Without the
  // `!isError` gate the screen would announce the failure and then, when the
  // timer elapses, a stale "Loading".
  it("does not announce a stale Loading when an error arrives first", () => {
    const announceSpy = vi.spyOn(
      RN.AccessibilityInfo,
      "announceForAccessibility",
    );
    try {
      mockUseHistoryData.mockReturnValue(historyState());
      const { rerender } = renderComponent(<HistoryScreen />);
      vi.advanceTimersByTime(LOADING_ANNOUNCEMENT_DELAY_MS / 2);

      mockUseHistoryData.mockReturnValue(historyState({ isError: true }));
      rerender(<HistoryScreen />);
      vi.advanceTimersByTime(LOADING_ANNOUNCEMENT_DELAY_MS);

      // Presence first: the error IS announced, so the spy is wired to the
      // screen and the isError transition was processed — which is what makes
      // the "Loading" absence below mean something.
      expect(announceSpy).toHaveBeenCalledExactlyOnceWith(ERROR_ANNOUNCEMENT);
      expect(announceSpy).not.toHaveBeenCalledWith("Loading");
    } finally {
      announceSpy.mockRestore();
    }
  });
});

// The screen tests above mock useHistoryData, so they never load its import
// graph. These pin the harness fixes that make that graph importable — each
// import threw before (`Unexpected token 'typeof'` from the REAL react-native
// entry via the externalized @react-navigation packages; `Cannot find module
// './setupFastRefresh'` via expo-notifications).
describe("HistoryScreen harness — the real data-path imports load", () => {
  it("loads @react-navigation/native", async () => {
    const actual = await import("@react-navigation/native");
    expect(actual.useNavigation).toBeDefined();
  });

  it("loads @react-navigation/bottom-tabs", async () => {
    const actual = await import("@react-navigation/bottom-tabs");
    expect(actual.BottomTabBarHeightContext).toBeDefined();
  });

  it("loads @/context/AuthContext and @/context/PremiumContext", async () => {
    const auth = await import("@/context/AuthContext");
    const premium = await import("@/context/PremiumContext");
    expect(auth.useAuthContext).toBeDefined();
    expect(premium.usePremiumContext).toBeDefined();
  });

  it("loads the real useHistoryData", async () => {
    const actual = await vi.importActual<
      typeof import("@/hooks/useHistoryData")
    >("@/hooks/useHistoryData");
    expect(actual.useHistoryData).toBeDefined();
  });
});

// QA sweep #80 (owner 2026-10-19): the full-history list keeps ONE back
// affordance (the navigator's native one), and a row opens its detail on the
// first tap — the actions area opens from an explicit chevron button.
describe("HistoryScreen — row tap and back affordance", () => {
  const item = {
    id: 7,
    productName: "Oat Bar",
    brandName: null,
    calories: "190",
    imageUrl: null,
    isFavourited: false,
    scannedAt: "2026-10-19T00:00:00.000Z",
  };
  const handlers = {
    handleNavigateToDetail: vi.fn(),
    handleToggleExpand: vi.fn(),
  };

  function renderList() {
    mockUseHistoryData.mockReturnValue(
      historyState({
        isLoading: false,
        displayItems: [item],
        expandedItemId: null,
        reducedMotion: true,
        isRecipeLocked: true,
        ...handlers,
      }),
    );
    renderComponent(<HistoryScreen />);
  }

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("opens the item detail on the first tap of a row", () => {
    renderList();
    fireEvent.click(screen.getByLabelText(/^Oat Bar, 190 calories/));
    expect(handlers.handleNavigateToDetail).toHaveBeenCalledWith(7);
    expect(handlers.handleToggleExpand).not.toHaveBeenCalled();
  });

  it("opens the actions only from the explicit chevron button", () => {
    renderList();
    fireEvent.click(screen.getByLabelText("Show actions for Oat Bar"));
    expect(handlers.handleToggleExpand).toHaveBeenCalledWith(7);
    expect(handlers.handleNavigateToDetail).not.toHaveBeenCalled();
  });

  it("has no in-list back button or duplicate heading (the navigator owns Back)", () => {
    renderList();
    expect(screen.queryByLabelText("Back to Today dashboard")).toBeNull();
    expect(screen.queryByText("All History")).toBeNull();
  });
});

describe("HistoryScreen — day headings, Favourites filter and quick-add", () => {
  const today = new Date().toISOString();
  const item = {
    id: 7,
    productName: "Oat Bar",
    brandName: null,
    calories: "190",
    imageUrl: null,
    isFavourited: false,
    scannedAt: today,
  };
  const handlers = {
    setFavouritesOnly: vi.fn(),
    handleQuickLog: vi.fn(),
    handleScanPress: vi.fn(),
  };

  function render(overrides: Partial<HistoryData> = {}) {
    mockUseHistoryData.mockReturnValue(
      historyState({
        isLoading: false,
        displayItems: [item],
        expandedItemId: null,
        reducedMotion: true,
        isRecipeLocked: true,
        favouritesOnly: false,
        isQuickLogLocked: false,
        ...handlers,
        ...overrides,
      }),
    );
    renderComponent(<HistoryScreen />);
  }

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("puts today's scans under a Today heading", () => {
    render();
    expect(screen.getByText("Today")).toBeTruthy();
  });

  it("switches to Favourites from the filter", () => {
    render();
    fireEvent.click(screen.getByLabelText("Favourites"));
    expect(handlers.setFavouritesOnly).toHaveBeenCalledWith(true);
  });

  it("opens Quick Log pre-filled from a row's + button", () => {
    render();
    fireEvent.click(screen.getByLabelText("Log Oat Bar again"));
    expect(handlers.handleQuickLog).toHaveBeenCalledWith(item);
  });

  it("hides the + when Quick Log is locked", () => {
    render({ isQuickLogLocked: true });
    expect(screen.queryByLabelText("Log Oat Bar again")).toBeNull();
    expect(screen.getByLabelText(/^Oat Bar, 190 calories/)).toBeTruthy();
  });

  // The Favourites list is its own query: if only it fails, the error view
  // must still offer the way back to All (review finding, 2026-12-15).
  it("keeps the filter on the error view, so a failed Favourites load can go back to All", () => {
    render({ displayItems: [], favouritesOnly: true, isError: true });
    fireEvent.click(screen.getByLabelText("All"));
    expect(handlers.setFavouritesOnly).toHaveBeenCalledWith(false);
  });

  it("explains an empty Favourites view instead of asking for a first scan", () => {
    render({ displayItems: [], favouritesOnly: true });
    expect(screen.getByText("No favourites yet")).toBeTruthy();
    expect(screen.queryByText("No scans yet")).toBeNull();
  });
});
