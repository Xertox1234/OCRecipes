// @vitest-environment jsdom
/**
 * Render-test harness for CoachChat — covers the daily-limit banner / upgrade
 * CTA wiring added by the 2026-05-16 unfinished-features audit (finding H1).
 *
 * Scope: this exercises CoachChat's *wiring* only — a DAILY_LIMIT_REACHED stream
 * error (code-driven, not message-prefix) flips `isAtDailyLimit`, which renders
 * the banner; the banner CTA opens UpgradeModal; a successful `onUpgrade` clears
 * the limit. It does not exercise real network, streaming, or IAP behavior
 * (UpgradeModal is mocked as a thin double).
 */
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, screen, fireEvent } from "@testing-library/react";
import * as RN from "react-native";
import { QueryClient } from "@tanstack/react-query";
import { renderComponent } from "../../../../test/utils/render-component";
import { setMicLive } from "@/lib/mic-live";
import CoachChat from "../CoachChat";
import { blockEntranceTotalMs } from "@/components/coach/blocks/block-entrance";
import type { CoachBlock } from "@shared/schemas/coach-blocks";

// Mutable container for the onError callback CoachChat passes to useCoachStream,
// so the test can trigger a 429 limit error after render. vi.hoisted is required
// because vi.mock factories are hoisted above imports.
const {
  coachStreamRef,
  messagesState,
  mockImpact,
  speechState,
  mockToastError,
  mockToastInfo,
  a11y,
  streamState,
} = vi.hoisted(() => ({
  a11y: { reducedMotion: false, screenReaderEnabled: false },
  streamState: { content: "", isStreaming: false },
  coachStreamRef: {
    onError: null as ((message: string, code?: string) => void) | null,
    onDone: null as ((fullText: string, blocks?: unknown[]) => void) | null,
  },
  messagesState: { data: [] as unknown[] },
  mockImpact: vi.fn(),
  speechState: { error: null as string | null, isListening: false },
  mockToastError: vi.fn(),
  mockToastInfo: vi.fn(),
}));

// The camera button's send path (picker, compression, upload); the real
// modules load Expo's native runtime.
// The args CoachChat last passed to the photo hook, so a test can drive its
// callbacks (onStart, onSettled) the way the real hook would.
const mockNavigate = vi.hoisted(() => vi.fn());
const photoSendFrom = vi.hoisted(() => vi.fn());
const photoHook = vi.hoisted(() => ({
  args: null as null | {
    onStart: (kind?: "photo" | "barcode") => void;
    ensureConversation: () => Promise<number | null>;
    openScanner?: () => void;
    onSettled: (
      conversationId: number,
      failure: {
        atDailyLimit: boolean;
        message: string | null;
        maybeSaved: boolean;
        storedNothing?: true;
      } | null,
      sentBrief: boolean,
    ) => void | Promise<void>;
  },
}));
vi.mock("@/hooks/useCoachPhotoSend", () => {
  // One object for every render: the real hook's callbacks are stable.
  const value = {
    openPhotoChooser: vi.fn(),
    sendFrom: photoSendFrom,
    isSendingPhoto: false,
    isPhotoBusy: () => false,
  };
  return {
    useCoachPhotoSend: (args: typeof photoHook.args) => {
      photoHook.args = args;
      return value;
    },
  };
});

vi.mock("@/hooks/useCoachStream", () => ({
  useCoachStream: (opts: {
    onError: (message: string, code?: string) => void;
    onDone: (fullText: string, blocks?: unknown[]) => void;
  }) => {
    coachStreamRef.onError = opts.onError;
    coachStreamRef.onDone = opts.onDone;
    return {
      startStream: vi.fn(),
      abortStream: vi.fn(),
      streamingContent: streamState.content,
      statusText: "",
      isStreaming: streamState.isStreaming,
      textStore: ((snap) => ({
        get: () => snap,
        subscribe: () => () => {},
        setContent: () => {},
        setStatus: () => {},
      }))({ content: streamState.content, status: "" }),
    };
  },
}));

// Thin UpgradeModal double — keeps the test focused on CoachChat's wiring
// (visible toggling + onUpgrade) instead of pulling in IAP / haptics / timers.
vi.mock("@/components/UpgradeModal", () => ({
  UpgradeModal: ({
    visible,
    onUpgrade,
    onClose,
  }: {
    visible: boolean;
    onUpgrade?: () => void;
    onClose: () => void;
  }) =>
    visible ? (
      <div data-testid="upgrade-modal">
        <button onClick={() => onUpgrade?.()}>mock-upgrade</button>
        <button onClick={onClose}>mock-close</button>
      </div>
    ) : null,
}));

vi.mock("@/hooks/useChat", () => ({
  useChatMessages: () => ({ data: messagesState.data }),
  useDeleteChatMessageForRetry: () => ({ mutateAsync: vi.fn() }),
  useSaveRecipeFromChat: () => ({ mutateAsync: vi.fn() }),
}));

vi.mock("@/hooks/useSpeechToText", () => ({
  useSpeechToText: () => ({
    isListening: speechState.isListening,
    transcript: "",
    isFinal: false,
    volume: -2,
    startListening: vi.fn(),
    stopListening: vi.fn(),
    cancelListening: vi.fn(),
    error: speechState.error,
  }),
}));

vi.mock("@/hooks/useTTS", () => ({
  useTTS: () => ({
    isSpeaking: false,
    speakingMessageId: null,
    speak: vi.fn(),
    stop: vi.fn(),
  }),
}));

vi.mock("@/hooks/usePremiumFeatures", () => ({
  usePremiumFeature: () => false,
}));
vi.mock("@/hooks/usePlanCheck", () => {
  // One object, like the real hook's memoised callback — a fresh function per
  // render would churn every useCallback that lists recheckPlan.
  const plan = { planUnknown: false, recheckPlan: () => {} };
  return { usePlanCheck: () => plan };
});

vi.mock("@react-navigation/native", () => ({
  useIsFocused: () => true,
  useNavigation: () => ({ navigate: mockNavigate }),
}));

// Thin stub to satisfy render; "Make this mine" is not under test here.
// One stable mutateAsync, like useMutation's, so callback identities hold.
const mockMakeSuggestion = vi.hoisted(() => ({ mutateAsync: vi.fn() }));
vi.mock("@/hooks/useInspiredSuggestions", () => ({
  useMakeSuggestion: () => mockMakeSuggestion,
}));

vi.mock("@/context/ToastContext", () => ({
  useToast: () => ({
    success: vi.fn(),
    error: mockToastError,
    info: mockToastInfo,
  }),
}));

vi.mock("@/hooks/useAccessibility", () => ({
  useAccessibility: () => a11y,
}));

vi.mock("@/hooks/useHaptics", () => ({
  useHaptics: () => ({
    impact: mockImpact,
    notification: vi.fn(),
    selection: vi.fn(),
  }),
}));

const warmUpHook = {
  sendWarmUp: vi.fn(),
  sendTextWarmUp: vi.fn(),
  getWarmUpId: () => null,
  reset: vi.fn(),
};

function renderCoachChat(
  overrides: {
    onMessageSent?: () => void;
    initialMessage?: string;
    isCoachPro?: boolean;
  } = {},
) {
  return renderComponent(
    <CoachChat
      conversationId={1}
      onCreateConversation={vi.fn().mockResolvedValue(1)}
      isCoachPro={false}
      warmUpHook={warmUpHook}
      {...overrides}
    />,
  );
}

/** Flip CoachChat into the daily-limit state via a DAILY_LIMIT_REACHED error. */
function triggerDailyLimit() {
  act(() => {
    coachStreamRef.onError?.("429: …", "DAILY_LIMIT_REACHED");
  });
}

describe("CoachChat — daily-limit banner / upgrade CTA", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    coachStreamRef.onError = null;
  });

  it("does not render the limit banner before a daily-limit error", () => {
    renderCoachChat();
    expect(screen.queryByText(/reached today.s coaching limit/i)).toBeNull();
    expect(
      screen.queryByRole("button", { name: /upgrade to coach pro/i }),
    ).toBeNull();
  });

  it("does not render the limit banner for a non-limit stream error", () => {
    renderCoachChat();
    act(() => {
      // No DAILY_LIMIT_REACHED code → must not flip the limit banner.
      coachStreamRef.onError?.("500: internal server error", "INTERNAL_ERROR");
    });

    expect(screen.queryByText(/reached today.s coaching limit/i)).toBeNull();
    expect(
      screen.queryByRole("button", { name: /upgrade to coach pro/i }),
    ).toBeNull();
  });

  it("renders the banner with a pressable CTA when isAtDailyLimit is true", () => {
    renderCoachChat();
    triggerDailyLimit();

    expect(screen.getByText(/reached today.s coaching limit/i)).toBeTruthy();
    const cta = screen.getByRole("button", {
      name: /upgrade to coach pro/i,
    });
    expect(cta).toBeTruthy();
    expect(cta.tagName.toLowerCase()).toBe("button");
  });

  it("opens UpgradeModal when the CTA is pressed", () => {
    renderCoachChat();
    triggerDailyLimit();

    expect(screen.queryByTestId("upgrade-modal")).toBeNull();

    fireEvent.click(
      screen.getByRole("button", { name: /upgrade to coach pro/i }),
    );

    expect(screen.getByTestId("upgrade-modal")).toBeTruthy();
  });

  it("clears the limit banner after a successful upgrade", () => {
    renderCoachChat();
    triggerDailyLimit();

    fireEvent.click(
      screen.getByRole("button", { name: /upgrade to coach pro/i }),
    );
    // Successful upgrade — UpgradeModal fires onUpgrade.
    fireEvent.click(screen.getByText("mock-upgrade"));

    expect(screen.queryByText(/reached today.s coaching limit/i)).toBeNull();
    expect(
      screen.queryByRole("button", { name: /upgrade to coach pro/i }),
    ).toBeNull();
  });

  it("keeps the limit banner when the modal is closed without upgrading", () => {
    renderCoachChat();
    triggerDailyLimit();

    fireEvent.click(
      screen.getByRole("button", { name: /upgrade to coach pro/i }),
    );
    // Dismiss without upgrading — UpgradeModal fires onClose only.
    fireEvent.click(screen.getByText("mock-close"));

    expect(screen.queryByTestId("upgrade-modal")).toBeNull();
    expect(screen.getByText(/reached today.s coaching limit/i)).toBeTruthy();
    expect(
      screen.getByRole("button", { name: /upgrade to coach pro/i }),
    ).toBeTruthy();
  });
});

/**
 * C1 (2026-06-03 full audit): the daily-limit banner already carries
 * accessibilityLiveRegion="assertive" (Android), so the imperative
 * announceForAccessibility must be gated to iOS — otherwise Android double-announces
 * (TYPE_ANNOUNCEMENT + live region). See docs/rules/accessibility.md.
 */
describe("CoachChat — daily-limit announce gating (C1)", () => {
  const originalPlatformOS = RN.Platform.OS;
  let announceSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.clearAllMocks();
    coachStreamRef.onError = null;
    announceSpy = vi.spyOn(RN.AccessibilityInfo, "announceForAccessibility");
  });

  afterEach(() => {
    RN.Platform.OS = originalPlatformOS;
    announceSpy.mockRestore();
  });

  it("announces the limit to VoiceOver on iOS", () => {
    RN.Platform.OS = "ios";
    renderCoachChat();
    triggerDailyLimit();

    expect(announceSpy).toHaveBeenCalledWith("Daily coaching limit reached");
  });

  it("does not announce on Android (the banner's live region handles it)", () => {
    RN.Platform.OS = "android";
    renderCoachChat();
    triggerDailyLimit();

    expect(announceSpy).not.toHaveBeenCalledWith(
      "Daily coaching limit reached",
    );
  });
});

describe("CoachChat — onMessageSent", () => {
  it("does not fire onMessageSent on mount", () => {
    const onMessageSent = vi.fn();
    renderCoachChat({ onMessageSent });

    expect(onMessageSent).not.toHaveBeenCalled();
  });

  it("fires onMessageSent once a send commits", () => {
    const onMessageSent = vi.fn();
    renderCoachChat({ onMessageSent });

    fireEvent.change(screen.getByRole("textbox"), {
      target: { value: "Hello coach" },
    });
    fireEvent.click(screen.getByLabelText("Send message"));

    expect(onMessageSent).toHaveBeenCalledOnce();
  });
});

describe("CoachChat — a finished reply's blocks", () => {
  const quickReplies = {
    type: "quick_replies",
    options: [{ label: "Yes please", message: "Yes, show me more" }],
  };

  beforeEach(() => {
    vi.clearAllMocks();
    messagesState.data = [];
  });
  afterEach(() => {
    messagesState.data = [];
  });

  // Positive control: before the saved message lands, the footer shows them.
  it("shows the streamed blocks once the reply finishes", () => {
    renderCoachChat();
    act(() => coachStreamRef.onDone?.("Here you go", [quickReplies]));

    expect(screen.getAllByLabelText("Yes please")).toHaveLength(1);
  });

  // The server saves the same blocks into the message's metadata, so once
  // the refetched message renders them the footer copy must go.
  it("shows them once after the saved message arrives", () => {
    const { rerender } = renderCoachChat();
    act(() => coachStreamRef.onDone?.("Here you go", [quickReplies]));

    messagesState.data = [
      {
        id: 7,
        role: "assistant",
        content: "Here you go",
        metadata: { blocks: [quickReplies] },
        createdAt: new Date().toISOString(),
      },
    ];
    act(() =>
      rerender(
        <CoachChat
          conversationId={1}
          onCreateConversation={vi.fn().mockResolvedValue(1)}
          isCoachPro={false}
          warmUpHook={warmUpHook}
        />,
      ),
    );

    expect(screen.getAllByLabelText("Yes please")).toHaveLength(1);
  });

  /** The refetch lands: the reply is saved with `blocks` in its metadata. */
  function deliverSavedReply(
    rerender: (ui: React.ReactElement) => void,
    blocks: unknown[] | null = [quickReplies],
  ) {
    messagesState.data = [
      {
        id: 7,
        role: "assistant",
        content: "Here you go",
        metadata: blocks ? { blocks } : null,
        createdAt: new Date().toISOString(),
      },
    ];
    act(() =>
      rerender(
        <CoachChat
          conversationId={1}
          onCreateConversation={vi.fn().mockResolvedValue(1)}
          isCoachPro={false}
          warmUpHook={warmUpHook}
        />,
      ),
    );
  }

  describe("hand-over from the live copy to the saved one", () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });
    afterEach(() => {
      vi.useRealTimers();
      a11y.reducedMotion = false;
    });

    // A fast refetch used to swap in the saved copy (which never animates)
    // before the live copy's entrance played, so the chips just appeared.
    // The saved reply holds back its blocks and Regenerate until the
    // entrance has had time to finish.
    it("keeps the live chips while their entrance plays", () => {
      const { rerender } = renderCoachChat();
      act(() => coachStreamRef.onDone?.("Here you go", [quickReplies]));
      deliverSavedReply(rerender);

      expect(screen.getAllByLabelText("Yes please")).toHaveLength(1);
      expect(screen.queryByLabelText("Regenerate response")).toBeNull();
      // Privacy audit G7: the report flag waits with them.
      expect(screen.queryByLabelText("Report this reply")).toBeNull();
    });

    it("swaps to the saved copy once the entrance is done", () => {
      const { rerender } = renderCoachChat();
      act(() => coachStreamRef.onDone?.("Here you go", [quickReplies]));
      deliverSavedReply(rerender);
      act(() => {
        vi.advanceTimersByTime(
          blockEntranceTotalMs([quickReplies as CoachBlock]),
        );
      });

      expect(screen.getAllByLabelText("Yes please")).toHaveLength(1);
      expect(screen.getByLabelText("Regenerate response")).toBeTruthy();
      // Privacy audit G7: the saved AI reply can be reported; the person's
      // own message cannot.
      expect(screen.getAllByLabelText("Report this reply")).toHaveLength(1);
    });

    // The chips arrive one after another, so a longer row holds the saved
    // copy back until its last chip has entered.
    it("holds the saved copy until the last chip has entered", () => {
      const longRow = {
        type: "quick_replies",
        options: ["Yes please", "Not now", "Tell me more"].map((label) => ({
          label,
          message: label,
        })),
      };
      const { rerender } = renderCoachChat();
      act(() => coachStreamRef.onDone?.("Here you go", [longRow]));
      deliverSavedReply(rerender, [longRow]);
      const total = blockEntranceTotalMs([longRow as CoachBlock]);

      act(() => {
        vi.advanceTimersByTime(
          blockEntranceTotalMs([quickReplies as CoachBlock]),
        );
      });
      expect(screen.queryByLabelText("Regenerate response")).toBeNull();

      act(() => {
        vi.advanceTimersByTime(total);
      });
      expect(screen.getByLabelText("Regenerate response")).toBeTruthy();
      expect(screen.getAllByLabelText("Tell me more")).toHaveLength(1);
    });

    // No entrance plays under Reduce Motion, so nothing is held.
    it("swaps at once under Reduce Motion", () => {
      a11y.reducedMotion = true;
      const { rerender } = renderCoachChat();
      act(() => coachStreamRef.onDone?.("Here you go", [quickReplies]));
      deliverSavedReply(rerender);

      expect(screen.getAllByLabelText("Yes please")).toHaveLength(1);
      expect(screen.getByLabelText("Regenerate response")).toBeTruthy();
    });

    // A saved reply with no blocks never takes over the footer copy, so
    // holding it would hide Regenerate until the next send.
    it("never holds back a saved reply that has no blocks", () => {
      const { rerender } = renderCoachChat();
      act(() => coachStreamRef.onDone?.("Here you go", [quickReplies]));
      deliverSavedReply(rerender, null);

      expect(screen.getByLabelText("Regenerate response")).toBeTruthy();
    });
  });

  // An earlier reply that already carried blocks must not clear the new
  // reply's footer copy before the new message is saved.
  it("keeps the footer copy while only an older reply is on screen", () => {
    messagesState.data = [
      {
        id: 5,
        role: "assistant",
        content: "Earlier",
        metadata: {
          blocks: [
            {
              type: "quick_replies",
              options: [{ label: "Older", message: "Older reply" }],
            },
          ],
        },
        createdAt: new Date().toISOString(),
      },
    ];
    renderCoachChat();
    act(() => coachStreamRef.onDone?.("Here you go", [quickReplies]));

    expect(screen.getAllByLabelText("Yes please")).toHaveLength(1);
  });
});

describe("CoachChat — voice input errors", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    speechState.error = null;
  });

  it("stays quiet while voice input has no error", () => {
    renderCoachChat();
    expect(mockToastError).not.toHaveBeenCalled();
  });

  // A denied mic permission used to leave the tap with no response at all.
  it("tells the user when voice input fails", () => {
    const { rerender } = renderCoachChat();
    fireEvent.click(screen.getByLabelText("Start voice input"));
    speechState.error =
      "Microphone or speech recognition permission not granted.";
    act(() =>
      rerender(
        <CoachChat
          conversationId={1}
          onCreateConversation={vi.fn().mockResolvedValue(1)}
          isCoachPro={false}
          warmUpHook={warmUpHook}
        />,
      ),
    );

    expect(mockToastError).toHaveBeenCalledWith(
      "Microphone or speech recognition permission not granted.",
    );
  });
});

describe("CoachChat — send haptic", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // Positive control for the zero below: a tap on send buzzes once.
  it("buzzes once when the user taps send", () => {
    renderCoachChat();

    fireEvent.change(screen.getByRole("textbox"), {
      target: { value: "Hello coach" },
    });
    fireEvent.click(screen.getByLabelText("Send message"));

    expect(mockImpact).toHaveBeenCalledOnce();
  });

  // Programmatic sends (suggestion hand-off, voice, quick replies, retry)
  // pass a string; their own trigger owns any haptic.
  it("does not buzz for a programmatic send", () => {
    const onMessageSent = vi.fn();
    renderCoachChat({ onMessageSent, initialMessage: "Plan my dinner" });

    expect(onMessageSent).toHaveBeenCalledOnce();
    expect(mockImpact).not.toHaveBeenCalled();
  });
});

/**
 * When a stream finished, the question and the streamed text went at once,
 * a refetch before the saved rows replaced them, so for that round trip the
 * list showed the conversation as it was before the turn.
 */
describe("CoachChat — a finished turn stays on screen until it is saved", () => {
  let invalidateSpy: ReturnType<typeof vi.spyOn>;
  let finishRefetch: () => void = () => {};
  beforeEach(() => {
    vi.clearAllMocks();
    messagesState.data = [];
    invalidateSpy = vi
      .spyOn(QueryClient.prototype, "invalidateQueries")
      .mockImplementation(
        () =>
          new Promise<void>((resolve) => {
            finishRefetch = resolve;
          }),
      );
  });
  afterEach(() => {
    invalidateSpy.mockRestore();
    messagesState.data = [];
    streamState.content = "";
  });

  function send(text: string) {
    fireEvent.change(screen.getByRole("textbox"), { target: { value: text } });
    fireEvent.click(screen.getByLabelText("Send message"));
  }

  it("keeps the question and the reply until the refetch lands", async () => {
    renderCoachChat();
    send("Hello coach");
    streamState.content = "Here you go";
    act(() => coachStreamRef.onDone?.("Here you go"));

    expect(screen.queryAllByText("Hello coach")).toHaveLength(1);
    expect(screen.queryAllByText("Here you go")).toHaveLength(1);

    messagesState.data = [
      { id: 6, role: "user", content: "Hello coach", createdAt: "" },
      { id: 7, role: "assistant", content: "Here you go", createdAt: "" },
    ];
    await act(async () => finishRefetch());

    expect(screen.queryAllByText("Hello coach")).toHaveLength(1);
    expect(screen.queryAllByText("Here you go")).toHaveLength(1);
  });

  // The saved rows replace the live ones in the same commit: never both.
  // Counted inside Profiler's onRender, which runs once per commit after the
  // DOM is updated, because the final state alone hides an in-between frame.
  it("never shows the turn twice when the saved rows arrive", () => {
    let mostShown = 0;
    const countEachCommit = () => {
      mostShown = Math.max(
        mostShown,
        screen.queryAllByText("Hello coach").length,
        screen.queryAllByText("Here you go").length,
      );
    };
    const chat = () => (
      <React.Profiler id="chat" onRender={countEachCommit}>
        <CoachChat
          conversationId={1}
          onCreateConversation={vi.fn().mockResolvedValue(1)}
          isCoachPro={false}
          warmUpHook={warmUpHook}
        />
      </React.Profiler>
    );
    const { rerender } = renderComponent(chat());
    send("Hello coach");
    streamState.content = "Here you go";
    act(() => coachStreamRef.onDone?.("Here you go"));

    messagesState.data = [
      { id: 6, role: "user", content: "Hello coach", createdAt: "" },
      { id: 7, role: "assistant", content: "Here you go", createdAt: "" },
    ];
    act(() => rerender(chat()));

    expect(mostShown).toBe(1);
    expect(screen.queryAllByText("Hello coach")).toHaveLength(1);
    expect(screen.queryAllByText("Here you go")).toHaveLength(1);
  });

  // Until the new reply is saved, the cached list still ends with the
  // previous one, which must not grow a Regenerate link meanwhile.
  it("offers no Regenerate on the previous reply while the turn saves", () => {
    messagesState.data = [
      { id: 4, role: "user", content: "Earlier", createdAt: "" },
      { id: 5, role: "assistant", content: "Earlier reply", createdAt: "" },
    ];
    renderCoachChat();
    expect(screen.getByLabelText("Regenerate response")).toBeTruthy();

    send("Hello coach");
    act(() => coachStreamRef.onDone?.("Here you go"));

    expect(screen.queryByLabelText("Regenerate response")).toBeNull();
  });

  // A new conversation's first fetch lands mid-reply, after the server has
  // saved the question: the saved row replaces the live copy, not joins it.
  it("shows the question once when its saved row arrives mid-reply", () => {
    const chat = () => (
      <CoachChat
        conversationId={1}
        onCreateConversation={vi.fn().mockResolvedValue(1)}
        isCoachPro={false}
        warmUpHook={warmUpHook}
      />
    );
    const { rerender } = renderComponent(chat());
    send("Hello coach");

    messagesState.data = [
      { id: 6, role: "user", content: "Hello coach", createdAt: "" },
    ];
    act(() => rerender(chat()));

    expect(screen.queryAllByText("Hello coach")).toHaveLength(1);
  });

  // Regenerate deletes the question too and resends it as a new turn, so the
  // cached copy must go with the reply or the question shows twice.
  it("drops both rows of the turn Regenerate resends", async () => {
    const turn = [
      { id: 4, role: "user", content: "Earlier", createdAt: "" },
      { id: 5, role: "assistant", content: "Earlier reply", createdAt: "" },
    ];
    messagesState.data = turn;
    const setDataSpy = vi.spyOn(QueryClient.prototype, "setQueryData");
    renderCoachChat();

    await act(async () => {
      fireEvent.click(screen.getByLabelText("Regenerate response"));
    });

    const updater = setDataSpy.mock.calls[0]?.[1] as (
      old: unknown[] | undefined,
    ) => unknown[];
    expect(updater(turn)).toEqual([]);
    setDataSpy.mockRestore();
  });

  it("never clears a question sent while the last one was saving", async () => {
    renderCoachChat();
    send("Hello coach");
    act(() => coachStreamRef.onDone?.("Here you go"));
    const finishFirst = finishRefetch;
    send("Second question");

    await act(async () => finishFirst());

    expect(screen.queryAllByText("Second question")).toHaveLength(1);
  });
});

/**
 * H6: unmounting mid-answer makes the server settle the turn after the client
 * is gone (refund or partial reply). Only `onDone` invalidated before, so the
 * 5-min staleTime served the pre-settle cache on the next view.
 */
describe("CoachChat — unmount marks the conversation stale (H6)", () => {
  // Restored in afterEach so a failed assertion can't leave the prototype
  // spied for later tests in this file.
  let invalidateSpy: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    invalidateSpy = vi.spyOn(QueryClient.prototype, "invalidateQueries");
  });
  afterEach(() => {
    invalidateSpy.mockRestore();
  });

  it("invalidates messages + list without refetching on unmount after a send", () => {
    const { unmount } = renderCoachChat();
    fireEvent.change(screen.getByRole("textbox"), {
      target: { value: "Hello coach" },
    });
    fireEvent.click(screen.getByLabelText("Send message"));
    invalidateSpy.mockClear();

    unmount();

    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ["/api/chat/conversations/1/messages"],
      refetchType: "none",
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ["/api/chat/conversations"],
      refetchType: "none",
    });
  });
});

// R23: a stream that fails AFTER the server saved the user's turn (a mid-stream
// interrupt, a timeout) cleared the optimistic copy with no refetch — the
// question vanished from the UI while it existed server-side, inviting a
// duplicate retry. On failure, reconcile with the server.
describe("CoachChat — reconciles with the server after a stream failure (R23)", () => {
  let invalidateSpy: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    vi.clearAllMocks();
    invalidateSpy = vi.spyOn(QueryClient.prototype, "invalidateQueries");
  });
  afterEach(() => {
    invalidateSpy.mockRestore();
  });

  it("refetches the conversation's messages when the stream errors", () => {
    renderCoachChat();
    fireEvent.change(screen.getByRole("textbox"), {
      target: { value: "Hello coach" },
    });
    fireEvent.click(screen.getByLabelText("Send message"));
    invalidateSpy.mockClear();

    act(() => {
      coachStreamRef.onError?.("Response interrupted", undefined);
    });

    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ["/api/chat/conversations/1/messages"],
    });
  });
});

// The keyboard offset is the height of anything ABOVE the Coach screen —
// a navigation header elsewhere in the app. Coach Pro has none (its dashboard
// is inside the screen), so any offset is empty space between the input and
// the keyboard: 90 left a ~91-unit gap on a Galaxy A37 and the iPhone 17 Pro
// simulator (measured 2026-11-02).
describe("CoachChat — keyboard offset", () => {
  it("adds no offset above the keyboard", () => {
    const { container } = renderCoachChat();
    const kav = container.querySelector("[keyboardverticaloffset]");
    expect(kav?.getAttribute("keyboardverticaloffset")).toBe("0");
  });
});

// "Coach responded" used to fire on every isStreaming true → false, so a
// screen-reader user heard it for an errored or aborted reply too.
describe("CoachChat — 'Coach responded' announcement", () => {
  let announceSpy: ReturnType<typeof vi.spyOn>;
  // A fresh element each time: rerendering the same element object lets React
  // skip the render, so the isStreaming flip would go unseen.
  const chat = () => (
    <CoachChat
      conversationId={1}
      onCreateConversation={vi.fn().mockResolvedValue(1)}
      isCoachPro={false}
      warmUpHook={warmUpHook}
    />
  );

  beforeEach(() => {
    vi.clearAllMocks();
    streamState.isStreaming = false;
    announceSpy = vi.spyOn(RN.AccessibilityInfo, "announceForAccessibility");
  });

  afterEach(() => {
    streamState.isStreaming = false;
    announceSpy.mockRestore();
  });

  /** Start a stream, run `end` (the hook's callbacks), then stop streaming. */
  function streamThenEnd(end: () => void) {
    streamState.isStreaming = true;
    const { rerender } = renderComponent(chat());
    act(() => {
      end();
      streamState.isStreaming = false;
      rerender(chat());
    });
  }

  // iOS speaks the reply's last sentence in place of the generic cue: the
  // per-sentence announcer needs whitespace after the full stop, so it never
  // reached the final sentence (getStreamFinishAnnouncement).
  it("announces when the reply arrives (iOS speaks the last sentence)", () => {
    streamThenEnd(() => coachStreamRef.onDone?.("Here you go"));
    expect(announceSpy).toHaveBeenCalledWith("Here you go");
  });

  it("announces 'Coach responded' when the reply arrives on Android", () => {
    const originalOS = RN.Platform.OS;
    RN.Platform.OS = "android";
    try {
      streamThenEnd(() => coachStreamRef.onDone?.("Here you go"));
      expect(announceSpy).toHaveBeenCalledWith("Coach responded");
    } finally {
      RN.Platform.OS = originalOS;
    }
  });

  it("announces a reply made only of blocks", () => {
    streamThenEnd(() =>
      coachStreamRef.onDone?.("", [{ type: "quick_replies", options: [] }]),
    );
    expect(announceSpy).toHaveBeenCalledWith("Coach responded");
  });

  it("does not announce when the stream errors", () => {
    streamThenEnd(() =>
      coachStreamRef.onError?.("500: internal", "INTERNAL_ERROR"),
    );
    expect(announceSpy).not.toHaveBeenCalledWith("Coach responded");
  });

  it("does not announce when the user stops the reply", () => {
    // abortStream ends the stream with neither onDone nor onError.
    streamThenEnd(() => {});
    expect(announceSpy).not.toHaveBeenCalledWith("Coach responded");
  });

  it("does not announce a dead-socket abort that received no text", () => {
    streamThenEnd(() => coachStreamRef.onDone?.(""));
    expect(announceSpy).not.toHaveBeenCalledWith("Coach responded");
  });

  it("announces a dead-socket abort that kept partial text", () => {
    streamThenEnd(() => coachStreamRef.onDone?.("Here is half"));
    expect(announceSpy).toHaveBeenCalledWith("Here is half");
  });
});

// Coach roadmap S1: the reply to a photo is a write card, which is Coach Pro's.
// Coach sheet slice 3 (owner pick C, 2026-12-15): the camera's sources sit
// behind a "+" at the left of the field; the mic is in the field, and one
// orange button is hands-free at rest and Send while typing.
describe("CoachChat — the message box", () => {
  const originalOS = RN.Platform.OS;
  afterEach(() => {
    RN.Platform.OS = originalOS;
  });

  it("puts the + inside the field for Coach Pro", () => {
    renderCoachChat({ isCoachPro: true });
    const field = screen.getByTestId("coach-composer-field");
    expect(field.contains(screen.getByLabelText("Add a photo or scan"))).toBe(
      true,
    );
  });

  it("has no + on the free tier", () => {
    renderCoachChat();
    expect(screen.queryByLabelText("Add a photo or scan")).toBeNull();
  });

  it("sends from the source picked in the + menu", () => {
    // Android hands the pick over at once; iOS waits for the menu to close.
    RN.Platform.OS = "android";
    photoSendFrom.mockClear();
    renderCoachChat({ isCoachPro: true });
    fireEvent.click(screen.getByLabelText("Add a photo or scan"));
    fireEvent.click(screen.getByLabelText("Scan a barcode"));
    expect(photoSendFrom).toHaveBeenCalledExactlyOnceWith("scan");
  });

  it("while typing: the + stays and Send sits inside the field", () => {
    renderCoachChat({ isCoachPro: true });
    fireEvent.change(screen.getByRole("textbox"), {
      target: { value: "lunch was a wrap" },
    });
    const field = screen.getByTestId("coach-composer-field");
    expect(field.contains(screen.getByLabelText("Add a photo or scan"))).toBe(
      true,
    );
    expect(field.contains(screen.getByTestId("coach-send-slot"))).toBe(true);
  });
});

// The photo path has no stream, so it announces its own start, after a delay
// that lets the camera or picker close first.
describe("CoachChat — photo announcement", () => {
  const LINE = "Looking at your photo";
  let announceSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.useFakeTimers();
    announceSpy = vi.spyOn(RN.AccessibilityInfo, "announceForAccessibility");
  });
  afterEach(() => {
    vi.useRealTimers();
    announceSpy.mockRestore();
  });

  it("announces once the delay passes while the photo is still on its way", () => {
    renderCoachChat({ isCoachPro: true });
    act(() => photoHook.args!.onStart());
    act(() => {
      vi.advanceTimersByTime(600);
    });
    expect(announceSpy).toHaveBeenCalledWith(LINE);
  });

  it("stays silent when the upload settles inside the delay", async () => {
    renderCoachChat({ isCoachPro: true });
    act(() => photoHook.args!.onStart());
    await act(async () => {
      await photoHook.args!.onSettled(
        1,
        {
          atDailyLimit: false,
          message: "Couldn't send that photo.",
          maybeSaved: false,
        },
        false,
      );
    });
    act(() => {
      vi.advanceTimersByTime(600);
    });
    expect(announceSpy).not.toHaveBeenCalledWith(LINE);
  });

  it("announces a lookup, not a photo, for a scanned barcode", () => {
    renderCoachChat({ isCoachPro: true });
    act(() => photoHook.args!.onStart("barcode"));
    act(() => {
      vi.advanceTimersByTime(600);
    });
    expect(announceSpy).toHaveBeenCalledWith("Looking up that barcode");
    expect(announceSpy).not.toHaveBeenCalledWith(LINE);
  });
});

// Coach chat audit 2026-11-24 (L27): the server saves the brief and clears
// its reminders before the daily-limit check, so a failed first photo send
// can still have used the brief.
describe("CoachChat — a failed photo send that carried the opening brief", () => {
  it("refreshes the reminder and brief caches", async () => {
    const { QueryClient } = await import("@tanstack/react-query");
    const invalidate = vi.spyOn(QueryClient.prototype, "invalidateQueries");
    renderCoachChat({ isCoachPro: true });
    await act(async () => {
      await photoHook.args!.onSettled(
        1,
        { atDailyLimit: true, message: null, maybeSaved: false },
        true,
      );
    });
    expect(invalidate).toHaveBeenCalledWith({
      queryKey: ["/api/reminders/pending"],
    });
    expect(invalidate).toHaveBeenCalledWith({
      queryKey: ["/api/coach/brief"],
    });
    invalidate.mockRestore();
  });

  it("leaves them alone when the failed send carried no brief", async () => {
    const { QueryClient } = await import("@tanstack/react-query");
    const invalidate = vi.spyOn(QueryClient.prototype, "invalidateQueries");
    renderCoachChat({ isCoachPro: true });
    await act(async () => {
      await photoHook.args!.onSettled(
        1,
        {
          atDailyLimit: false,
          message: "Couldn't send that photo.",
          maybeSaved: false,
        },
        false,
      );
    });
    expect(invalidate).not.toHaveBeenCalledWith({
      queryKey: ["/api/coach/brief"],
    });
    invalidate.mockRestore();
  });
});

// Coach chat audit 2026-11-24 (L29): an upload the server never answered
// may still be on its way to a saved turn.
describe("CoachChat — a photo send with no answer from the server", () => {
  it("keeps looking for the saved turn", async () => {
    const { QueryClient } = await import("@tanstack/react-query");
    const refetch = vi
      .spyOn(QueryClient.prototype, "refetchQueries")
      .mockResolvedValue(undefined);
    renderCoachChat({ isCoachPro: true });
    await act(async () => {
      await photoHook.args!.onSettled(
        1,
        {
          atDailyLimit: false,
          message: "That photo may not have gone through.",
          maybeSaved: true,
        },
        false,
      );
    });
    expect(refetch).toHaveBeenCalledWith({
      queryKey: ["/api/chat/conversations/1/messages"],
      exact: true,
    });
    refetch.mockRestore();
  });

  it("clears the line and announces the card when it arrives after all", async () => {
    const { QueryClient } = await import("@tanstack/react-query");
    const refetch = vi
      .spyOn(QueryClient.prototype, "refetchQueries")
      .mockResolvedValue(undefined);
    const announce = vi.spyOn(RN.AccessibilityInfo, "announceForAccessibility");
    messagesState.data = [];
    const view = renderCoachChat({ isCoachPro: true });
    await act(async () => {
      await photoHook.args!.onSettled(
        1,
        {
          atDailyLimit: false,
          message: "That photo may not have gone through.",
          maybeSaved: true,
        },
        false,
      );
    });
    expect(
      screen.getByText("That photo may not have gone through."),
    ).toBeDefined();

    const row = (id: number, role: string, content: string) => ({
      id,
      conversationId: 1,
      role,
      content,
      metadata: null,
      createdAt: new Date().toISOString(),
    });
    messagesState.data = [
      row(10, "user", "Sent a photo"),
      row(11, "assistant", "I found 2 foods."),
    ];
    announce.mockClear();
    act(() =>
      view.rerender(
        <CoachChat
          conversationId={1}
          onCreateConversation={vi.fn().mockResolvedValue(1)}
          isCoachPro
          warmUpHook={warmUpHook}
        />,
      ),
    );
    expect(
      screen.queryByText("That photo may not have gone through."),
    ).toBeNull();
    expect(announce).toHaveBeenCalled();
    announce.mockRestore();
    refetch.mockRestore();
    messagesState.data = [];
  });

  it("does not poll after a failure the server reported", async () => {
    const { QueryClient } = await import("@tanstack/react-query");
    const refetch = vi
      .spyOn(QueryClient.prototype, "refetchQueries")
      .mockResolvedValue(undefined);
    renderCoachChat({ isCoachPro: true });
    await act(async () => {
      await photoHook.args!.onSettled(
        1,
        {
          atDailyLimit: false,
          message: "Too many photos at once.",
          maybeSaved: false,
        },
        false,
      );
    });
    // The ordinary re-read goes through invalidateQueries; the poll is the
    // only caller that asks for this exact key.
    expect(refetch).not.toHaveBeenCalledWith({
      queryKey: ["/api/chat/conversations/1/messages"],
      exact: true,
    });
    refetch.mockRestore();
  });
});

describe("CoachChat — live barcode scanner", () => {
  it("opens the scanner screen for the photo hook", () => {
    renderCoachChat({ isCoachPro: true });
    mockNavigate.mockClear();
    act(() => photoHook.args!.openScanner?.());
    expect(mockNavigate).toHaveBeenCalledExactlyOnceWith("CoachBarcodeScan");
  });

  const scanReply = [
    {
      id: 3,
      role: "assistant",
      content: "Tap to scan it.",
      metadata: {
        blocks: [
          {
            type: "action_card",
            title: "Scan a barcode",
            subtitle: "The product comes back here",
            action: { type: "open_scanner" },
            actionLabel: "Open scanner",
          },
        ],
      },
    },
  ];

  it("a reply's Open scanner button starts a scan turn", () => {
    messagesState.data = scanReply as unknown as typeof messagesState.data;
    renderCoachChat({ isCoachPro: true });
    photoSendFrom.mockClear();
    fireEvent.click(screen.getByLabelText("Open scanner"));
    expect(photoSendFrom).toHaveBeenCalledExactlyOnceWith("scan");
    expect(screen.queryByTestId("upgrade-modal")).toBeNull();
  });

  afterEach(() => {
    speechState.isListening = false;
    streamState.isStreaming = false;
  });

  // Dictation shares the recognizer, so its open mic shows here too. A scan
  // held until it closed would open by itself, long after the tap.
  it("while dictating, says to stop the mic and never opens later", () => {
    messagesState.data = scanReply as unknown as typeof messagesState.data;
    renderCoachChat({ isCoachPro: true });
    // The message box's own mic, which this chat's hook does not hear.
    act(() => setMicLive(true));
    photoSendFrom.mockClear();
    fireEvent.click(screen.getByLabelText("Open scanner"));
    expect(mockToastInfo).toHaveBeenCalledWith("Stop the mic first, then scan");
    expect(photoHook.args).toMatchObject({ disabled: true });
    act(() => setMicLive(false));
    expect(photoHook.args).toMatchObject({ disabled: false });
    expect(photoSendFrom).not.toHaveBeenCalled();
  });

  it("says to wait while a reply is on its way", () => {
    messagesState.data = scanReply as unknown as typeof messagesState.data;
    streamState.isStreaming = true;
    renderCoachChat({ isCoachPro: true });
    photoSendFrom.mockClear();
    fireEvent.click(screen.getByLabelText("Open scanner"));
    streamState.isStreaming = false;
    expect(photoSendFrom).not.toHaveBeenCalled();
    expect(mockToastInfo).toHaveBeenCalledWith(
      "Wait for this reply to finish, then scan",
    );
  });

  it("the button offers the upgrade once Coach Pro has ended", () => {
    messagesState.data = scanReply as unknown as typeof messagesState.data;
    renderCoachChat({ isCoachPro: false });
    photoSendFrom.mockClear();
    fireEvent.click(screen.getByLabelText("Open scanner"));
    expect(photoSendFrom).not.toHaveBeenCalled();
    expect(screen.getByTestId("upgrade-modal")).toBeDefined();
  });

  it("shows the scan as the user's turn while it is on its way", () => {
    renderCoachChat({ isCoachPro: true });
    act(() => photoHook.args!.onStart("barcode"));
    expect(screen.getByText("Scanned a barcode")).toBeDefined();
    expect(screen.queryByText("Sent a photo")).toBeNull();
  });
});

// A first photo send refused by the photo cap (LIMIT_REACHED) used to leave
// its new conversation as an empty "New Chat": #2171 handed back only the
// daily-limit refusal (todo 2026-11-30, other refused sends).
describe("CoachChat — a refused first photo send", () => {
  const CAP = "You've reached today's photo limit.";
  function renderDraft() {
    const onRefusedNewConversation = vi.fn();
    renderComponent(
      <CoachChat
        conversationId={null}
        onCreateConversation={vi.fn().mockResolvedValue(42)}
        onRefusedNewConversation={onRefusedNewConversation}
        isCoachPro={true}
        warmUpHook={warmUpHook}
      />,
    );
    return onRefusedNewConversation;
  }
  async function sendRefused(failure: {
    atDailyLimit: boolean;
    message: string | null;
    maybeSaved: boolean;
    storedNothing?: true;
  }) {
    act(() => photoHook.args!.onStart("photo"));
    await act(async () => {
      await photoHook.args!.ensureConversation();
    });
    await act(async () => {
      await photoHook.args!.onSettled(42, failure, false);
    });
  }

  it("hands the new, still-empty conversation back at the photo cap", async () => {
    messagesState.data = [];
    const onRefused = renderDraft();
    await sendRefused({
      atDailyLimit: false,
      message: CAP,
      maybeSaved: false,
      storedNothing: true,
    });
    expect(onRefused).toHaveBeenCalledWith(42);
    expect(screen.getByText(CAP)).toBeTruthy();
  });

  it("keeps it when the failure may have stored the turn (control)", async () => {
    messagesState.data = [];
    const onRefused = renderDraft();
    await sendRefused({
      atDailyLimit: false,
      message: "Too many photos at once.",
      maybeSaved: false,
    });
    expect(onRefused).not.toHaveBeenCalled();
  });
});
