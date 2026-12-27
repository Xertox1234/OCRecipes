// @vitest-environment jsdom
import React from "react";
import { act, screen, fireEvent, waitFor } from "@testing-library/react";
import { renderComponent } from "../../../test/utils/render-component";
import AllConversationsScreen from "../AllConversationsScreen";
import { REFRESH_ON_FOCUS_SETTLE_MS } from "@/hooks/useRefreshOnFocus";

const {
  mockGoBack,
  mockCanGoBack,
  mockNavigate,
  mockReset,
  mockUseChatConversations,
  mockRefetch,
  focusEffectCb,
  premiumState,
  routeState,
} = vi.hoisted(() => ({
  routeState: {
    params: undefined as
      | { focusSearch?: boolean; sideChats?: boolean }
      | undefined,
  },
  premiumState: { coachPro: true, isPremiumResolved: true },
  mockGoBack: vi.fn(),
  mockCanGoBack: vi.fn(),
  mockNavigate: vi.fn(),
  mockReset: vi.fn(),
  mockUseChatConversations: vi.fn(),
  // Hoisted so it stays referentially stable across renders, matching the
  // real useChatConversations().refetch (see the referential-equality-test-
  // mocks-must-match-hook-stability-profile solution doc).
  mockRefetch: vi.fn(),
  // Captures the latest callback AllConversationsScreen's useRefreshOnFocus
  // passes to useFocusEffect, so a test can simulate a refocus directly.
  focusEffectCb: { current: null as (() => void) | null },
}));

vi.mock("@react-navigation/native", () => ({
  useNavigation: () => ({
    goBack: mockGoBack,
    canGoBack: mockCanGoBack,
    navigate: mockNavigate,
    reset: mockReset,
  }),
  useRoute: () => ({ params: routeState.params }),
  useFocusEffect: (cb: () => void) => {
    focusEffectCb.current = cb;
  },
}));

vi.mock("@/hooks/useChat", () => ({
  useChatConversations: (...args: unknown[]) =>
    mockUseChatConversations(...args),
  usePinConversation: () => ({ mutateAsync: vi.fn() }),
  useDeleteConversation: () => ({ mutate: vi.fn() }),
}));

vi.mock("@/hooks/usePremiumFeatures", () => ({
  usePremiumFeature: () => premiumState.coachPro,
}));

vi.mock("@/context/PremiumContext", () => ({
  usePremiumContext: () => ({
    isPremiumResolved: premiumState.isPremiumResolved,
  }),
}));

vi.mock("@/context/ToastContext", () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }),
}));

beforeEach(() => {
  vi.clearAllMocks();
  mockCanGoBack.mockReturnValue(true);
  focusEffectCb.current = null;
  premiumState.coachPro = true;
  premiumState.isPremiumResolved = true;
  mockUseChatConversations.mockReturnValue({
    data: [],
    isLoading: false,
    refetch: mockRefetch,
  });
});

describe("AllConversationsScreen — safe back navigation", () => {
  // A cold-start deep link to conversation-list can land this screen as the
  // stack's sole entry — goBack() would be a silent no-op.
  it("goes back normally when a back stack exists", () => {
    mockCanGoBack.mockReturnValue(true);

    renderComponent(<AllConversationsScreen />);
    fireEvent.click(screen.getByLabelText("Close"));

    expect(mockGoBack).toHaveBeenCalledOnce();
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it("falls back to the Coach tab when there is no back stack", () => {
    mockCanGoBack.mockReturnValue(false);

    renderComponent(<AllConversationsScreen />);
    fireEvent.click(screen.getByLabelText("Close"));

    expect(mockGoBack).not.toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(mockReset).toHaveBeenCalledWith({
      index: 0,
      routes: [{ name: "Main", params: { screen: "CoachTab" } }],
    });
  });
});

// The new Coach's menu: its own chats are all in the one main chat, so only
// the recipe chats are listed.
describe("AllConversationsScreen — side chats", () => {
  afterEach(() => {
    routeState.params = undefined;
  });

  it("lists the recipe and remix chats, under that name", () => {
    routeState.params = { sideChats: true };
    renderComponent(<AllConversationsScreen />);
    expect(screen.getByText("Side chats")).toBeTruthy();
    expect(screen.queryByText("All Conversations")).toBeNull();
    expect(screen.queryByLabelText("Coach chats")).toBeNull();
    expect(screen.queryByRole("tablist")).toBeNull();
    expect(screen.getByLabelText("New recipe chat")).toBeTruthy();
    expect(mockUseChatConversations).toHaveBeenLastCalledWith("side", {
      search: undefined,
      pollPendingRecipeTurns: true,
    });
  });

  it.each([
    [
      { sourceRecipeId: 7, sourceRecipeTitle: "Lentil soup" },
      { remixSourceRecipeId: 7, remixSourceRecipeTitle: "Lentil soup" },
    ],
    // The server still answers it as a remix.
    [null, {}],
  ])("opens a remix chat again as a remix (%o)", (metadata, remix) => {
    routeState.params = { sideChats: true };
    mockUseChatConversations.mockReturnValue({
      data: [
        {
          id: 31,
          title: "Vegan soup",
          type: "remix",
          metadata,
          isPinned: false,
          updatedAt: new Date().toISOString(),
        },
      ],
      isLoading: false,
      refetch: mockRefetch,
    });
    renderComponent(<AllConversationsScreen />);
    fireEvent.click(screen.getByLabelText("Open conversation: Vegan soup"));
    expect(mockNavigate).toHaveBeenCalledExactlyOnceWith("RecipeChat", {
      conversationId: 31,
      ...remix,
    });
  });
});

describe("AllConversationsScreen — Coach and Recipes tabs", () => {
  const conv = (id: number, title: string) => ({
    id,
    title,
    isPinned: false,
    updatedAt: new Date().toISOString(),
  });

  it("shows a Coach / Recipes tab list with Coach selected", () => {
    renderComponent(<AllConversationsScreen />);

    const coachTab = screen.getByLabelText("Coach chats");
    const recipeTab = screen.getByLabelText("Recipe chats");
    expect(coachTab.getAttribute("aria-selected")).toBe("true");
    expect(recipeTab.getAttribute("aria-selected")).toBe("false");
    expect(mockUseChatConversations).toHaveBeenLastCalledWith("coach", {
      search: undefined,
      pollPendingRecipeTurns: false,
    });
  });

  it("a coach row opens CoachPro on that conversation", () => {
    mockUseChatConversations.mockReturnValue({
      data: [conv(7, "Protein ideas")],
      isLoading: false,
    });

    renderComponent(<AllConversationsScreen />);
    fireEvent.click(screen.getByLabelText("Open conversation: Protein ideas"));

    // AllConversations is a ROOT-stack screen and CoachPro lives only in the
    // Coach tab's nested ChatStack, so a bare navigate("CoachPro") is never
    // handled (navigationInChildEnabled is off) and the tap did nothing. It
    // must name the path: Main → CoachTab → CoachPro. And it must pop back
    // to the existing Main: without `pop: true` the root StackRouter pushes
    // a second Main above this modal (measured against
    // @react-navigation/routers 7.5.2: routes [Main, AllConversations, Main]).
    expect(mockNavigate).toHaveBeenCalledWith(
      "Main",
      {
        screen: "CoachTab",
        // L119: the same route as openCoachConversation, nested pop included,
        // so the Coach stack returns to its CoachPro instead of pushing one.
        params: {
          screen: "CoachPro",
          params: { selectedConversationId: 7 },
          pop: true,
        },
      },
      { pop: true },
    );
    expect(mockNavigate).not.toHaveBeenCalledWith(
      "CoachPro",
      expect.anything(),
    );
  });

  // One Coach chat for every plan (owner decision 2026-11-30): a free user's
  // row, and a row tapped while the plan is unknown, open CoachPro too.
  it.each([
    ["a free user", { coachPro: false, isPremiumResolved: true }],
    ["an unknown plan", { coachPro: false, isPremiumResolved: false }],
  ])("%s's coach row opens CoachPro as well", (_who, plan) => {
    Object.assign(premiumState, plan);
    mockUseChatConversations.mockReturnValue({
      data: [conv(9, "Free chat")],
      isLoading: false,
    });

    renderComponent(<AllConversationsScreen />);
    fireEvent.click(screen.getByLabelText("Open conversation: Free chat"));

    expect(mockNavigate).toHaveBeenCalledWith(
      "Main",
      {
        screen: "CoachTab",
        params: {
          screen: "CoachPro",
          params: { selectedConversationId: 9 },
          pop: true,
        },
      },
      { pop: true },
    );
  });

  // ChatListScreen's recipe "+" is gone with that screen (owner decision
  // 2026-11-30): the Recipes tab here starts a new recipe chat instead.
  it("the Recipes tab has a New recipe chat button that opens a new RecipeChat", () => {
    renderComponent(<AllConversationsScreen />);
    expect(screen.queryByLabelText("New recipe chat")).toBeNull();

    fireEvent.click(screen.getByLabelText("Recipe chats"));
    const button = screen.getByRole("button", { name: "New recipe chat" });
    fireEvent.click(button);

    expect(mockNavigate).toHaveBeenCalledWith("RecipeChat", {});
  });

  it("the Recipes tab lists recipe chats, and a row reopens that recipe chat", () => {
    mockUseChatConversations.mockImplementation((type: string) => ({
      data: type === "recipe" ? [conv(42, "Vegan tacos")] : [],
      isLoading: false,
    }));

    renderComponent(<AllConversationsScreen />);
    fireEvent.click(screen.getByLabelText("Recipe chats"));

    expect(
      screen.getByLabelText("Recipe chats").getAttribute("aria-selected"),
    ).toBe("true");
    // Recipe/remix turns pending a post-abort save resolve only in the
    // recipe list, so it polls while that segment shows (as ChatListScreen did).
    expect(mockUseChatConversations).toHaveBeenLastCalledWith("recipe", {
      search: undefined,
      pollPendingRecipeTurns: true,
    });
    fireEvent.click(screen.getByLabelText("Open conversation: Vegan tacos"));
    expect(mockNavigate).toHaveBeenCalledWith("RecipeChat", {
      conversationId: 42,
    });
  });

  it("an untitled recipe chat reads as a recipe chat", () => {
    mockUseChatConversations.mockImplementation((type: string) => ({
      data: type === "recipe" ? [conv(43, "")] : [],
      isLoading: false,
    }));

    renderComponent(<AllConversationsScreen />);
    fireEvent.click(screen.getByLabelText("Recipe chats"));

    expect(screen.getByText("Recipe chat")).toBeTruthy();
  });

  it("an untitled row's open button is named with the fallback title, not a bare prefix", () => {
    mockUseChatConversations.mockImplementation((type: string) => ({
      data: type === "recipe" ? [conv(44, "")] : [],
      isLoading: false,
    }));

    renderComponent(<AllConversationsScreen />);
    fireEvent.click(screen.getByLabelText("Recipe chats"));

    expect(
      screen.getByLabelText("Open conversation: Recipe chat"),
    ).toBeTruthy();
  });

  // VoiceOver treats an accessible element as a leaf: pin and delete nested
  // inside the row's open button are unreachable (audit 2026-11-06 C1).
  it("pin and delete are siblings of the open button, not nested inside it", () => {
    mockUseChatConversations.mockReturnValue({
      data: [conv(9, "Meal prep")],
      isLoading: false,
    });

    renderComponent(<AllConversationsScreen />);
    const open = screen.getByLabelText("Open conversation: Meal prep");

    expect(open.contains(screen.getByLabelText("Pin Meal prep"))).toBe(false);
    expect(open.contains(screen.getByLabelText("Delete Meal prep"))).toBe(
      false,
    );
  });

  // Audit 2026-11-24 L13: every row's buttons were "Pin conversation" and
  // "Delete conversation", so a screen-reader user could not tell which row
  // a destructive control belonged to; a pin moved the row silently.
  it("names the conversation on its pin and delete buttons", () => {
    mockUseChatConversations.mockReturnValue({
      data: [conv(9, "Meal prep"), { ...conv(10, "Snacks"), isPinned: true }],
      isLoading: false,
    });
    renderComponent(<AllConversationsScreen />);
    expect(screen.getByLabelText("Delete Meal prep")).toBeTruthy();
    expect(screen.getByLabelText("Delete Snacks")).toBeTruthy();
    expect(screen.getByLabelText("Unpin Snacks")).toBeTruthy();
  });

  it("says a pin happened", async () => {
    const RN = await import("react-native");
    const announce = vi.spyOn(RN.AccessibilityInfo, "announceForAccessibility");
    mockUseChatConversations.mockReturnValue({
      data: [conv(9, "Meal prep")],
      isLoading: false,
    });
    renderComponent(<AllConversationsScreen />);
    fireEvent.click(screen.getByLabelText("Pin Meal prep"));
    await waitFor(() =>
      expect(announce).toHaveBeenCalledWith("Pinned Meal prep"),
    );
    announce.mockRestore();
  });
});

describe("AllConversationsScreen — refetch on refocus (P3-2026-09-26)", () => {
  // Regression test for P3-2026-09-26-all-conversations-screen-no-refetch-
  // when-mounted: this screen can stay mounted under a pushed chat screen.
  // A reply that finishes after the user left marks the conversation list
  // stale with `refetchType: "none"` (#1060/#1065), which only refetches
  // once a query observer mounts — the same staleness shape #1096 fixed for
  // ChatListScreen/CoachProScreen (docs/solutions/logic-errors/focus-refetch-
  // races-refetchtype-none-invalidation-2026-09-25.md).
  afterEach(() => {
    vi.useRealTimers();
  });

  const conv = (title: string) => ({
    id: 1,
    title,
    isPinned: false,
    updatedAt: new Date().toISOString(),
  });

  it("does not refetch on the initial focus (already fresh from useQuery)", () => {
    renderComponent(<AllConversationsScreen />);

    expect(focusEffectCb.current).toBeTypeOf("function");
    focusEffectCb.current?.();

    expect(mockRefetch).not.toHaveBeenCalled();
  });

  it("refetches the conversation list when the screen regains focus", () => {
    renderComponent(<AllConversationsScreen />);

    focusEffectCb.current?.(); // initial focus (mount) — skipped
    focusEffectCb.current?.(); // returning focus — triggers a refetch

    expect(mockRefetch).toHaveBeenCalledTimes(1);
  });

  it("ends up showing the settled list, not the pre-settle one the immediate refetch returned", async () => {
    vi.useFakeTimers();
    let setData: ((data: unknown[]) => void) | null = null;
    mockUseChatConversations.mockImplementation(() => {
      const [data, setter] = React.useState<unknown[]>([]);
      setData = setter;
      return { data, isLoading: false, refetch: mockRefetch };
    });
    mockRefetch
      .mockImplementationOnce(() => {
        setData?.([conv("Pre-settle title")]);
        return Promise.resolve();
      })
      .mockImplementationOnce(() => {
        setData?.([conv("Settled title")]);
        return Promise.resolve();
      });

    renderComponent(<AllConversationsScreen />);
    act(() => {
      focusEffectCb.current?.(); // initial focus (mount) — skipped
    });
    act(() => {
      focusEffectCb.current?.(); // refocus, same transition as the abort
    });
    expect(screen.getByText("Pre-settle title")).toBeTruthy();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(REFRESH_ON_FOCUS_SETTLE_MS);
    });

    expect(mockRefetch).toHaveBeenCalledTimes(2);
    expect(screen.getByText("Settled title")).toBeTruthy();
    expect(screen.queryByText("Pre-settle title")).toBeNull();
  });
});

describe("AllConversationsScreen — search field label", () => {
  it('floats "Search conversations" on the search bar and shows an example once focused', () => {
    renderComponent(<AllConversationsScreen />);
    expect(
      screen.getAllByTestId("focus-field-label").map((l) => l.textContent),
    ).toContain("Search conversations");
    const input = screen.getByLabelText("Search conversations");
    expect(input.getAttribute("placeholder")).toBeNull();
    fireEvent.focus(input);
    expect(input.getAttribute("placeholder")).toBe("e.g. meal prep");
  });

  // The Coach menu's "Search chats" (Coach sheet plan, slice 2).
  it("focuses the search field when opened to search", () => {
    routeState.params = { focusSearch: true };
    try {
      renderComponent(<AllConversationsScreen />);
      expect(document.activeElement).toBe(
        screen.getByLabelText("Search conversations"),
      );
    } finally {
      routeState.params = undefined;
    }
  });

  it("leaves the search field alone otherwise", () => {
    renderComponent(<AllConversationsScreen />);
    expect(document.activeElement).not.toBe(
      screen.getByLabelText("Search conversations"),
    );
  });
});

// A failed load used to render "No conversations found" with no retry
// (audit 2026-10-29 M-crel-3).
describe("AllConversationsScreen — load failure", () => {
  it("shows an error with a retry instead of the empty message", () => {
    mockUseChatConversations.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      refetch: mockRefetch,
    });

    renderComponent(<AllConversationsScreen />);

    expect(screen.queryByText("No conversations found")).toBeNull();
    fireEvent.click(screen.getByText("Try Again"));
    expect(mockRefetch).toHaveBeenCalled();
  });
});

// Offline cold start: the query is paused (not loading, not errored, no data)
// and used to read as "No conversations found" (audit 2026-10-29 M-crel-5).
describe("AllConversationsScreen — paused (offline cold start)", () => {
  it("shows an offline state instead of the empty message", () => {
    mockUseChatConversations.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: false,
      fetchStatus: "paused",
      refetch: mockRefetch,
    });

    renderComponent(<AllConversationsScreen />);

    expect(screen.queryByText("No conversations found")).toBeNull();
    expect(screen.getByText("You're offline")).toBeDefined();
  });
});
