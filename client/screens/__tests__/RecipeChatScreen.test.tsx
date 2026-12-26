// @vitest-environment jsdom
import React from "react";
import { act, screen, fireEvent, waitFor } from "@testing-library/react";
import * as Haptics from "expo-haptics";
import * as RN from "react-native";
import { renderComponent } from "../../../test/utils/render-component";
import RecipeChatScreen from "../RecipeChatScreen";
import type { ChatMessage } from "@/hooks/useChat";
import { ApiError } from "@/lib/api-error";
import { SAVED_ITEMS_FULL_MESSAGE } from "@/lib/saved-items-full";

const {
  mockGoBack,
  mockCanGoBack,
  mockNavigate,
  mockReset,
  mockRouteParams,
  mockImpact,
  mockNotification,
  mockSendMessage,
  mockAbortStream,
  mockCreateConversationMutateAsync,
  mockSaveRecipeMutateAsync,
  mockMarkPendingRecipeTurn,
  mockToastInfo,
  mockToastError,
  mockMakeMutateAsync,
  mockToggleFavourite,
  mockAddFavourite,
  mockFavouriteIds,
  mockChatMessagesData,
  mockSendMessageState,
  mockStreamSnapshot,
  mockCanGenerate,
  mockCanSearchOnline,
} = vi.hoisted(() => ({
  // usePremiumFeature("catalogSave") — the finder's "Get ideas for you" lock.
  mockCanSearchOnline: { value: true },
  // usePremiumFeature("recipeGeneration") — premium by default; the lock
  // tests flip it to false.
  mockCanGenerate: { value: true },
  // What useSendMessage's getStreamSnapshot() returns: the real hook keeps
  // the last stream's content/recipe/finder until the next send. Empty by
  // default, so the bridge falls back to what renders captured.
  mockStreamSnapshot: {
    value: { content: "", recipe: null, finder: null } as {
      content: string;
      recipe: unknown;
      finder: unknown;
    },
  },
  mockGoBack: vi.fn(),
  mockCanGoBack: vi.fn(),
  mockNavigate: vi.fn(),
  mockReset: vi.fn(),
  mockRouteParams: {
    value: undefined as
      | {
          conversationId?: number;
          initialMessage?: string;
          remixSourceRecipeId?: number;
          remixSourceRecipeTitle?: string;
        }
      | undefined,
  },
  mockImpact: vi.fn(),
  mockNotification: vi.fn(),
  mockSendMessage: vi.fn(),
  mockAbortStream: vi.fn(),
  mockCreateConversationMutateAsync: vi.fn(),
  mockSaveRecipeMutateAsync: vi.fn(),
  mockMarkPendingRecipeTurn: vi.fn(),
  mockToastInfo: vi.fn(),
  mockToastError: vi.fn(),
  // useMakeSuggestion().mutateAsync — "Make this mine" on an idea card.
  mockMakeMutateAsync: vi.fn(),
  mockToggleFavourite: vi.fn(),
  mockAddFavourite: vi.fn(),
  mockFavouriteIds: {
    value: [] as { recipeId: number; recipeType: string }[],
  },
  mockChatMessagesData: { value: [] as ChatMessage[] },
  // A mutable ref so tests can simulate useSendMessage's streaming/recipe/
  // error state changing across a rerender (e.g. a stream starting then
  // ending).
  mockSendMessageState: {
    value: {
      streamingContent: "",
      streamingRecipe: null,
      streamingFinder: null,
      streamingStatus: null,
      isStreaming: false,
      streamError: false,
      requestError: null,
    } as {
      streamingContent: string;
      streamingRecipe: { title: string } | null;
      // Optional: the pre-finder tests set the state without them.
      streamingFinder?: unknown;
      streamingStatus?: string | null;
      isStreaming: boolean;
      streamError: boolean;
      requestError: string | null;
    },
  },
}));

vi.mock("@react-navigation/native", () => ({
  useNavigation: () => ({
    goBack: mockGoBack,
    canGoBack: mockCanGoBack,
    navigate: mockNavigate,
    reset: mockReset,
  }),
  useRoute: () => ({ params: mockRouteParams.value }),
}));

vi.mock("@/hooks/useFavouriteRecipes", () => ({
  useFavouriteRecipeIds: () => ({ data: { ids: mockFavouriteIds.value } }),
  useToggleFavouriteRecipe: () => ({ mutate: mockToggleFavourite }),
  useAddFavouriteRecipe: () => mockAddFavourite,
}));

vi.mock("@/context/ToastContext", () => ({
  useToast: () => ({
    success: vi.fn(),
    error: mockToastError,
    info: mockToastInfo,
    dismiss: vi.fn(),
  }),
}));

vi.mock("@/hooks/useInspiredSuggestions", () => ({
  useMakeSuggestion: () => ({ mutateAsync: mockMakeMutateAsync }),
}));

vi.mock("@/hooks/useHaptics", () => ({
  useHaptics: () => ({
    impact: mockImpact,
    notification: mockNotification,
    selection: vi.fn(),
    disabled: false,
  }),
}));

const { mockChatMessagesArgs, mockSendMessageArgs } = vi.hoisted(() => ({
  mockChatMessagesArgs: vi.fn(),
  mockSendMessageArgs: vi.fn(),
}));

vi.mock("@/hooks/useChat", () => ({
  useCreateConversation: () => ({
    mutateAsync: mockCreateConversationMutateAsync,
    isPending: false,
  }),
  useChatMessages: (...args: unknown[]) => {
    mockChatMessagesArgs(...args);
    return { data: mockChatMessagesData.value };
  },
  useSendMessage: (...args: unknown[]) => {
    mockSendMessageArgs(...args);
    return {
      sendMessage: mockSendMessage,
      abortStream: mockAbortStream,
      getStreamSnapshot: () => mockStreamSnapshot.value,
      ...mockSendMessageState.value,
    };
  },
  useSaveRecipeFromChat: () => ({
    mutateAsync: mockSaveRecipeMutateAsync,
    isPending: false,
  }),
  useMarkPendingRecipeTurn: () => mockMarkPendingRecipeTurn,
}));

vi.mock("@/hooks/usePremiumFeatures", () => ({
  usePremiumFeature: (feature: string) =>
    feature === "recipeGeneration"
      ? mockCanGenerate.value
      : feature === "catalogSave"
        ? mockCanSearchOnline.value
        : true,
}));

const { mockPlanCheck } = vi.hoisted(() => ({
  mockPlanCheck: { planUnknown: false, recheckPlan: vi.fn() },
}));
vi.mock("@/hooks/usePlanCheck", () => ({
  usePlanCheck: () => mockPlanCheck,
}));

vi.mock("@/components/UpgradeModal", () => ({
  UpgradeModal: ({ visible }: { visible: boolean }) =>
    visible ? <div data-testid="upgrade-modal" /> : null,
}));

beforeEach(() => {
  vi.clearAllMocks();
  mockCanGoBack.mockReturnValue(true);
  mockCanGenerate.value = true;
  mockCanSearchOnline.value = true;
  mockPlanCheck.planUnknown = false;
  mockRouteParams.value = undefined;
  mockChatMessagesData.value = [];
  mockStreamSnapshot.value = { content: "", recipe: null, finder: null };
  mockSendMessageState.value = {
    streamingContent: "",
    streamingRecipe: null,
    streamingFinder: null,
    streamingStatus: null,
    isStreaming: false,
    streamError: false,
    requestError: null,
  };
});

describe("RecipeChatScreen — composer edge", () => {
  it("keeps the light ring, with no outline at rest", () => {
    renderComponent(<RecipeChatScreen />);
    const ring = screen.getByTestId("focus-field-ring").getAttribute("style");
    expect(ring).toContain("border-width: 1px");
    expect(screen.queryByTestId("focus-field-outline")).toBeNull();
  });
});

describe("RecipeChatScreen — safe back navigation", () => {
  // A cold-start deep link to recipe-chat/:conversationId can land this
  // screen as the stack's sole entry — goBack() would be a silent no-op.
  it("goes back normally when a back stack exists", () => {
    mockCanGoBack.mockReturnValue(true);

    renderComponent(<RecipeChatScreen />);
    fireEvent.click(screen.getByLabelText("Close"));

    expect(mockGoBack).toHaveBeenCalledOnce();
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it("falls back to Main when there is no back stack", () => {
    mockCanGoBack.mockReturnValue(false);

    renderComponent(<RecipeChatScreen />);
    fireEvent.click(screen.getByLabelText("Close"));

    expect(mockGoBack).not.toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(mockReset).toHaveBeenCalledWith({
      index: 0,
      routes: [{ name: "Main" }],
    });
  });
});

// R21: linking.ts coerces a malformed `recipe-chat/:conversationId` to 0, and
// a negative id passes through. Neither may silently open a fresh chat as if
// the link had no id, nor reach the API as a conversation id.
describe("RecipeChatScreen — malformed conversationId deep link (R21)", () => {
  it.each([0, -5])(
    "conversationId %i says the chat wasn't found and never fetches it",
    (badId) => {
      mockRouteParams.value = { conversationId: badId };

      renderComponent(<RecipeChatScreen />);

      expect(mockToastInfo).toHaveBeenCalledWith(
        "That chat couldn't be found. Starting a new one.",
      );
      for (const call of mockChatMessagesArgs.mock.calls) {
        expect(call[0]).toBeNull();
      }
      for (const call of mockSendMessageArgs.mock.calls) {
        expect(call[0]).toBeNull();
      }
    },
  );

  it("a valid conversationId opens it without the not-found toast", () => {
    mockRouteParams.value = { conversationId: 12 };

    renderComponent(<RecipeChatScreen />);

    expect(mockToastInfo).not.toHaveBeenCalled();
    expect(mockChatMessagesArgs).toHaveBeenCalledWith(
      12,
      undefined,
      expect.anything(),
    );
  });
});

describe("RecipeChatScreen — initialMessage route param (Home's Generate Recipe drawer)", () => {
  it("sends the prefilled request once, in a new recipe conversation", async () => {
    mockCreateConversationMutateAsync.mockResolvedValue({ id: 11 });
    mockRouteParams.value = {
      initialMessage: "A Mediterranean dinner for two",
    };

    renderComponent(<RecipeChatScreen />);

    await waitFor(() =>
      expect(mockSendMessage).toHaveBeenCalledWith(
        "A Mediterranean dinner for two",
        undefined,
        11,
      ),
    );
    expect(mockCreateConversationMutateAsync).toHaveBeenCalledWith({
      title: "New Recipe Chat",
      type: "recipe",
    });
  });

  it("while the plan is unknown, keeps the prefilled request in the input instead of dropping it", async () => {
    mockPlanCheck.planUnknown = true;
    mockRouteParams.value = {
      initialMessage: "A Mediterranean dinner for two",
    };

    renderComponent(<RecipeChatScreen />);

    await waitFor(() =>
      expect(
        (screen.getByLabelText("Recipe request") as HTMLInputElement).value,
      ).toBe("A Mediterranean dinner for two"),
    );
    expect(mockPlanCheck.recheckPlan).toHaveBeenCalledTimes(1);
    expect(mockCreateConversationMutateAsync).not.toHaveBeenCalled();
    expect(mockSendMessage).not.toHaveBeenCalled();
  });

  it("does not send it again on a re-render", async () => {
    mockCreateConversationMutateAsync.mockResolvedValue({ id: 11 });
    mockRouteParams.value = {
      initialMessage: "A Mediterranean dinner for two",
    };

    const { rerender } = renderComponent(<RecipeChatScreen />);
    await waitFor(() => expect(mockSendMessage).toHaveBeenCalledTimes(1));

    rerender(<RecipeChatScreen />);
    rerender(<RecipeChatScreen />);

    await waitFor(() => expect(mockSendMessage).toHaveBeenCalledTimes(1));
    expect(mockCreateConversationMutateAsync).toHaveBeenCalledTimes(1);
  });

  it("ignores a non-string initialMessage (e.g. a repeated link query key)", async () => {
    mockCreateConversationMutateAsync.mockResolvedValue({ id: 11 });
    mockRouteParams.value = {
      initialMessage: ["a", "b"] as unknown as string,
    };

    renderComponent(<RecipeChatScreen />);

    await new Promise((r) => setTimeout(r, 0));
    expect(mockSendMessage).not.toHaveBeenCalled();
    expect(mockCreateConversationMutateAsync).not.toHaveBeenCalled();
  });

  it("sends nothing on open when there is no initialMessage", async () => {
    renderComponent(<RecipeChatScreen />);

    await new Promise((r) => setTimeout(r, 0));
    expect(mockSendMessage).not.toHaveBeenCalled();
    expect(mockCreateConversationMutateAsync).not.toHaveBeenCalled();
  });

  // P3-2026-09-26 review finding: conversationId flips from null to a real
  // id (setConversationId) immediately before sendMessage() for a brand-new
  // chat — no await between them. If the abort-on-unmount effect ever lists
  // conversationId as a dep, that transition tears down and rebuilds the
  // effect like any other dep change, running the OLD cleanup (abortStream)
  // against the just-started send — not only at a real unmount.
  it("does not abort the just-started send when conversationId transitions from null to a real id", async () => {
    mockCreateConversationMutateAsync.mockResolvedValue({ id: 11 });
    mockRouteParams.value = {
      initialMessage: "A Mediterranean dinner for two",
    };

    renderComponent(<RecipeChatScreen />);

    await waitFor(() => expect(mockSendMessage).toHaveBeenCalledTimes(1));
    expect(mockAbortStream).not.toHaveBeenCalled();
  });
});

describe("RecipeChatScreen — free user (QA sweep #59)", () => {
  beforeEach(() => {
    mockCanGenerate.value = false;
  });

  it("shows the lock banner, which opens the paywall", () => {
    renderComponent(<RecipeChatScreen />);

    expect(screen.queryByTestId("upgrade-modal")).toBeNull();
    fireEvent.click(
      screen.getByLabelText(
        "Recipe chat is a premium feature. Upgrade to unlock.",
      ),
    );
    expect(screen.getByTestId("upgrade-modal")).toBeTruthy();
  });

  it("send opens the paywall, keeps the typed prompt, and creates nothing", async () => {
    renderComponent(<RecipeChatScreen />);
    fireEvent.change(screen.getByLabelText("Recipe request"), {
      target: { value: "Give me a pasta recipe" },
    });
    fireEvent.click(screen.getByLabelText("Send message"));

    expect(screen.getByTestId("upgrade-modal")).toBeTruthy();
    expect(
      (screen.getByLabelText("Recipe request") as HTMLInputElement).value,
    ).toBe("Give me a pasta recipe");
    await new Promise((r) => setTimeout(r, 0));
    expect(mockCreateConversationMutateAsync).not.toHaveBeenCalled();
    expect(mockSendMessage).not.toHaveBeenCalled();
  });

  it("while the plan is unknown: no lock banner, and send re-checks the plan", async () => {
    // Unknown status falls back to free-tier features (owner ruling 2026-11-02).
    mockPlanCheck.planUnknown = true;
    renderComponent(<RecipeChatScreen />);

    expect(
      screen.queryByLabelText(
        "Recipe chat is a premium feature. Upgrade to unlock.",
      ),
    ).toBeNull();
    fireEvent.change(screen.getByLabelText("Recipe request"), {
      target: { value: "Give me a pasta recipe" },
    });
    fireEvent.click(screen.getByLabelText("Send message"));

    expect(mockPlanCheck.recheckPlan).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("upgrade-modal")).toBeNull();
    expect(
      (screen.getByLabelText("Recipe request") as HTMLInputElement).value,
    ).toBe("Give me a pasta recipe");
    await new Promise((r) => setTimeout(r, 0));
    expect(mockCreateConversationMutateAsync).not.toHaveBeenCalled();
    expect(mockSendMessage).not.toHaveBeenCalled();
  });

  it("a premium user sees no lock banner", () => {
    mockCanGenerate.value = true;
    renderComponent(<RecipeChatScreen />);

    expect(
      screen.queryByLabelText(
        "Recipe chat is a premium feature. Upgrade to unlock.",
      ),
    ).toBeNull();
  });
});

// P2-2026-09-24: recipe/remix generation keeps running server-side after a
// disconnect (finish-and-save policy) — the client's job is to stop
// listening on its own dead XHR and mark the conversation stale so the next
// view refetches the finished reply. useSendMessage owns the invalidation
// (see useChat.test.ts); this screen's only responsibility is calling
// abortStream() on unmount.
describe("RecipeChatScreen — aborts the stream on unmount", () => {
  it("calls abortStream when the screen unmounts", () => {
    const { unmount } = renderComponent(<RecipeChatScreen />);

    expect(mockAbortStream).not.toHaveBeenCalled();
    unmount();

    expect(mockAbortStream).toHaveBeenCalledOnce();
  });

  // P3-2026-09-26: recipe/remix generation the user aborts mid-stream keeps
  // running server-side, so ChatListScreen (and a later reopen of this same
  // conversation) need to know to poll for the finished reply — this marks
  // that conversation pending, but only when a turn was actually in flight.
  describe("marks the conversation's recipe turn pending, only when a stream was in flight", () => {
    it("marks pending when unmounting mid-stream", () => {
      mockRouteParams.value = { conversationId: 42 };
      mockSendMessageState.value = {
        ...mockSendMessageState.value,
        isStreaming: true,
      };
      const { unmount } = renderComponent(<RecipeChatScreen />);

      expect(mockMarkPendingRecipeTurn).not.toHaveBeenCalled();
      unmount();

      expect(mockMarkPendingRecipeTurn).toHaveBeenCalledExactlyOnceWith(42);
    });

    it("does not mark pending when unmounting idle (no stream in flight)", () => {
      mockRouteParams.value = { conversationId: 42 };
      const { unmount } = renderComponent(<RecipeChatScreen />);

      unmount();

      expect(mockMarkPendingRecipeTurn).not.toHaveBeenCalled();
    });
  });
});

// Raw expo-haptics calls bypass useHaptics()'s reducedMotion gating and its
// Android performAndroidHapticsAsync routing — these assert every haptic
// trigger in this screen goes through the mocked hook, never the raw module.
describe("RecipeChatScreen — haptics route through useHaptics()", () => {
  const recipeMessage: ChatMessage = {
    id: 10,
    conversationId: 1,
    role: "assistant",
    content: "Here's a recipe for you.",
    metadata: {
      recipe: {
        title: "Test Recipe",
        description: "A tasty test recipe",
        difficulty: "easy",
        timeEstimate: "20 min",
        servings: 2,
        ingredients: [{ name: "chicken", quantity: "1", unit: "lb" }],
        instructions: ["Cook it"],
        dietTags: [],
      },
    },
    createdAt: new Date().toISOString(),
  };

  describe("favourite heart on the recipe card", () => {
    beforeEach(() => {
      mockFavouriteIds.value = [];
    });

    it("on an unsaved recipe, saves it and then favourites the saved copy", async () => {
      mockRouteParams.value = { conversationId: 1 };
      mockChatMessagesData.value = [recipeMessage];
      mockSaveRecipeMutateAsync.mockResolvedValue({
        id: 100,
        savedItemStatus: "linked",
      });

      renderComponent(<RecipeChatScreen />);
      fireEvent.click(screen.getByLabelText("Add Test Recipe to favourites"));

      await waitFor(() =>
        expect(mockAddFavourite).toHaveBeenCalledWith({
          recipeId: 100,
          recipeType: "community",
        }),
      );
      expect(mockSaveRecipeMutateAsync).toHaveBeenCalledWith({
        conversationId: 1,
        messageId: 10,
      });
      expect(mockToggleFavourite).not.toHaveBeenCalled();
    });

    it("on a recipe saved earlier (reopened chat), shows Saved and toggles that copy", async () => {
      mockRouteParams.value = { conversationId: 1 };
      mockChatMessagesData.value = [
        {
          ...recipeMessage,
          metadata: {
            ...(recipeMessage.metadata as Record<string, unknown>),
            savedRecipeId: 88,
          },
        },
      ];

      renderComponent(<RecipeChatScreen />);
      expect(screen.getByLabelText("Test Recipe saved")).toBeDefined();
      fireEvent.click(screen.getByLabelText("Add Test Recipe to favourites"));

      expect(mockToggleFavourite).toHaveBeenCalledWith({
        recipeId: 88,
        recipeType: "community",
      });
      expect(mockSaveRecipeMutateAsync).not.toHaveBeenCalled();
    });

    it("a favourited saved recipe offers removal", () => {
      mockRouteParams.value = { conversationId: 1 };
      mockFavouriteIds.value = [{ recipeId: 88, recipeType: "community" }];
      mockChatMessagesData.value = [
        {
          ...recipeMessage,
          metadata: {
            ...(recipeMessage.metadata as Record<string, unknown>),
            savedRecipeId: 88,
          },
        },
      ];

      renderComponent(<RecipeChatScreen />);
      expect(
        screen.getByLabelText("Remove Test Recipe from favourites"),
      ).toBeDefined();
    });
  });

  it("fires impact feedback via useHaptics (not raw expo-haptics) when sending a message", async () => {
    mockCreateConversationMutateAsync.mockResolvedValue({ id: 1 });

    renderComponent(<RecipeChatScreen />);
    fireEvent.change(screen.getByLabelText("Recipe request"), {
      target: { value: "Give me a pasta recipe" },
    });
    fireEvent.click(screen.getByLabelText("Send message"));

    expect(mockImpact).toHaveBeenCalledWith(Haptics.ImpactFeedbackStyle.Light);
    expect(mockNotification).not.toHaveBeenCalled();
    // Raw module must never be called directly by this screen.
    expect(Haptics.impactAsync).not.toHaveBeenCalled();

    await waitFor(() => expect(mockSendMessage).toHaveBeenCalled());
  });

  it("fires success notification via useHaptics (not raw expo-haptics) when saving a recipe succeeds", async () => {
    mockRouteParams.value = { conversationId: 1 };
    mockChatMessagesData.value = [recipeMessage];
    mockSaveRecipeMutateAsync.mockResolvedValue({});

    renderComponent(<RecipeChatScreen />);
    fireEvent.click(screen.getByLabelText("Save Test Recipe recipe"));

    await waitFor(() =>
      expect(mockNotification).toHaveBeenCalledWith(
        Haptics.NotificationFeedbackType.Success,
      ),
    );
    expect(Haptics.notificationAsync).not.toHaveBeenCalled();
  });

  it("a save that finds Saved Items full says the recipe isn't listed there", async () => {
    mockRouteParams.value = { conversationId: 1 };
    mockChatMessagesData.value = [recipeMessage];
    mockSaveRecipeMutateAsync.mockResolvedValue({
      id: 100,
      savedItemStatus: "limit_reached",
    });

    renderComponent(<RecipeChatScreen />);
    fireEvent.click(screen.getByLabelText("Save Test Recipe recipe"));

    await waitFor(() =>
      expect(mockToastInfo).toHaveBeenCalledWith(SAVED_ITEMS_FULL_MESSAGE),
    );
  });

  it("a save that lands in Saved Items shows no extra message", async () => {
    mockRouteParams.value = { conversationId: 1 };
    mockChatMessagesData.value = [recipeMessage];
    mockSaveRecipeMutateAsync.mockResolvedValue({
      id: 100,
      savedItemStatus: "linked",
    });

    renderComponent(<RecipeChatScreen />);
    fireEvent.click(screen.getByLabelText("Save Test Recipe recipe"));

    await waitFor(() =>
      expect(mockNotification).toHaveBeenCalledWith(
        Haptics.NotificationFeedbackType.Success,
      ),
    );
    expect(mockToastInfo).not.toHaveBeenCalled();
  });

  it("fires error notification via useHaptics (not raw expo-haptics) when saving a recipe fails", async () => {
    mockRouteParams.value = { conversationId: 1 };
    mockChatMessagesData.value = [recipeMessage];
    mockSaveRecipeMutateAsync.mockRejectedValue(new Error("save failed"));

    renderComponent(<RecipeChatScreen />);
    fireEvent.click(screen.getByLabelText("Save Test Recipe recipe"));

    await waitFor(() =>
      expect(mockNotification).toHaveBeenCalledWith(
        Haptics.NotificationFeedbackType.Error,
      ),
    );
    expect(Haptics.notificationAsync).not.toHaveBeenCalled();
  });
});

// P2-2026-09-23: the stream-end → message-refetch "pending assistant bubble"
// bridge was extracted into usePendingAssistantBridge, shared with
// ChatScreen (see usePendingAssistantBridge.test.ts for its own unit
// coverage). These tests prove RecipeChatScreen is actually WIRED to it,
// with its object (content + recipe) payload — a passing hook unit test
// alone doesn't prove that
// (docs/solutions/conventions/pure-utils-extraction-tests-dont-prove-wiring-2026-07-14.md).
describe("RecipeChatScreen — optimistic user message", () => {
  beforeEach(() => {
    mockRouteParams.value = { conversationId: 1 };
  });

  const streaming = (isStreaming: boolean) => {
    mockSendMessageState.value = {
      ...mockSendMessageState.value,
      isStreaming,
    };
  };

  it("shows the sent text while streaming, and drops it once the stream ends", async () => {
    const { rerender } = renderComponent(<RecipeChatScreen />);
    fireEvent.change(screen.getByLabelText("Recipe request"), {
      target: { value: "Something with leeks" },
    });
    fireEvent.click(screen.getByLabelText("Send message"));
    await waitFor(() => expect(mockSendMessage).toHaveBeenCalled());

    streaming(true);
    rerender(<RecipeChatScreen />);
    expect(screen.queryByText("Something with leeks")).not.toBeNull();

    streaming(false);
    rerender(<RecipeChatScreen />);
    expect(screen.queryByText("Something with leeks")).toBeNull();

    // Cleared, not just hidden: a later stream with no new send (the
    // message was never persisted) does not bring the old text back.
    streaming(true);
    rerender(<RecipeChatScreen />);
    expect(screen.queryByText("Something with leeks")).toBeNull();
  });
});

describe("RecipeChatScreen — pending assistant bubble (stream-end bridge)", () => {
  const seedUserMessage: ChatMessage = {
    id: 1,
    conversationId: 1,
    role: "user",
    content: "Give me a pasta recipe",
    metadata: null,
    createdAt: new Date().toISOString(),
  };

  beforeEach(() => {
    mockRouteParams.value = { conversationId: 1 };
    mockChatMessagesData.value = [seedUserMessage];
  });

  it("shows the streamed reply as a pending bubble once streaming ends, then clears it once the real message is fetched", () => {
    const { rerender } = renderComponent(<RecipeChatScreen />);

    mockSendMessageState.value = {
      streamingContent: "Here's a pasta recipe for you.",
      streamingRecipe: null,
      isStreaming: true,
      streamError: false,
      requestError: null,
    };
    rerender(<RecipeChatScreen />);

    // Stream ends — useSendMessage clears streamingContent/streamingRecipe
    // in the same render as isStreaming flipping false.
    mockSendMessageState.value = {
      streamingContent: "",
      streamingRecipe: null,
      isStreaming: false,
      streamError: false,
      requestError: null,
    };
    rerender(<RecipeChatScreen />);
    expect(screen.getByText("Here's a pasta recipe for you.")).toBeDefined();

    // The real assistant message lands in the next fetch — bubble clears.
    mockChatMessagesData.value = [
      seedUserMessage,
      {
        id: 2,
        conversationId: 1,
        role: "assistant",
        content: "Here's a pasta recipe for you.",
        metadata: null,
        createdAt: new Date().toISOString(),
      },
    ];
    rerender(<RecipeChatScreen />);
    // Same reasoning as ChatScreen's equivalent test: the persisted message
    // shares the streamed text, so a still-present bubble would duplicate it.
    expect(screen.getAllByText("Here's a pasta recipe for you.")).toHaveLength(
      1,
    );
  });

  // Parity with the pre-extraction screen: capture is gated on the RAW
  // content, and a bubble shows only if the captured (stripped) content or a
  // recipe is present. A stream that is only an opening ```json fence strips
  // to "" and must not leave an earlier fragment behind as a bubble.
  it("shows no pending bubble when the stream strips to empty and no recipe arrives", () => {
    const { rerender } = renderComponent(<RecipeChatScreen />);

    for (const streamingContent of ["STALE-FRAGMENT", "```json{"]) {
      mockSendMessageState.value = {
        streamingContent,
        streamingRecipe: null,
        isStreaming: true,
        streamError: false,
        requestError: null,
      };
      rerender(<RecipeChatScreen />);
    }

    mockSendMessageState.value = {
      streamingContent: "",
      streamingRecipe: null,
      isStreaming: false,
      streamError: false,
      requestError: null,
    };
    rerender(<RecipeChatScreen />);

    expect(screen.queryByText("STALE-FRAGMENT")).toBeNull();
  });

  it("never shows a pending bubble when the stream ends in error", () => {
    const { rerender } = renderComponent(<RecipeChatScreen />);

    mockSendMessageState.value = {
      streamingContent: "partial recipe text",
      streamingRecipe: null,
      isStreaming: true,
      streamError: false,
      requestError: null,
    };
    rerender(<RecipeChatScreen />);

    mockSendMessageState.value = {
      streamingContent: "",
      streamingRecipe: null,
      isStreaming: false,
      streamError: true,
      requestError: null,
    };
    rerender(<RecipeChatScreen />);

    expect(screen.queryByText("partial recipe text")).toBeNull();
    // Same L16 copy fix as ChatScreen's toast (P2-2026-09-23): no partial
    // content is ever shown here, so the inline error bubble must not imply
    // otherwise.
    expect(
      screen.getByText("Response interrupted. Try sending again."),
    ).toBeDefined();
    expect(screen.queryByText(/may be incomplete/i)).toBeNull();
  });
});

// P2-2026-09-25: assistant text (streaming footer + persisted messages) must
// render through MarkdownText, with the accessibilityLabel built from
// spokenMarkdown(), so no raw `![`, `](`, URL, `**` or list marker is ever
// shown or spoken. User and error bubbles are app-authored/user-typed text,
// not model output, and stay raw (ChatBubble parity, #1087).
describe("RecipeChatScreen — assistant markdown rendering", () => {
  const REPLY_WITH_MARKDOWN =
    "Here's your recipe!\n" +
    "![Recipe photo](https://example.com/photo.jpg)\n" +
    "Check the [full recipe](https://example.com/link) online.\n" +
    "This dish is **amazing**.\n" +
    "- Preheat the oven\n" +
    "- Mix the ingredients";

  // What spokenMarkdown() produces for the reply above: image line dropped
  // entirely, link collapsed to its text, bold markers stripped, bullet
  // markers stripped — hard-coded here (not computed by calling
  // spokenMarkdown in the test) so the test pins actual behavior.
  const REPLY_SPOKEN_CLEAN =
    "Here's your recipe!\n" +
    "Check the full recipe online.\n" +
    "This dish is amazing.\n" +
    "Preheat the oven\n" +
    "Mix the ingredients";

  beforeEach(() => {
    mockRouteParams.value = { conversationId: 1 };
  });

  it("renders a persisted assistant reply through MarkdownText — no raw image/link/bold/list syntax shown, and the spoken label matches", () => {
    mockChatMessagesData.value = [
      {
        id: 1,
        conversationId: 1,
        role: "assistant",
        content: REPLY_WITH_MARKDOWN,
        metadata: null,
        createdAt: new Date().toISOString(),
      },
    ];

    const { container } = renderComponent(<RecipeChatScreen />);

    // Clean visible pieces render.
    expect(screen.getByText("Here's your recipe!")).toBeDefined();
    expect(screen.getByText("Check the full recipe online.")).toBeDefined();
    // Bold text renders as its own segment (a full-string match would fail
    // once ** splits "This dish is amazing." into nested Text nodes).
    expect(screen.getByText("amazing")).toBeDefined();
    expect(screen.getByText("Preheat the oven")).toBeDefined();
    expect(screen.getByText("Mix the ingredients")).toBeDefined();

    // No raw markdown syntax anywhere in the rendered output.
    expect(container.textContent).not.toContain("![");
    expect(container.textContent).not.toContain("](");
    expect(container.textContent).not.toContain("http");
    expect(container.textContent).not.toContain("**");
    expect(container.textContent).not.toContain("- Preheat");
    expect(container.textContent).not.toContain("- Mix");

    // Spoken label matches what's on screen. Disable RTL's default
    // whitespace-collapsing normalizer — this label is genuinely multi-line
    // (spokenMarkdown joins with "\n"). The default collapses the node's
    // label to single spaces but leaves a string matcher untouched, so a
    // multi-line expected string could never match (measured: both label
    // tests fail without this).
    expect(
      screen.getByLabelText(`RecipeChef: ${REPLY_SPOKEN_CLEAN}`, {
        normalizer: (text) => text,
      }),
    ).toBeDefined();
  });

  it("renders the streaming footer's assistant reply through MarkdownText with a matching spoken label", () => {
    const { rerender, container } = renderComponent(<RecipeChatScreen />);

    mockSendMessageState.value = {
      streamingContent: REPLY_WITH_MARKDOWN,
      streamingRecipe: null,
      isStreaming: true,
      streamError: false,
      requestError: null,
    };
    rerender(<RecipeChatScreen />);

    expect(screen.getByText("Here's your recipe!")).toBeDefined();
    expect(screen.getByText("amazing")).toBeDefined();
    expect(container.textContent).not.toContain("![");
    expect(container.textContent).not.toContain("**");
    expect(
      screen.getByLabelText(`RecipeChef: ${REPLY_SPOKEN_CLEAN}`, {
        normalizer: (text) => text,
      }),
    ).toBeDefined();
  });

  it("keeps a user message's markdown raw — not run through MarkdownText", () => {
    mockChatMessagesData.value = [
      {
        id: 1,
        conversationId: 1,
        role: "user",
        content: "Try **x** ingredient instead",
        metadata: null,
        createdAt: new Date().toISOString(),
      },
    ];

    renderComponent(<RecipeChatScreen />);

    expect(screen.getByText("Try **x** ingredient instead")).toBeDefined();
    expect(
      screen.getByLabelText("You: Try **x** ingredient instead"),
    ).toBeDefined();
  });

  it("keeps an error bubble's text raw — not run through MarkdownText", () => {
    const { rerender } = renderComponent(<RecipeChatScreen />);

    mockSendMessageState.value = {
      streamingContent: "",
      streamingRecipe: null,
      isStreaming: false,
      streamError: false,
      requestError: "**Premium** required for this recipe",
    };
    rerender(<RecipeChatScreen />);

    expect(
      screen.getByText("**Premium** required for this recipe"),
    ).toBeDefined();
    expect(
      screen.getByLabelText("Error: **Premium** required for this recipe"),
    ).toBeDefined();
  });
});

// The server persists the recipe image at the TOP level of the message
// metadata (recipeChatMetadataSchema.imageUrl), not inside metadata.recipe —
// the recipe object arrives on the stream before its image does. A card
// rebuilt from the refetched message must read it from there, or the image
// the user just watched arrive vanishes on refetch.
describe("RecipeChatScreen — persisted recipe image", () => {
  const persistedRecipe = {
    title: "Test Recipe",
    description: "A tasty test recipe",
    difficulty: "easy",
    timeEstimate: "20 min",
    servings: 2,
    ingredients: [{ name: "chicken", quantity: "1", unit: "lb" }],
    instructions: ["Cook it"],
    dietTags: [],
  };

  function persistedMessage(imageUrl: string | null): ChatMessage {
    return {
      id: 10,
      conversationId: 1,
      role: "assistant",
      content: "Here's a recipe for you.",
      metadata: {
        metadataVersion: 1,
        recipe: persistedRecipe,
        allergenWarning: null,
        imageUrl,
      },
      createdAt: new Date().toISOString(),
    };
  }

  it("shows the image saved at metadata.imageUrl", () => {
    mockRouteParams.value = { conversationId: 1 };
    mockChatMessagesData.value = [
      persistedMessage("https://cdn.example.com/r.jpg"),
    ];

    const { container } = renderComponent(<RecipeChatScreen />);
    expect(container.querySelector("img")?.getAttribute("src")).toBe(
      "https://cdn.example.com/r.jpg",
    );
  });

  it("shows the no-image placeholder when the saved image is null", () => {
    mockRouteParams.value = { conversationId: 1 };
    mockChatMessagesData.value = [persistedMessage(null)];

    const { container } = renderComponent(<RecipeChatScreen />);
    expect(screen.getByText("image")).toBeTruthy();
    expect(container.querySelector("img")).toBeNull();
  });
});

describe("RecipeChatScreen — recipe finder", () => {
  const FLOW_OLD = "00000000-0000-4000-8000-000000000000";
  const FLOW_NEW = "11111111-1111-4111-8111-111111111111";
  const block = (flowId: string) => ({
    type: "recipe_results",
    source: "community",
    items: [
      {
        id: 12,
        source: "community",
        title: "Mediterranean Quinoa Salad",
        imageUrl: null,
        readyInMinutes: null,
        calories: 350,
      },
    ],
    actions: ["search_online", "generate", "none_of_these"],
    notice: null,
    flow: {
      flowId,
      stage: "results",
      request: "Mediterranean",
      query: { q: "mediterranean" },
      round: 0,
      shownIds: [],
    },
  });
  const finderMessage = (id: number, flowId: string): ChatMessage => ({
    id,
    conversationId: 11,
    role: "assistant",
    content:
      "Here are 1 community recipe:\n1. Mediterranean Quinoa Salad (350 cal)",
    metadata: { metadataVersion: 1, finder: block(flowId) },
    createdAt: new Date().toISOString(),
  });

  beforeEach(() => {
    mockRouteParams.value = { conversationId: 11 };
  });

  it("renders the shared finder component instead of the fallback text", () => {
    mockChatMessagesData.value = [finderMessage(2, FLOW_NEW)];
    renderComponent(<RecipeChatScreen />);
    expect(screen.getByText("From the community")).toBeDefined();
    expect(screen.queryByText(/Here are 1 community recipe/)).toBeNull();
  });

  it("a free user's Get ideas for you is locked and opens the upgrade modal", () => {
    mockCanSearchOnline.value = false;
    mockChatMessagesData.value = [finderMessage(2, FLOW_NEW)];
    renderComponent(<RecipeChatScreen />);

    expect(screen.queryByTestId("upgrade-modal")).toBeNull();
    fireEvent.click(
      screen.getByRole("button", {
        name: "Get ideas for you. Premium feature",
      }),
    );
    expect(screen.getByTestId("upgrade-modal")).toBeTruthy();
    expect(mockSendMessage).not.toHaveBeenCalled();
  });

  it("while the plan is unknown, premium buttons show no lock and a tap re-checks the plan", () => {
    mockCanSearchOnline.value = false;
    mockCanGenerate.value = false;
    mockPlanCheck.planUnknown = true;
    mockChatMessagesData.value = [finderMessage(2, FLOW_NEW)];
    renderComponent(<RecipeChatScreen />);

    expect(
      screen.queryByRole("button", {
        name: "Get ideas for you. Premium feature",
      }),
    ).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Get ideas for you" }));
    fireEvent.click(screen.getByRole("button", { name: "Generate" }));

    expect(mockPlanCheck.recheckPlan).toHaveBeenCalledTimes(2);
    expect(screen.queryByTestId("upgrade-modal")).toBeNull();
    expect(mockSendMessage).not.toHaveBeenCalled();
  });

  it("while the plan is unknown, a non-premium finder button still sends", () => {
    mockPlanCheck.planUnknown = true;
    mockChatMessagesData.value = [finderMessage(2, FLOW_NEW)];
    renderComponent(<RecipeChatScreen />);
    fireEvent.click(screen.getByRole("button", { name: "None of these" }));
    expect(mockPlanCheck.recheckPlan).not.toHaveBeenCalled();
    expect(mockSendMessage).toHaveBeenCalled();
  });

  it("a button tap sends its label with the finderAction", () => {
    mockChatMessagesData.value = [finderMessage(2, FLOW_NEW)];
    renderComponent(<RecipeChatScreen />);
    fireEvent.click(screen.getByRole("button", { name: "Generate" }));
    expect(mockSendMessage).toHaveBeenCalledWith("Generate", undefined, 11, {
      finderAction: { type: "generate", flowId: FLOW_NEW },
    });
  });

  it("only the latest finder message's buttons are active", () => {
    mockChatMessagesData.value = [
      finderMessage(2, FLOW_OLD),
      finderMessage(4, FLOW_NEW),
    ];
    renderComponent(<RecipeChatScreen />);
    const [older, newer] = screen.getAllByRole("button", { name: "Generate" });
    expect(older.getAttribute("aria-disabled")).toBe("true");
    expect(newer.getAttribute("aria-disabled")).toBe("false");
  });

  it("a row opens the recipe detail (viewing a result is not leaving the flow)", () => {
    mockChatMessagesData.value = [finderMessage(2, FLOW_NEW)];
    renderComponent(<RecipeChatScreen />);
    fireEvent.click(
      screen.getByRole("button", {
        name: "Mediterranean Quinoa Salad, 350 calories. Opens recipe.",
      }),
    );
    expect(mockNavigate).toHaveBeenCalledWith("FeaturedRecipeDetail", {
      recipeId: 12,
      recipeType: "community",
    });
  });

  it("the thinking bubble shows the finder's progress text", () => {
    mockChatMessagesData.value = [];
    mockSendMessageState.value = {
      ...mockSendMessageState.value,
      isStreaming: true,
      streamingStatus: "Searching community recipes…",
    };
    renderComponent(<RecipeChatScreen />);
    expect(screen.getByText("Searching community recipes…")).toBeDefined();
  });

  // The thinking bubble's live region covers Android; VoiceOver needs the
  // imperative announce, and Android must not hear it twice.
  it.each([
    ["ios", 1],
    ["android", 0],
  ] as const)(
    "announces the progress text imperatively on %s %i time(s)",
    (os, times) => {
      const originalOS = RN.Platform.OS;
      RN.Platform.OS = os;
      const spy = vi.spyOn(RN.AccessibilityInfo, "announceForAccessibility");
      try {
        mockChatMessagesData.value = [];
        mockSendMessageState.value = {
          ...mockSendMessageState.value,
          isStreaming: true,
          streamingStatus: "Searching community recipes…",
        };
        renderComponent(<RecipeChatScreen />);
        expect(
          spy.mock.calls.filter(
            ([msg]) => msg === "Searching community recipes…",
          ),
        ).toHaveLength(times);
      } finally {
        spy.mockRestore();
        RN.Platform.OS = originalOS;
      }
    },
  );

  // The streamed list first shows in the pending bubble, then remounts as the
  // persisted row when the refetch lands. VoiceOver hears "Found N" once, and
  // never in the same commit as the bridge's "Recipe response received" (two
  // imperative announces in one commit can drop one on iOS).
  it("announces a streamed finder list once across the pending → persisted swap", () => {
    // Its own flow: a finder list is announced once per app session, and the
    // tests above already showed FLOW_NEW live.
    const FLOW_SWAP = "22222222-2222-4222-8222-222222222222";
    const spy = vi.spyOn(RN.AccessibilityInfo, "announceForAccessibility");
    const found = () =>
      spy.mock.calls.filter(([msg]) => /^Found /.test(msg)).length;
    try {
      const userMessage: ChatMessage = {
        id: 1,
        conversationId: 11,
        role: "user",
        content: "Mediterranean",
        metadata: null,
        createdAt: new Date().toISOString(),
      };
      mockChatMessagesData.value = [userMessage];
      const { rerender } = renderComponent(<RecipeChatScreen />);

      mockSendMessageState.value = {
        ...mockSendMessageState.value,
        streamingContent: "Here are 1 community recipe:",
        streamingFinder: block(FLOW_SWAP),
        isStreaming: true,
      };
      rerender(<RecipeChatScreen />);

      // Stream ends: the bridge shows the pending bubble and announces.
      mockSendMessageState.value = {
        ...mockSendMessageState.value,
        streamingContent: "",
        streamingFinder: null,
        isStreaming: false,
      };
      rerender(<RecipeChatScreen />);
      expect(screen.getByText("From the community")).toBeDefined();
      expect(spy).toHaveBeenCalledWith("Recipe response received");
      expect(found()).toBe(0);

      // The refetch lands: the persisted row replaces the pending bubble.
      mockChatMessagesData.value = [userMessage, finderMessage(2, FLOW_SWAP)];
      rerender(<RecipeChatScreen />);
      expect(screen.getAllByText("From the community")).toHaveLength(1);
      expect(found()).toBe(1);
    } finally {
      spy.mockRestore();
    }
  });

  // useSendMessage is mocked here, so this covers only the screen half; the
  // hook half (content published before the stream state clears) is owned by
  // useChat.test.ts.
  it("the pending bubble shows a streamed offer's question text without the reply hint", () => {
    const userMessage: ChatMessage = {
      id: 1,
      conversationId: 11,
      role: "user",
      content: "spaghetti",
      metadata: null,
      createdAt: new Date().toISOString(),
    };
    mockChatMessagesData.value = [userMessage];
    const { rerender } = renderComponent(<RecipeChatScreen />);
    const offerBlock = {
      type: "recipe_offer",
      flow: {
        flowId: FLOW_NEW,
        stage: "offer",
        request: "spaghetti",
        query: { q: "spaghetti" },
        round: 0,
        shownIds: [],
        dish: "Spaghetti",
        details: { ingredients: [], fromConversation: false },
      },
    };
    mockSendMessageState.value = {
      ...mockSendMessageState.value,
      streamingContent:
        'Want me to make spaghetti?\n\nReply "yes", "search", or "no".',
      streamingFinder: offerBlock,
      isStreaming: true,
    };
    rerender(<RecipeChatScreen />);
    mockSendMessageState.value = {
      ...mockSendMessageState.value,
      streamingContent: "",
      streamingFinder: null,
      isStreaming: false,
    };
    rerender(<RecipeChatScreen />);
    expect(screen.getByText("Want me to make spaghetti?")).toBeDefined();
  });

  // The onload-only delivery path: the offer arrives and is cleared in one
  // batch, so no render ever carries it while streaming. The bridge must
  // read the hook's snapshot at the stream end instead.
  it("the pending bubble shows an offer that no streaming render ever carried", () => {
    const userMessage: ChatMessage = {
      id: 1,
      conversationId: 11,
      role: "user",
      content: "spaghetti",
      metadata: null,
      createdAt: new Date().toISOString(),
    };
    mockChatMessagesData.value = [userMessage];
    const { rerender } = renderComponent(<RecipeChatScreen />);
    mockSendMessageState.value = {
      ...mockSendMessageState.value,
      isStreaming: true,
    };
    rerender(<RecipeChatScreen />);
    mockStreamSnapshot.value = {
      content: 'Want me to make spaghetti?\n\nReply "yes", "search", or "no".',
      recipe: null,
      finder: {
        type: "recipe_offer",
        flow: {
          flowId: FLOW_NEW,
          stage: "offer",
          request: "spaghetti",
          query: { q: "spaghetti" },
          round: 0,
          shownIds: [],
          dish: "Spaghetti",
          details: { ingredients: [], fromConversation: false },
        },
      },
    };
    mockSendMessageState.value = {
      ...mockSendMessageState.value,
      isStreaming: false,
    };
    rerender(<RecipeChatScreen />);
    expect(screen.getByText("Want me to make spaghetti?")).toBeDefined();
    expect(screen.getByRole("button", { name: "Yes" })).toBeDefined();
  });

  it("buttons are inactive while a reply is streaming", () => {
    mockChatMessagesData.value = [finderMessage(2, FLOW_NEW)];
    mockSendMessageState.value = {
      ...mockSendMessageState.value,
      isStreaming: true,
    };
    renderComponent(<RecipeChatScreen />);
    expect(
      screen
        .getByRole("button", { name: "Generate" })
        .getAttribute("aria-disabled"),
    ).toBe("true");
  });

  // Idea cards ("Make this mine") — the same handler CoachChat has; see
  // CoachChat.branches.test.tsx → "idea cards" for the toast-copy matrix.
  describe("idea cards (Make this mine)", () => {
    const idea = (id: number, title: string) => ({
      id,
      source: "inspired",
      title,
      imageUrl: null,
      readyInMinutes: 25,
      calories: null,
    });
    const ideasMessage = (
      id: number,
      flowId: string,
      items: ReturnType<typeof idea>[],
    ): ChatMessage => ({
      ...finderMessage(id, flowId),
      content: "Here are ideas for you:",
      metadata: {
        metadataVersion: 1,
        finder: { ...block(flowId), source: "inspired", items },
      },
    });
    const makeButton = (title: string) =>
      screen.getByRole("button", { name: `Make ${title} mine` });

    beforeEach(() => {
      // clearAllMocks keeps implementations — a rejected value from one test
      // would otherwise leak into the next.
      mockMakeMutateAsync.mockReset();
    });

    it("makes the recipe, then opens it as a community recipe", async () => {
      mockMakeMutateAsync.mockResolvedValue({ recipeId: 901 });
      mockChatMessagesData.value = [
        ideasMessage(2, FLOW_NEW, [idea(44, "Smoky Chickpea Tacos")]),
      ];
      renderComponent(<RecipeChatScreen />);

      fireEvent.click(makeButton("Smoky Chickpea Tacos"));

      expect(mockMakeMutateAsync).toHaveBeenCalledWith(44);
      await waitFor(() =>
        expect(mockNavigate).toHaveBeenCalledWith("FeaturedRecipeDetail", {
          recipeId: 901,
          recipeType: "community",
        }),
      );
      // The card is free again once the make settles.
      await waitFor(() =>
        expect(
          makeButton("Smoky Chickpea Tacos").getAttribute("aria-disabled"),
        ).toBe("false"),
      );
    });

    it("ignores two Make this mine taps landing in the same frame", () => {
      mockMakeMutateAsync.mockReturnValue(new Promise(() => {}));
      mockChatMessagesData.value = [
        ideasMessage(2, FLOW_NEW, [
          idea(44, "Smoky Chickpea Tacos"),
          idea(45, "Lemon Orzo"),
        ]),
      ];
      renderComponent(<RecipeChatScreen />);

      // Both taps run before React re-renders the rows disabled, so only the
      // ref guard in the handler can stop the second one.
      const first = makeButton("Smoky Chickpea Tacos");
      const second = makeButton("Lemon Orzo");
      act(() => {
        fireEvent.click(first);
        fireEvent.click(second);
      });

      expect(mockMakeMutateAsync).toHaveBeenCalledTimes(1);
      expect(mockMakeMutateAsync).toHaveBeenCalledWith(44);
    });

    it("a 410 toasts the expired copy and disables only that list's idea buttons", async () => {
      mockMakeMutateAsync.mockRejectedValue(
        new ApiError("410: expired", "SUGGESTION_EXPIRED", 410),
      );
      // Two finder lists from two flows: the 410 must expire the tapped list
      // and leave the other one's ideas tappable.
      mockChatMessagesData.value = [
        ideasMessage(2, FLOW_OLD, [idea(31, "Lemon Orzo")]),
        ideasMessage(4, FLOW_NEW, [idea(44, "Smoky Chickpea Tacos")]),
      ];
      renderComponent(<RecipeChatScreen />);

      fireEvent.click(makeButton("Smoky Chickpea Tacos"));

      await waitFor(() =>
        expect(mockToastError).toHaveBeenCalledWith(
          "These ideas expired — search again.",
        ),
      );
      // The other list re-enables once the make settles — so the tapped
      // list's button below is held by the expired flag, not by "making".
      await waitFor(() =>
        expect(makeButton("Lemon Orzo").getAttribute("aria-disabled")).toBe(
          "false",
        ),
      );
      expect(
        makeButton("Smoky Chickpea Tacos").getAttribute("aria-disabled"),
      ).toBe("true");
      // A disabled button does not fire — the expired list stays inert.
      fireEvent.click(makeButton("Smoky Chickpea Tacos"));
      expect(mockMakeMutateAsync).toHaveBeenCalledTimes(1);
      expect(mockNavigate).not.toHaveBeenCalled();
    });
  });
});

// --- Voice input on the composer -------------------------------------------
// useSpeechToText is mocked with a mutable state object so a test can play
// the recognizer's side: tap the mic (startListening), then push transcript
// updates and re-render. Voice APPENDS to what was typed and never sends.
const { mockSpeech, mockStartListening, mockStopListening } = vi.hoisted(
  () => ({
    mockSpeech: {
      value: {
        isListening: false,
        transcript: "",
        isFinal: false,
        volume: 0,
        error: null as string | null,
      },
    },
    mockStartListening: vi.fn(),
    mockStopListening: vi.fn(),
  }),
);

vi.mock("@/hooks/useSpeechToText", () => ({
  useSpeechToText: () => ({
    ...mockSpeech.value,
    startListening: mockStartListening,
    stopListening: mockStopListening,
  }),
}));

describe("RecipeChatScreen — voice input", () => {
  beforeEach(() => {
    mockSpeech.value = {
      isListening: false,
      transcript: "",
      isFinal: false,
      volume: 0,
      error: null,
    };
  });

  it("appends the dictation to the typed text and does not send", () => {
    const { rerender } = renderComponent(<RecipeChatScreen />);
    fireEvent.change(screen.getByLabelText("Recipe request"), {
      target: { value: "a pasta dish" },
    });
    fireEvent.click(screen.getByLabelText("Start voice input"));
    expect(mockStartListening).toHaveBeenCalledOnce();

    mockSpeech.value = {
      ...mockSpeech.value,
      isListening: true,
      transcript: "with garlic",
    };
    rerender(<RecipeChatScreen />);

    expect(
      (screen.getByLabelText("Recipe request") as HTMLInputElement).value,
    ).toBe("a pasta dish with garlic");
    expect(mockSendMessage).not.toHaveBeenCalled();
  });

  it("shows a speech error as a toast and leaves the typed text alone", () => {
    const { rerender } = renderComponent(<RecipeChatScreen />);
    fireEvent.change(screen.getByLabelText("Recipe request"), {
      target: { value: "keep me" },
    });
    // The mic reports only its own capture's error.
    fireEvent.click(screen.getByLabelText("Start voice input"));
    mockSpeech.value = {
      ...mockSpeech.value,
      error: "No speech detected. Please try again.",
    };
    rerender(<RecipeChatScreen />);

    expect(mockToastError).toHaveBeenCalledWith(
      "No speech detected. Please try again.",
    );
    expect(
      (screen.getByLabelText("Recipe request") as HTMLInputElement).value,
    ).toBe("keep me");
  });

  it("disables the mic while a reply is streaming", () => {
    mockSendMessageState.value = {
      ...mockSendMessageState.value,
      isStreaming: true,
    };
    renderComponent(<RecipeChatScreen />);
    expect(
      (screen.getByLabelText("Start voice input") as HTMLButtonElement)
        .disabled,
    ).toBe(true);
  });
});

describe("RecipeChatScreen — voice ownership", () => {
  beforeEach(() => {
    mockSpeech.value = {
      isListening: false,
      transcript: "",
      isFinal: false,
      volume: 0,
      error: null,
    };
  });

  it("does not write a transcript that arrives after the session ended", () => {
    const { rerender } = renderComponent(<RecipeChatScreen />);
    const input = screen.getByLabelText("Recipe request") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "a pasta dish" } });
    fireEvent.click(screen.getByLabelText("Start voice input"));

    mockSpeech.value = {
      ...mockSpeech.value,
      isListening: true,
      transcript: "with garlic",
    };
    rerender(<RecipeChatScreen />);
    expect(input.value).toBe("a pasta dish with garlic");

    // The session times out on its own...
    mockSpeech.value = { ...mockSpeech.value, isListening: false };
    rerender(<RecipeChatScreen />);
    // ...then the shared recognizer is used by another field.
    mockSpeech.value = {
      ...mockSpeech.value,
      isListening: true,
      transcript: "stray words",
    };
    rerender(<RecipeChatScreen />);
    expect(input.value).toBe("a pasta dish with garlic");
  });
});
