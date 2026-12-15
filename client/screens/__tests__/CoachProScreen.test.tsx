// @vitest-environment jsdom
import * as RN from "react-native";
import React from "react";
import { Colors } from "@/constants/theme";
import { screen, fireEvent, act, within } from "@testing-library/react";
import { renderComponent } from "../../../test/utils/render-component";
import { REFRESH_ON_FOCUS_SETTLE_MS } from "@/hooks/useRefreshOnFocus";
import CoachProScreen from "../CoachProScreen";
import { expectRealBox } from "./helpers/touch-target-capture";

vi.mock("react-native", async (importOriginal) => {
  const { withCapturedPressable } = await import(
    "./helpers/touch-target-capture"
  );
  return withCapturedPressable(
    await importOriginal<typeof import("react-native")>(),
  );
});

// Shared with mockSetParams inside the hoisted block below.
const routeStateRef = vi.hoisted(() => ({
  params: {} as { selectedConversationId?: number; initialMessage?: string },
}));

const {
  mockAcknowledge,
  mockAcknowledgeType,
  mockUsePremiumFeature,
  mockRefetchConversations,
  focusEffectCb,
  mockAddListener,
  premiumContextState,
  conversationsState,
  mockCreateConversation,
  routeState,
  keyboardState,
  mockNavigate,
  briefState,
  savesState,
  focusEffectCbs,
  mockSetParams,
  mockViewCoachConversation,
  mockLeaveConversation,
} = vi.hoisted(() => ({
  mockAcknowledge: vi.fn(),
  mockAcknowledgeType: vi.fn(),
  mockUsePremiumFeature: vi.fn(),
  // Hoisted so it stays referentially stable across renders, matching the
  // real useChatConversations().refetch (see the referential-equality-test-
  // mocks-must-match-hook-stability-profile solution doc).
  mockRefetchConversations: vi.fn(),
  // Captures the latest callback CoachProScreen's useRefreshOnFocus passes to
  // useFocusEffect, so tests can simulate a refocus by invoking it directly.
  focusEffectCb: { current: null as (() => void) | null },
  // Every callback any useFocusEffect was given, in call order (the screen
  // has two: viewing the open conversation, and refresh-on-focus).
  focusEffectCbs: [] as (() => void | (() => void))[],
  // Like the real one, it clears the params it is given (a param read and
  // cleared once must be gone on the next render).
  mockSetParams: vi.fn((patch: Record<string, unknown>) => {
    const next: Record<string, unknown> = { ...routeStateRef.params, ...patch };
    for (const key of Object.keys(next)) {
      if (next[key] === undefined) delete next[key];
    }
    routeStateRef.params = next;
  }),
  mockViewCoachConversation: vi.fn(),
  mockLeaveConversation: vi.fn(),
  // Stable, like the real navigation object; records "blur" listeners.
  mockAddListener: vi.fn((_event: string, _cb: () => void) => () => {}),
  premiumContextState: { isPremiumResolved: true },
  // Mutable conversation list for useChatConversations — defaults to empty
  // (the original harness); the New-thread tests seed an existing thread.
  conversationsState: {
    data: [] as { id: number; title: string; isPinned: boolean }[],
  },
  mockCreateConversation: vi.fn(),
  routeState: routeStateRef,
  keyboardState: { visible: false },
  mockNavigate: vi.fn(),
  savesState: {
    saves: [] as { id: number; type: string; content: string; label: null }[],
    checkForSaves: vi.fn(),
    confirm: vi.fn(),
    undo: vi.fn(),
  },
  briefState: {
    hasPending: false,
    lastSeen: "2026-11-08" as string | null | undefined,
    markSeen: vi.fn(),
    useCoachBrief: vi.fn(),
  },
}));

const TODAY = "2026-11-08";
vi.mock(
  "@/components/coach/opening-brief-decision",
  async (importOriginal) => ({
    ...(await importOriginal<Record<string, unknown>>()),
    localDateString: () => TODAY,
  }),
);

vi.mock("@/hooks/usePendingReminders", () => ({
  usePendingReminders: () => ({ hasPending: briefState.hasPending }),
}));

vi.mock("@/lib/coach-brief-seen", () => ({
  getCachedLastBriefSeenDate: () => briefState.lastSeen,
  markBriefSeen: briefState.markSeen,
}));

vi.mock("@/hooks/useNotebookSaves", () => ({
  useNotebookSaves: () => savesState,
}));

vi.mock("@/hooks/useCoachBrief", () => ({
  useCoachBrief: briefState.useCoachBrief,
}));

vi.mock("@/hooks/useKeyboardVisible", () => ({
  useKeyboardVisible: () => keyboardState.visible,
}));

vi.mock("@react-navigation/native", () => ({
  useNavigation: () => ({
    navigate: mockNavigate,
    setParams: mockSetParams,
    addListener: mockAddListener,
  }),
  useRoute: () => ({ params: routeState.params }),
  useFocusEffect: (cb: () => void) => {
    focusEffectCbs.push(cb);
    focusEffectCb.current = cb;
  },
}));

vi.mock("@/hooks/useCoachUnreadReplies", () => ({
  viewCoachConversation: mockViewCoachConversation,
}));

// Non-zero so the input bar's tab-bar padding is distinguishable from its own.
vi.mock("@react-navigation/bottom-tabs", () => ({
  useBottomTabBarHeight: () => 83,
}));

vi.mock("@/context/PremiumContext", () => ({
  usePremiumContext: () => premiumContextState,
}));

vi.mock("@/hooks/usePremiumFeatures", () => ({
  usePremiumFeature: mockUsePremiumFeature,
}));

const mockDeleteConversation = vi.hoisted(() => vi.fn());
const mockDeleteOptions = vi.hoisted(() => vi.fn());
vi.mock("@/hooks/useChat", () => ({
  useCreateConversation: () => ({ mutateAsync: mockCreateConversation }),
  useDeleteConversation: (options?: unknown) => {
    mockDeleteOptions(options);
    return { mutate: mockDeleteConversation };
  },
  useChatConversations: () => ({
    data: conversationsState.data,
    isError: false,
    refetch: mockRefetchConversations,
  }),
}));

vi.mock("@/hooks/useNotebook", () => ({
  useNotebookEntries: () => ({ data: [], isLoading: false }),
}));

vi.mock("@/hooks/useNotebookNotifications", () => ({
  useNotebookNotifications: () => ({
    cancelStaleReminders: vi.fn().mockResolvedValue(undefined),
  }),
}));

vi.mock("@/hooks/useCoachWarmUp", () => ({
  useCoachWarmUp: () => ({
    sendWarmUp: vi.fn(),
    sendTextWarmUp: vi.fn(),
    getWarmUpId: () => null,
    reset: vi.fn(),
  }),
}));

vi.mock("@/hooks/useAcknowledgeReminders", () => ({
  useAcknowledgeReminders: () => ({
    acknowledge: mockAcknowledge,
    acknowledgeType: mockAcknowledgeType,
  }),
}));

// Thin CoachChat double — isolates CoachProScreen's onMessageSent wiring from
// CoachChat's own internals (already covered by CoachChat.test.tsx). Renders
// the isCoachPro prop so the gate tests can observe the downgrade plumbing.
const insetsState = vi.hoisted(() => ({ top: 0 }));
vi.mock("react-native-safe-area-context", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useSafeAreaInsets: () => ({
    top: insetsState.top,
    bottom: 0,
    left: 0,
    right: 0,
  }),
}));

vi.mock("@/components/coach/CoachChat", () => ({
  default: ({
    onMessageSent,
    isCoachPro,
    conversationId,
    onCreateConversation,
    inputBarStyle,
    keyboardVerticalOffset,
    openingBrief,
    onReminderHandled,
    onReplyDone,
    onDismissReminder,
    onTurnBusyChange,
    initialMessage,
    onInitialMessageSent,
    onRefusedNewConversation,
  }: {
    onRefusedNewConversation?: (id: number) => void;
    initialMessage?: string | null;
    onInitialMessageSent?: () => void;
    onTurnBusyChange?: (busy: boolean) => void;
    onReplyDone?: () => void;
    onDismissReminder?: (t: string) => void;
    openingBrief?: { form: string; onShown?: () => void } | null;
    onReminderHandled?: () => void;
    onMessageSent?: () => void;
    isCoachPro?: boolean;
    conversationId?: number | null;
    onCreateConversation?: () => Promise<number>;
    inputBarStyle?: { paddingBottom?: number };
    keyboardVerticalOffset?: number;
  }) => (
    <>
      <button onClick={() => onMessageSent?.()}>mock-send</button>
      <button onClick={() => void onCreateConversation?.()}>mock-create</button>
      <button onClick={() => onRefusedNewConversation?.(42)}>
        mock-refused-new
      </button>
      <div>{`coach-pro:${String(isCoachPro)}`}</div>
      <div>{`conversation:${String(conversationId)}`}</div>
      <div>{`input-pad:${String(inputBarStyle?.paddingBottom)}`}</div>
      <div>{`kbd-offset:${String(keyboardVerticalOffset)}`}</div>
      <div>{`brief:${openingBrief ? openingBrief.form : "none"}`}</div>
      <div>{`initial:${String(initialMessage ?? null)}`}</div>
      <button onClick={() => onInitialMessageSent?.()}>
        mock-initial-sent
      </button>
      <button onClick={() => openingBrief?.onShown?.()}>
        mock-brief-shown
      </button>
      <button onClick={() => onReplyDone?.()}>mock-reply-done</button>
      <button onClick={() => onTurnBusyChange?.(true)}>mock-busy</button>
      <button onClick={() => onTurnBusyChange?.(false)}>mock-idle</button>
      <button onClick={() => onDismissReminder?.("meal-log")}>
        mock-dismiss
      </button>
      <button onClick={() => onReminderHandled?.()}>
        mock-reminder-handled
      </button>
    </>
  ),
}));

beforeEach(() => {
  vi.clearAllMocks();
  focusEffectCb.current = null;
  focusEffectCbs.length = 0;
  mockViewCoachConversation.mockImplementation(() => mockLeaveConversation);
  mockAcknowledge.mockResolvedValue(undefined);
  mockAcknowledgeType.mockResolvedValue(undefined);
  // Defaults preserve the original harness: Coach Pro user, premium resolved.
  premiumContextState.isPremiumResolved = true;
  conversationsState.data = [];
  routeState.params = {};
  keyboardState.visible = false;
  mockUsePremiumFeature.mockReturnValue(true);
  savesState.saves = [];
  briefState.hasPending = false;
  briefState.lastSeen = TODAY;
  briefState.useCoachBrief.mockReturnValue({
    brief: {
      greeting: "Good afternoon.",
      recap: "Nothing logged yet today.",
      stats: [],
      pointer: null,
      reminder: null,
      suggestions: [],
      text: "Good afternoon.\n\nNothing logged yet today.",
    },
  });
});

describe("CoachProScreen — reminder acknowledgment", () => {
  it("does not acknowledge reminders on mount", () => {
    renderComponent(<CoachProScreen />);
    expect(mockAcknowledge).not.toHaveBeenCalled();
  });

  it("acknowledges reminders once a message is sent", () => {
    renderComponent(<CoachProScreen />);
    fireEvent.click(screen.getByText("mock-send"));

    expect(mockAcknowledge).toHaveBeenCalledOnce();
  });

  it("does not acknowledge again on a second send in the same session", () => {
    renderComponent(<CoachProScreen />);
    const sendButton = screen.getByText("mock-send");

    fireEvent.click(sendButton);
    fireEvent.click(sendButton);

    expect(mockAcknowledge).toHaveBeenCalledOnce();
  });
});

describe("CoachProScreen — New thread", () => {
  const existingThread = { id: 7, title: "What should I eat", isPinned: false };

  it("opens the most recent thread on first load", () => {
    conversationsState.data = [existingThread];
    renderComponent(<CoachProScreen />);

    expect(screen.getByText("conversation:7")).toBeDefined();
  });

  it("tapping New leaves the previous thread and shows an empty draft", () => {
    conversationsState.data = [existingThread];
    renderComponent(<CoachProScreen />);
    expect(screen.getByText("conversation:7")).toBeDefined();

    fireEvent.click(screen.getByLabelText("Start a new coach conversation"));

    expect(screen.getByText("conversation:null")).toBeDefined();
    // The header names the draft, and the old thread no longer reads as
    // the open one in the menu.
    expect(screen.getByText("New chat")).toBeTruthy();
    openMenu();
    expect(
      screen
        .getByRole("button", {
          name: "Open coach conversation What should I eat",
        })
        .getAttribute("aria-selected"),
    ).not.toBe("true");
  });

  it("tapping New before the thread list loads does not re-select a thread when it arrives", () => {
    // No brief (its fetch failed): the draft keeps the thread chips.
    briefState.useCoachBrief.mockReturnValue({ brief: null });
    const { rerender } = renderComponent(<CoachProScreen />);
    fireEvent.click(screen.getByLabelText("Start a new coach conversation"));

    conversationsState.data = [existingThread];
    rerender(<CoachProScreen />);

    expect(screen.getByText("conversation:null")).toBeDefined();
  });

  it("the draft becomes the new conversation once its first message creates it", async () => {
    conversationsState.data = [existingThread];
    mockCreateConversation.mockResolvedValue({ id: 42 });
    renderComponent(<CoachProScreen />);
    fireEvent.click(screen.getByLabelText("Start a new coach conversation"));

    fireEvent.click(screen.getByText("mock-create"));

    expect(await screen.findByText("conversation:42")).toBeDefined();
  });

  // A first send refused at the daily limit (todo 2026-11-30): the empty
  // conversation it created is deleted and the screen is the draft again —
  // not the newest thread, which the auto-select would otherwise open.
  it("a refused first send deletes its new conversation and goes back to the draft", async () => {
    conversationsState.data = [existingThread];
    mockCreateConversation.mockResolvedValue({ id: 42 });
    renderComponent(<CoachProScreen />);
    fireEvent.click(screen.getByLabelText("Start a new coach conversation"));
    const draftBrief = screen.getByText(/^brief:/).textContent;
    expect(draftBrief).not.toBe("brief:none");
    fireEvent.click(screen.getByText("mock-create"));
    expect(await screen.findByText("conversation:42")).toBeDefined();

    fireEvent.click(screen.getByText("mock-refused-new"));

    expect(mockDeleteConversation).toHaveBeenCalledWith(42, expect.anything());
    // No one watches this delete, so a server hiccup is retried.
    expect(mockDeleteOptions).toHaveBeenCalledWith({ retryServerErrors: true });
    expect(screen.getByText("conversation:null")).toBeDefined();
    // The same draft, its brief back above it.
    expect(screen.getByText(/^brief:/).textContent).toBe(draftBrief);
  });

  it("a refused send for a conversation no longer open deletes it but stays put", async () => {
    conversationsState.data = [existingThread];
    renderComponent(<CoachProScreen />);
    expect(screen.getByText("conversation:7")).toBeDefined();

    fireEvent.click(screen.getByText("mock-refused-new"));

    expect(mockDeleteConversation).toHaveBeenCalledWith(42, expect.anything());
    expect(screen.getByText("conversation:7")).toBeDefined();
  });

  it("a thread picked from See all after New stays open, and New still empties it", () => {
    conversationsState.data = [existingThread];
    const { rerender } = renderComponent(<CoachProScreen />);
    fireEvent.click(screen.getByLabelText("Start a new coach conversation"));

    routeState.params = { selectedConversationId: 7 };
    rerender(<CoachProScreen />);
    expect(screen.getByText("conversation:7")).toBeDefined();

    routeState.params = {};
    rerender(<CoachProScreen />);
    fireEvent.click(screen.getByLabelText("Start a new coach conversation"));
    expect(screen.getByText("conversation:null")).toBeDefined();
  });

  it("picking an existing thread after New opens that thread", () => {
    // No brief: the draft keeps the thread chips to pick from.
    briefState.useCoachBrief.mockReturnValue({ brief: null });
    conversationsState.data = [existingThread];
    renderComponent(<CoachProScreen />);
    fireEvent.click(screen.getByLabelText("Start a new coach conversation"));

    fireEvent.click(
      screen.getByLabelText("Open coach conversation What should I eat"),
    );

    expect(screen.getByText("conversation:7")).toBeDefined();
  });
});

// Coach chat audit 2026-11-24 (M24): the chat is one mounted component, so a
// reply still streaming for thread A used to be drawn in thread B.
describe("CoachProScreen — no thread switch while a reply is on its way", () => {
  const first = { id: 7, title: "First thread", isPinned: false };
  const second = { id: 8, title: "Second thread", isPinned: false };

  it("keeps the open thread when another chip is tapped mid-reply, then lets it switch", () => {
    conversationsState.data = [first, second];
    renderComponent(<CoachProScreen />);
    expect(screen.getByText("conversation:7")).toBeDefined();

    fireEvent.click(screen.getByText("mock-busy"));
    const chip = screen.getByLabelText("Open coach conversation Second thread");
    expect(chip.getAttribute("aria-disabled")).toBe("true");
    // The open thread's own chip stays usable.
    expect(
      screen
        .getByLabelText("Open coach conversation First thread")
        .getAttribute("aria-disabled"),
    ).not.toBe("true");
    fireEvent.click(chip);
    expect(screen.getByText("conversation:7")).toBeDefined();

    fireEvent.click(screen.getByText("mock-idle"));
    fireEvent.click(
      screen.getByLabelText("Open coach conversation Second thread"),
    );
    expect(screen.getByText("conversation:8")).toBeDefined();
  });

  it("New does nothing mid-reply", () => {
    conversationsState.data = [first];
    renderComponent(<CoachProScreen />);
    fireEvent.click(screen.getByText("mock-busy"));

    fireEvent.click(screen.getByLabelText("Start a new coach conversation"));

    expect(screen.getByText("conversation:7")).toBeDefined();
  });

  it("a thread picked from See all mid-reply opens once the reply is done", () => {
    conversationsState.data = [first, second];
    const { rerender } = renderComponent(<CoachProScreen />);
    fireEvent.click(screen.getByText("mock-busy"));

    routeState.params = { selectedConversationId: 8 };
    rerender(<CoachProScreen />);
    expect(screen.getByText("conversation:7")).toBeDefined();

    fireEvent.click(screen.getByText("mock-idle"));
    expect(screen.getByText("conversation:8")).toBeDefined();
  });
});

// Coach chat audit 2026-11-24 (M25): deleting the open thread from See all
// left this screen pointing at it, and the next send failed.
describe("CoachProScreen — the open thread is deleted elsewhere", () => {
  const first = { id: 7, title: "First thread", isPinned: false };
  const second = { id: 8, title: "Second thread", isPinned: false };

  it("moves to the next thread when the open one leaves the list", () => {
    conversationsState.data = [first, second];
    const { rerender } = renderComponent(<CoachProScreen />);
    expect(screen.getByText("conversation:7")).toBeDefined();

    conversationsState.data = [second];
    rerender(<CoachProScreen />);

    expect(screen.getByText("conversation:8")).toBeDefined();
  });

  it("opens an empty draft when the last thread is deleted", () => {
    conversationsState.data = [first];
    const { rerender } = renderComponent(<CoachProScreen />);

    conversationsState.data = [];
    rerender(<CoachProScreen />);

    expect(screen.getByText("conversation:null")).toBeDefined();
  });

  it("keeps a conversation the list has not caught up with yet", async () => {
    conversationsState.data = [first];
    mockCreateConversation.mockResolvedValue({ id: 42 });
    renderComponent(<CoachProScreen />);
    fireEvent.click(screen.getByLabelText("Start a new coach conversation"));
    await act(async () => {
      fireEvent.click(screen.getByText("mock-create"));
    });

    // The new conversation is open although the list still lacks it.
    expect(screen.getByText("conversation:42")).toBeDefined();
  });
});

describe("CoachProScreen — premium gate (coachPro)", () => {
  // The screen has no redirect/paywall (the navigator is the access gate);
  // its own gate behavior is downgrading CoachChat.
  it("free tier with premium resolved: downgrades CoachChat", () => {
    mockUsePremiumFeature.mockReturnValue(false);
    renderComponent(<CoachProScreen />);
    expect(mockUsePremiumFeature).toHaveBeenCalledWith("coachPro");
    expect(screen.getByText("coach-pro:false")).toBeTruthy();
  });

  it("Coach Pro user: passes isCoachPro (non-vacuity control)", () => {
    renderComponent(<CoachProScreen />);
    expect(screen.getByText("coach-pro:true")).toBeTruthy();
  });

  // Owner ruling 2026-11-30 (one coach chat, decision 7): the Notebook stays
  // Coach Pro's. The Coach Pro side is covered by "saved to your notebook".
  it("free tier: no Notebook button, no save popup, no save checks", () => {
    mockUsePremiumFeature.mockReturnValue(false);
    savesState.saves = [
      { id: 4, type: "preference", content: "You avoid dairy", label: null },
    ];
    renderComponent(<CoachProScreen />);
    openMenu();
    // The menu is open (Reminders shows), and it has no Notebook row.
    expect(screen.getByRole("button", { name: "Reminders" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Notebook" })).toBeNull();
    expect(screen.queryByText("Saved to your notebook")).toBeNull();
    fireEvent.click(screen.getByText("mock-reply-done"));
    act(() => {
      focusEffectCb.current?.();
    });
    act(() => {
      focusEffectCb.current?.();
    });
    expect(savesState.checkForSaves).not.toHaveBeenCalled();
  });
});

describe("CoachProScreen — thread bar refetch on refocus", () => {
  // The thread bar (coachConversations) stays mounted across a tab
  // blur/refocus — a conversation whose reply finished after the user left
  // is marked stale (`refetchType: "none"`, #1060) and only shows up here
  // once this observer refetches. See P3-2026-09-24-mounted-chat-list-stays-
  // stale-after-abort.
  it("does not refetch on the initial focus, then refetches on a later one", () => {
    renderComponent(<CoachProScreen />);

    expect(focusEffectCb.current).toBeTypeOf("function");
    focusEffectCb.current?.(); // initial focus (mount) — skipped
    expect(mockRefetchConversations).not.toHaveBeenCalled();

    focusEffectCb.current?.(); // returning focus — triggers a refetch
    expect(mockRefetchConversations).toHaveBeenCalledTimes(1);
  });
  it("re-reads once more after the settle margin (opts in to the follow-up)", () => {
    // The refocus usually lands in the same transition as the Ask Coach
    // overlay's `refetchType: "none"` dismissal — before the server settles.
    vi.useFakeTimers();
    try {
      renderComponent(<CoachProScreen />);
      focusEffectCb.current?.(); // initial focus (mount) — skipped
      focusEffectCb.current?.(); // returning focus
      expect(mockRefetchConversations).toHaveBeenCalledTimes(1);

      vi.advanceTimersByTime(REFRESH_ON_FOCUS_SETTLE_MS);
      expect(mockRefetchConversations).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("CoachProScreen — typing makes room for the input", () => {
  it("keyboard down: the input clears the tab bar with a gap", () => {
    renderComponent(<CoachProScreen />);
    // 83 (tab bar) + 8 (Spacing.sm): the field never sits on the bar's edge.
    expect(screen.getByText("input-pad:91")).toBeTruthy();
  });

  it("keyboard up: the input drops the tab-bar padding", () => {
    keyboardState.visible = true;
    renderComponent(<CoachProScreen />);
    expect(screen.queryByText("input-pad:91")).toBeNull();
    expect(screen.getByText("input-pad:8")).toBeTruthy();
  });
  // The keyboard wrapper is measured from its parent, which starts below the
  // sheet's top space: without the offset the field stays under the keyboard
  // by that much. Same arithmetic on both platforms; Android 15+ draws edge to
  // edge and no longer resizes the window (seen on the Samsung, slice 4).
  it("iOS: the keyboard offset is the sheet's top space", () => {
    insetsState.top = 47;
    try {
      renderComponent(<CoachProScreen />);
      expect(screen.getByText("kbd-offset:47")).toBeTruthy();
    } finally {
      insetsState.top = 0;
    }
  });

  it("Android: the keyboard offset is the sheet's top space too", () => {
    const os = RN.Platform.OS;
    RN.Platform.OS = "android";
    insetsState.top = 47;
    try {
      renderComponent(<CoachProScreen />);
      expect(screen.getByText("kbd-offset:47")).toBeTruthy();
    } finally {
      RN.Platform.OS = os;
      insetsState.top = 0;
    }
  });
});

describe("CoachProScreen — opening brief", () => {
  const thread = { id: 4, title: "Earlier", isPinned: false };

  it("has no dashboard; the Notebook sits in the menu", () => {
    renderComponent(<CoachProScreen />);
    expect(screen.queryByRole("button", { name: /dashboard/i })).toBeNull();
    openMenu();
    fireEvent.click(screen.getByRole("button", { name: "Notebook" }));
    expect(mockNavigate).toHaveBeenCalledWith("NotebookScreen");
  });

  it("opens the last thread as before once today's brief was seen", () => {
    conversationsState.data = [thread];
    renderComponent(<CoachProScreen />);
    expect(screen.getByText("conversation:4")).toBeTruthy();
    expect(screen.getByText("brief:none")).toBeTruthy();
  });

  it("opens a fresh chat with the full brief on the first visit of the day", () => {
    conversationsState.data = [thread];
    briefState.lastSeen = "2026-11-07";
    renderComponent(<CoachProScreen />);
    expect(screen.getByText("conversation:null")).toBeTruthy();
    expect(screen.getByText("brief:full")).toBeTruthy();
    expect(briefState.useCoachBrief).toHaveBeenCalledWith("full", true);
  });

  it("opens a fresh chat with the full brief when a reminder is pending", () => {
    conversationsState.data = [thread];
    briefState.hasPending = true;
    renderComponent(<CoachProScreen />);
    expect(screen.getByText("conversation:null")).toBeTruthy();
    expect(screen.getByText("brief:full")).toBeTruthy();
  });

  it("a named conversation wins over the draft rule", () => {
    conversationsState.data = [thread];
    briefState.hasPending = true;
    routeState.params = { selectedConversationId: 4 };
    renderComponent(<CoachProScreen />);
    expect(screen.getByText("conversation:4")).toBeTruthy();
  });

  it("New after today's brief gives the short form", () => {
    conversationsState.data = [thread];
    renderComponent(<CoachProScreen />);
    fireEvent.click(
      screen.getByRole("button", { name: "Start a new coach conversation" }),
    );
    expect(screen.getByText("brief:short")).toBeTruthy();
  });

  it("marks today seen when the full brief shows, and keeps that draft's form", () => {
    briefState.lastSeen = null;
    renderComponent(<CoachProScreen />);
    fireEvent.click(screen.getByText("mock-brief-shown"));
    expect(briefState.markSeen).toHaveBeenCalledWith(TODAY);
    briefState.lastSeen = TODAY;
    fireEvent.click(screen.getByText("mock-send"));
    expect(screen.getByText("brief:full")).toBeTruthy();
  });

  it("clears reminders when the brief's reminder is handled without a send", () => {
    briefState.hasPending = true;
    renderComponent(<CoachProScreen />);
    fireEvent.click(screen.getByText("mock-reminder-handled"));
    expect(mockAcknowledge).toHaveBeenCalledTimes(1);
  });

  it("keeps the brief on screen while the first send creates the conversation", async () => {
    briefState.hasPending = true;
    mockCreateConversation.mockResolvedValue({ id: 55 });
    renderComponent(<CoachProScreen />);
    await act(async () => {
      fireEvent.click(screen.getByText("mock-create"));
    });
    expect(screen.getByText("conversation:55")).toBeTruthy();
    expect(screen.getByText("brief:full")).toBeTruthy();
  });

  it("shows no brief in a thread picked afterwards", async () => {
    conversationsState.data = [thread];
    briefState.hasPending = true;
    mockCreateConversation.mockResolvedValue({ id: 55 });
    renderComponent(<CoachProScreen />);
    await act(async () => {
      fireEvent.click(screen.getByText("mock-create"));
    });
    openMenu();
    fireEvent.click(
      screen.getByRole("button", { name: "Open coach conversation Earlier" }),
    );
    expect(screen.getByText("conversation:4")).toBeTruthy();
    expect(screen.getByText("brief:none")).toBeTruthy();
  });

  it("asks for no brief while a thread is open", () => {
    conversationsState.data = [thread];
    renderComponent(<CoachProScreen />);
    expect(briefState.useCoachBrief).toHaveBeenLastCalledWith("short", false);
  });
});

describe("CoachProScreen — saved to your notebook", () => {
  it("looks for new saves on open, when a reply finishes, and on a later refocus", () => {
    renderComponent(<CoachProScreen />);
    expect(savesState.checkForSaves).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByText("mock-reply-done"));
    expect(savesState.checkForSaves).toHaveBeenCalledTimes(2);
    // useRefreshOnFocus skips the initial focus; the next one refreshes.
    act(() => {
      focusEffectCb.current?.();
    });
    act(() => {
      focusEffectCb.current?.();
    });
    expect(savesState.checkForSaves).toHaveBeenCalledTimes(3);
  });

  it("shows the popup under the Notebook icon while saves are waiting", () => {
    savesState.saves = [
      { id: 4, type: "preference", content: "You avoid dairy", label: null },
    ];
    renderComponent(<CoachProScreen />);
    expect(screen.getByText("Saved to your notebook")).toBeTruthy();
    expect(screen.getByText("You avoid dairy")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(savesState.undo).toHaveBeenCalledTimes(1);
  });

  // WCAG 2.2.1: no auto-confirm timer; the user's next action keeps them.
  it("keeps the saves when the user sends the next message", () => {
    renderComponent(<CoachProScreen />);
    expect(savesState.confirm).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("mock-send"));
    expect(savesState.confirm).toHaveBeenCalledTimes(1);
  });

  it("keeps the saves when the user leaves the screen", () => {
    renderComponent(<CoachProScreen />);
    const blur = mockAddListener.mock.calls.findLast(([e]) => e === "blur");
    expect(blur).toBeDefined();
    act(() => blur![1]());
    expect(savesState.confirm).toHaveBeenCalledTimes(1);
  });
});

describe("CoachProScreen — brief Not today", () => {
  it("clears just that reminder type", () => {
    renderComponent(<CoachProScreen />);
    fireEvent.click(screen.getByText("mock-dismiss"));
    expect(mockAcknowledgeType).toHaveBeenCalledWith("meal-log");
    expect(mockAcknowledge).not.toHaveBeenCalled();
  });
});

// One coach chat, PR 2 (docs/superpowers/plans/2026-11-30-one-coach-chat.md).
describe("CoachProScreen — the conversation on screen (Coach replied)", () => {
  const thread = { id: 7, title: "What should I eat", isPinned: false };
  // The view callback is the useFocusEffect that is not refresh-on-focus
  // (focusEffectCb.current), the latest one given.
  const viewFocus = () =>
    focusEffectCbs.filter((cb) => cb !== focusEffectCb.current).at(-1);

  it("marks the open conversation viewed on focus and clears it on blur", () => {
    conversationsState.data = [thread];
    renderComponent(<CoachProScreen />);
    const focus = viewFocus();
    expect(focus).toBeTypeOf("function");
    let leave: void | (() => void) = undefined;
    act(() => {
      leave = focus!();
    });
    expect(mockViewCoachConversation).toHaveBeenLastCalledWith(
      expect.anything(),
      7,
    );
    expect(mockLeaveConversation).not.toHaveBeenCalled();
    act(() => (leave as unknown as () => void)());
    expect(mockLeaveConversation).toHaveBeenCalledTimes(1);
  });

  it("views nothing on a new draft", () => {
    renderComponent(<CoachProScreen />);
    act(() => {
      viewFocus()!();
    });
    expect(mockViewCoachConversation).toHaveBeenLastCalledWith(
      expect.anything(),
      null,
    );
  });
});

describe("CoachProScreen — an opening message (Weekly Report's Ask coach)", () => {
  const thread = { id: 7, title: "What should I eat", isPinned: false };

  it("starts a draft without the brief, hands the message over once and clears the param", () => {
    conversationsState.data = [thread];
    routeState.params = { initialMessage: "How was my week?" };
    const { rerender } = renderComponent(<CoachProScreen />);
    expect(screen.getByText("conversation:null")).toBeDefined();
    expect(screen.getByText("initial:How was my week?")).toBeDefined();
    expect(screen.getByText("brief:none")).toBeDefined();
    expect(mockSetParams).toHaveBeenCalledWith(
      expect.objectContaining({ initialMessage: undefined }),
    );
    expect(routeState.params.initialMessage).toBeUndefined();

    fireEvent.click(screen.getByText("mock-initial-sent"));
    expect(screen.getByText("initial:null")).toBeDefined();
    rerender(<CoachProScreen />);
    expect(screen.getByText("initial:null")).toBeDefined();
    // The draft stays a draft: the thread bar's auto-select did not win.
    expect(screen.getByText("conversation:null")).toBeDefined();
  });

  it("the draft it starts carries no brief to the server either", () => {
    routeState.params = { initialMessage: "How was my week?" };
    renderComponent(<CoachProScreen />);
    // Never fetched for this draft.
    expect(briefState.useCoachBrief).not.toHaveBeenLastCalledWith(
      expect.anything(),
      true,
    );
  });

  it("waits while a reply is on its way, then opens the draft", () => {
    conversationsState.data = [thread];
    const { rerender } = renderComponent(<CoachProScreen />);
    expect(screen.getByText("conversation:7")).toBeDefined();
    fireEvent.click(screen.getByText("mock-busy"));

    routeState.params = { initialMessage: "How was my week?" };
    rerender(<CoachProScreen />);
    expect(screen.getByText("conversation:7")).toBeDefined();
    expect(screen.getByText("initial:null")).toBeDefined();

    fireEvent.click(screen.getByText("mock-idle"));
    expect(screen.getByText("conversation:null")).toBeDefined();
    expect(screen.getByText("initial:How was my week?")).toBeDefined();
  });

  it("ignores a param that is not a string (a repeated query key)", () => {
    conversationsState.data = [thread];
    routeState.params = {
      initialMessage: ["a", "b"] as unknown as string,
    };
    renderComponent(<CoachProScreen />);
    expect(screen.getByText("initial:null")).toBeDefined();
    expect(screen.getByText("conversation:7")).toBeDefined();
  });
});

describe("CoachProScreen — a malformed conversation id", () => {
  const thread = { id: 7, title: "What should I eat", isPinned: false };

  it.each([0, -5, Number.NaN, 1.5])(
    "shows the not-found notice for %s and never sends a message that came with it",
    (badId) => {
      conversationsState.data = [thread];
      routeState.params = {
        selectedConversationId: badId,
        initialMessage: "How was my week?",
      };
      renderComponent(<CoachProScreen />);
      expect(screen.getByText("This chat couldn't be found.")).toBeDefined();
      expect(screen.queryByText(`conversation:${badId}`)).toBeNull();
      expect(screen.queryByText("initial:How was my week?")).toBeNull();
      expect(routeState.params).toEqual({});

      fireEvent.click(screen.getByRole("button", { name: "Start a new chat" }));
      expect(screen.queryByText("This chat couldn't be found.")).toBeNull();
      expect(screen.getByText("conversation:null")).toBeDefined();
      expect(screen.getByText("initial:null")).toBeDefined();
    },
  );

  it("marks no conversation viewed while the notice shows", () => {
    conversationsState.data = [thread];
    routeState.params = { selectedConversationId: 0 };
    renderComponent(<CoachProScreen />);
    const focus = focusEffectCbs
      .filter((cb) => cb !== focusEffectCb.current)
      .at(-1);
    act(() => {
      focus!();
    });
    expect(mockViewCoachConversation).toHaveBeenLastCalledWith(
      expect.anything(),
      null,
    );
  });
});

/** Opens the Coach menu from the header's menu button. */
function openMenu() {
  fireEvent.click(screen.getByRole("button", { name: "Open menu" }));
}

// Accessibility audit 2026-11-21: every header and menu control is a real
// 44pt box, not hitSlop around a smaller one.
describe("CoachProScreen — header and menu touch targets", () => {
  it.each([
    "Open menu",
    "Start a new coach conversation",
    "Open coach conversation What should I eat",
    "All conversations",
    "Search chats",
  ])("%s is a real 44pt box", (label) => {
    conversationsState.data = [
      { id: 7, title: "What should I eat", isPinned: false },
    ];
    renderComponent(<CoachProScreen />);
    expectRealBox(label);
  });
});

// Coach sheet plan 2026-12-15, slice 2: menu button left, new-chat pencil
// right, the open thread's name small in the middle. No "Coach" title, no
// thread chips, no Conversations icon.
describe("CoachProScreen — header", () => {
  it("names the open thread in the middle", () => {
    conversationsState.data = [
      { id: 7, title: "What should I eat", isPinned: false },
    ];
    renderComponent(<CoachProScreen />);
    const header = screen.getByTestId("coach-header");
    const title = within(header).getByText("What should I eat");
    expect(title.getAttribute("role")).toBe("header");
  });

  it("names a fresh chat 'New chat'", () => {
    briefState.lastSeen = "2000-01-01";
    renderComponent(<CoachProScreen />);
    expect(screen.getByText("conversation:null")).toBeDefined();
    expect(screen.getByText("New chat").getAttribute("role")).toBe("header");
  });

  it.each([
    ["Coach Pro", true],
    ["free", false],
  ])(
    "%s: the menu button and the pencil, nothing else, in the header",
    (_tier, pro) => {
      mockUsePremiumFeature.mockReturnValue(pro);
      conversationsState.data = [
        { id: 7, title: "What should I eat", isPinned: false },
      ];
      renderComponent(<CoachProScreen />);
      const header = screen.getByTestId("coach-header");
      const buttons = Array.from(
        header.querySelectorAll('[role="button"]'),
      ).map((b) => b.getAttribute("aria-label"));
      expect(buttons).toEqual(["Open menu", "Start a new coach conversation"]);
      expect(
        screen.queryByRole("button", { name: "Conversations" }),
      ).toBeNull();
      expect(screen.queryByText("Coach")).toBeNull();
    },
  );

  // Owner Batch 1 (2026-12-14): header icons are the text colour, so the
  // orange stays for the composer.
  it("draws the pencil in the text colour, not the link orange", () => {
    const { container } = renderComponent(<CoachProScreen />);
    const header = screen.getByTestId("coach-header");
    const icon = header.querySelector('[data-icon="edit"]');
    expect(icon?.getAttribute("color")).toBe(Colors.light.text);
    expect(container).toBeTruthy();
  });
});

describe("CoachProScreen — menu", () => {
  const threads = [
    { id: 7, title: "What should I eat", isPinned: false },
    { id: 8, title: "Sesame swaps", isPinned: true },
  ];

  it("is hidden from screen readers until the menu button opens it", () => {
    conversationsState.data = threads;
    renderComponent(<CoachProScreen />);
    expect(screen.queryByRole("button", { name: "Reminders" })).toBeNull();
    openMenu();
    expect(screen.getByRole("button", { name: "Reminders" })).toBeTruthy();
    // The chat behind it is hidden from screen readers while it is open.
    expect(
      screen.queryByRole("button", { name: "Start a new coach conversation" }),
    ).toBeNull();
  });

  it("lists pinned threads first, the open one selected", () => {
    conversationsState.data = threads;
    renderComponent(<CoachProScreen />);
    openMenu();
    const rows = screen
      .getAllByRole("button", { name: /Open coach conversation/ })
      .map((b) => b.getAttribute("aria-label"));
    expect(rows).toEqual([
      "Pinned. Open coach conversation Sesame swaps",
      "Open coach conversation What should I eat",
    ]);
    // The first load opens the first listed thread: the pinned one.
    expect(
      screen
        .getByRole("button", {
          name: "Pinned. Open coach conversation Sesame swaps",
        })
        .getAttribute("aria-selected"),
    ).toBe("true");
  });

  it("opens a picked thread and closes", () => {
    conversationsState.data = threads;
    renderComponent(<CoachProScreen />);
    openMenu();
    fireEvent.click(
      screen.getByRole("button", {
        name: "Open coach conversation What should I eat",
      }),
    );
    expect(screen.getByText("conversation:7")).toBeDefined();
    expect(screen.queryByRole("button", { name: "Reminders" })).toBeNull();
  });

  it.each([
    ["Search chats", ["AllConversations", { focusSearch: true }]],
    ["All conversations", ["AllConversations"]],
    ["Reminders", ["CoachReminders"]],
    ["Notebook", ["NotebookScreen"]],
  ] as const)("%s opens its screen and closes the menu", (name, call) => {
    renderComponent(<CoachProScreen />);
    openMenu();
    fireEvent.click(screen.getByRole("button", { name }));
    expect(mockNavigate).toHaveBeenCalledWith(...call);
    expect(screen.queryByRole("button", { name: "Reminders" })).toBeNull();
  });

  it("New chat in the menu starts a draft and closes", () => {
    conversationsState.data = threads;
    renderComponent(<CoachProScreen />);
    openMenu();
    fireEvent.click(screen.getByRole("button", { name: "New chat" }));
    expect(screen.getByText("conversation:null")).toBeDefined();
    expect(screen.queryByRole("button", { name: "Reminders" })).toBeNull();
  });

  it("closes when the Coach loses focus, so it is shut the next time", () => {
    renderComponent(<CoachProScreen />);
    openMenu();
    const blur = mockAddListener.mock.calls.findLast(([e]) => e === "blur");
    act(() => blur![1]());
    expect(screen.queryByRole("button", { name: "Reminders" })).toBeNull();
  });

  it("closes from a tap on the dimmed chat beside it", () => {
    renderComponent(<CoachProScreen />);
    openMenu();
    fireEvent.click(screen.getByTestId("coach-menu-scrim"));
    expect(screen.queryByRole("button", { name: "Reminders" })).toBeNull();
  });

  it("Android back closes the menu, and only while it is open", async () => {
    const RN = await import("react-native");
    const live: (() => boolean)[] = [];
    const spy = vi
      .spyOn(RN.BackHandler, "addEventListener")
      .mockImplementation((_e, cb) => {
        live.unshift(cb as () => boolean);
        return {
          remove: () => {
            live.splice(live.indexOf(cb as () => boolean), 1);
          },
        };
      });
    try {
      renderComponent(<CoachProScreen />);
      expect(live).toHaveLength(0);
      openMenu();
      expect(live).toHaveLength(1);
      let handled = false;
      act(() => {
        handled = live[0]();
      });
      expect(handled).toBe(true);
      expect(screen.queryByRole("button", { name: "Reminders" })).toBeNull();
      expect(live).toHaveLength(0);
    } finally {
      spy.mockRestore();
    }
  });

  it("puts the keyboard away when it opens", async () => {
    const RN = await import("react-native");
    const dismiss = vi.spyOn(RN.Keyboard, "dismiss");
    try {
      renderComponent(<CoachProScreen />);
      expect(dismiss).not.toHaveBeenCalled();
      openMenu();
      expect(dismiss).toHaveBeenCalledTimes(1);
    } finally {
      dismiss.mockRestore();
    }
  });

  // Focus returns to the menu button only when the user stays on the chat;
  // a screen opened from the menu keeps the screen reader's focus.
  it.each([
    [
      "a tap on the dimmed chat",
      1,
      () => screen.getByTestId("coach-menu-scrim"),
    ],
    ["Reminders", 0, () => screen.getByRole("button", { name: "Reminders" })],
  ] as const)(
    "after %s, moves focus to the menu button %i time(s)",
    async (_name, times, target) => {
      const RN = await import("react-native");
      const focus = vi.spyOn(RN.AccessibilityInfo, "setAccessibilityFocus");
      try {
        renderComponent(<CoachProScreen />);
        openMenu();
        fireEvent.click(target());
        expect(focus).toHaveBeenCalledTimes(times);
      } finally {
        focus.mockRestore();
      }
    },
  );

  it("shows a waiting reminder as a dot on Reminders", () => {
    briefState.hasPending = true;
    renderComponent(<CoachProScreen />);
    openMenu();
    expect(
      screen.getByRole("button", { name: "Reminders. Reminder waiting" }),
    ).toBeTruthy();
  });
});
