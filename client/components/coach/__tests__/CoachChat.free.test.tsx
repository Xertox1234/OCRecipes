// @vitest-environment jsdom
/**
 * CoachChat for a free user (isCoachPro=false, no "coachPro" feature) — PR 1
 * of the one-coach-chat plan (docs/superpowers/plans/2026-11-30-one-coach-chat.md):
 * the Pro tools stay hidden, the composer mic only dictates into the box, the
 * empty chat offers the suggested prompts, and saved write cards are read-only.
 *
 * The speech mock is ONE shared state, like the real recognizer: every
 * mounted useSpeechToText instance (CoachChat's own and the dictation mic's)
 * sees the same session.
 */
import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, screen, fireEvent } from "@testing-library/react";
import { renderComponent } from "../../../../test/utils/render-component";
import CoachChat from "../CoachChat";
import type { ChatMessage } from "@/hooks/useChat";

const {
  coachStreamRef,
  messagesState,
  speech,
  premium,
  mockStartStream,
  mockStartListening,
  mockStopListening,
  mockNavigate,
  mockToastError,
  mockImpact,
} = vi.hoisted(() => ({
  coachStreamRef: {
    onError: null as ((message: string, code?: string) => void) | null,
  },
  messagesState: { data: [] as unknown[] | undefined },
  speech: {
    value: {
      isListening: false,
      transcript: "",
      isFinal: false,
      volume: 0,
      error: null as string | null,
      errorKind: null as string | null,
    },
  },
  premium: { features: new Set<string>() },
  mockStartStream: vi.fn(),
  mockStartListening: vi.fn(),
  mockStopListening: vi.fn(),
  mockNavigate: vi.fn(),
  mockToastError: vi.fn(),
  mockImpact: vi.fn(),
}));

vi.mock("@/hooks/useCoachPhotoSend", () => {
  const value = {
    openPhotoChooser: vi.fn(),
    isSendingPhoto: false,
    isPhotoBusy: () => false,
  };
  return { useCoachPhotoSend: () => value };
});

vi.mock("@/hooks/useCoachStream", () => {
  const store = {
    get: () => ({ content: "", status: "" }),
    subscribe: () => () => {},
    setContent: () => {},
    setStatus: () => {},
  };
  return {
    useCoachStream: (opts: {
      onError: (message: string, code?: string) => void;
    }) => {
      coachStreamRef.onError = opts.onError;
      return {
        startStream: mockStartStream,
        abortStream: vi.fn(),
        streamingContent: "",
        statusText: "",
        isStreaming: false,
        textStore: store,
      };
    },
  };
});

vi.mock("@/components/UpgradeModal", () => ({
  UpgradeModal: ({ visible }: { visible: boolean }) =>
    visible ? <div data-testid="upgrade-modal" /> : null,
}));

vi.mock("@/components/coach/OpeningBrief", () => ({
  default: () => <div data-testid="opening-brief" />,
}));

vi.mock("@/hooks/useChat", () => ({
  useChatMessages: () => ({ data: messagesState.data }),
  useDeleteChatMessageForRetry: () => ({ mutateAsync: vi.fn() }),
  useSaveRecipeFromChat: () => ({ mutateAsync: vi.fn() }),
}));

vi.mock("@/hooks/useSpeechToText", () => ({
  useSpeechToText: () => ({
    ...speech.value,
    startListening: mockStartListening,
    stopListening: mockStopListening,
    cancelListening: vi.fn(),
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
  usePremiumFeature: (feature: string) => premium.features.has(feature),
}));
vi.mock("@/hooks/usePlanCheck", () => {
  const plan = { planUnknown: false, recheckPlan: () => {} };
  return { usePlanCheck: () => plan };
});

vi.mock("@react-navigation/native", () => ({
  useIsFocused: () => true,
  useNavigation: () => ({ navigate: mockNavigate }),
}));

const mockMakeSuggestion = vi.hoisted(() => ({ mutateAsync: vi.fn() }));
vi.mock("@/hooks/useInspiredSuggestions", () => ({
  useMakeSuggestion: () => mockMakeSuggestion,
}));

vi.mock("@/context/ToastContext", () => {
  const toast = { success: vi.fn(), error: mockToastError, info: vi.fn() };
  return { useToast: () => toast };
});

vi.mock("@/hooks/useAccessibility", () => ({
  useAccessibility: () => ({ reducedMotion: true, screenReaderEnabled: false }),
}));

vi.mock("@/hooks/useHaptics", () => {
  const haptics = {
    impact: mockImpact,
    notification: vi.fn(),
    selection: vi.fn(),
  };
  return { useHaptics: () => haptics };
});

const warmUpHook = {
  sendWarmUp: vi.fn(),
  sendTextWarmUp: vi.fn(),
  getWarmUpId: () => null,
  reset: vi.fn(),
};

const BRIEF = {
  greeting: "Good afternoon.",
  recap: "Nothing logged yet today.",
  stats: [],
  pointer: null,
  reminder: null,
  suggestions: [],
  text: "Good afternoon.\n\nNothing logged yet today.",
};

function message(overrides: Partial<ChatMessage>): ChatMessage {
  return {
    id: 1,
    conversationId: 1,
    role: "user",
    content: "hi",
    metadata: null,
    turnKey: null,
    createdAt: new Date("2026-11-30") as unknown as string,
    ...overrides,
  } as ChatMessage;
}

const FOOD_PAYLOAD = {
  items: [
    {
      name: "egg",
      unitLabel: "egg",
      perUnit: { calories: 72, protein: 6, carbs: 0, fat: 5 },
      count: 2,
      source: "lookup",
    },
  ],
  mealType: "breakfast",
  day: "today",
};

function writeCardThread(card: Record<string, unknown>) {
  return [
    message({ id: 1, role: "user", content: "two eggs for breakfast" }),
    message({
      id: 2,
      role: "assistant",
      content: "Here you go.",
      metadata: {
        blocks: [
          {
            type: "write_card",
            cardId: "11111111-1a2b-4c3d-8e9f-0a1b2c3d4e5f",
            kind: "food",
            payload: FOOD_PAYLOAD,
            ...card,
          },
        ],
      },
    }),
  ];
}

function renderChat(
  props: {
    isCoachPro?: boolean;
    conversationId?: number | null;
    openingBrief?: { brief: typeof BRIEF; form: "full" } | null;
  } = {},
) {
  const onCreateConversation = vi.fn().mockResolvedValue(1);
  // A fresh element each time: re-rendering the same element object bails
  // out, and the mocked recognizer state would never reach the chat.
  const ui = () => (
    <CoachChat
      conversationId={1}
      onCreateConversation={onCreateConversation}
      isCoachPro={false}
      warmUpHook={warmUpHook}
      {...(props as object)}
    />
  );
  const result = renderComponent(ui());
  return { ...result, rerenderChat: () => result.rerender(ui()) };
}

function setSpeech(patch: Partial<typeof speech.value>) {
  speech.value = { ...speech.value, ...patch };
}

const input = () =>
  screen.getByLabelText("Message your nutrition coach") as HTMLInputElement;

beforeEach(() => {
  vi.clearAllMocks();
  coachStreamRef.onError = null;
  messagesState.data = [];
  premium.features = new Set();
  speech.value = {
    isListening: false,
    transcript: "",
    isFinal: false,
    volume: 0,
    error: null,
    errorKind: null,
  };
});

describe("CoachChat (free) — Pro tools stay hidden", () => {
  it("shows no camera, hands-free, Pro mic or read-aloud", () => {
    messagesState.data = [
      message({ id: 1, role: "user", content: "hi" }),
      message({ id: 2, role: "assistant", content: "Hello there." }),
    ];
    renderChat();
    expect(screen.getByText("Hello there.")).toBeTruthy();
    expect(screen.queryByLabelText("Log with the camera")).toBeNull();
    expect(screen.queryByLabelText("Start hands-free conversation")).toBeNull();
    expect(screen.queryByLabelText("Voice input")).toBeNull();
    expect(screen.queryByLabelText("Read aloud")).toBeNull();
  });

  it("a Pro user still gets them (control for the queries above)", () => {
    premium.features = new Set(["coachPro"]);
    messagesState.data = [
      message({ id: 1, role: "user", content: "hi" }),
      message({ id: 2, role: "assistant", content: "Hello there." }),
    ];
    renderChat({ isCoachPro: true });
    expect(screen.getByLabelText("Log with the camera")).toBeTruthy();
    expect(screen.getByLabelText("Start hands-free conversation")).toBeTruthy();
    expect(screen.getByLabelText("Voice input")).toBeTruthy();
    expect(screen.getByLabelText("Read aloud")).toBeTruthy();
    // ...and no dictation-only mic beside them.
    expect(screen.queryByLabelText("Start voice input")).toBeNull();
  });
});

describe("CoachChat (free) — dictation mic", () => {
  it("fills the box and never sends", () => {
    const { rerenderChat } = renderChat();
    fireEvent.click(screen.getByLabelText("Start voice input"));
    expect(mockStartListening).toHaveBeenCalledTimes(1);

    setSpeech({ isListening: true, transcript: "protein ideas" });
    rerenderChat();
    expect(input().value).toBe("protein ideas");
    // The mic stays beside the send button so the user can stop it.
    expect(screen.getByLabelText("Listening, tap to stop")).toBeTruthy();

    setSpeech({ isListening: false, isFinal: true });
    rerenderChat();
    expect(input().value).toBe("protein ideas");
    expect(mockStartStream).not.toHaveBeenCalled();
  });

  it("appends to what was typed", () => {
    const { rerenderChat } = renderChat();
    fireEvent.change(input(), { target: { value: "what about" } });
    fireEvent.click(screen.getByLabelText("Start voice input"));
    setSpeech({ isListening: true, transcript: "lunch" });
    rerenderChat();
    expect(input().value).toBe("what about lunch");
  });

  it("ignores a session another field started on the shared recognizer", () => {
    const { rerenderChat } = renderChat();
    // Nobody tapped this chat's mic: another screen's field is dictating.
    setSpeech({ isListening: true, transcript: "stray words" });
    rerenderChat();
    expect(input().value).toBe("");

    setSpeech({ isListening: false, isFinal: true });
    rerenderChat();
    expect(input().value).toBe("");
    expect(mockStartStream).not.toHaveBeenCalled();
  });

  it("toasts a speech error once, not once per recognizer instance", () => {
    const { rerenderChat } = renderChat();
    fireEvent.click(screen.getByLabelText("Start voice input"));
    setSpeech({
      error: "Speech recognition failed. Please try again.",
      errorKind: "failed",
    });
    rerenderChat();
    expect(mockToastError).toHaveBeenCalledTimes(1);
  });
});

// Batch 2 (owner 2026-12-14): the fade above the composer is solid at its
// edge. The empty chat docks its starters on the composer and doesn't scroll,
// so it draws none; a conversation gets the 40pt fade its padding matches.
describe("CoachChat (free) — fade above the composer", () => {
  // The gradient mock renders a bare element: testID stays a raw attribute.
  const fadeStyle = () =>
    document
      .querySelector('[testid="list-bottom-fade"]')!
      .getAttribute("style") ?? "";

  it("is 40pt in a conversation", () => {
    messagesState.data = [
      message({ id: 1, role: "user", content: "hi" }),
      message({ id: 2, role: "assistant", content: "Hello there." }),
    ];
    renderChat();
    expect(fadeStyle()).toContain("height: 40px");
  });

  it("is gone on the empty chat, so it never covers the starters", () => {
    renderChat({
      conversationId: null,
      openingBrief: { brief: BRIEF, form: "full" },
    });
    expect(fadeStyle()).toContain("height: 0px");
  });
});

describe("CoachChat (free) — suggested prompts", () => {
  it("an empty draft without a brief shows all four prompts", () => {
    renderChat({ conversationId: null });
    expect(screen.getAllByLabelText(/^Suggested prompt:/)).toHaveLength(4);
  });

  it("with a brief only the teaching and Pro prompts show, under it", () => {
    renderChat({
      conversationId: null,
      openingBrief: { brief: BRIEF, form: "full" },
    });
    expect(screen.getByTestId("opening-brief")).toBeTruthy();
    expect(
      screen
        .getAllByLabelText(/^Suggested prompt:/)
        .map((el) => el.getAttribute("aria-label")),
    ).toEqual([
      "Suggested prompt: What's the fastest way to log a meal?",
      "Suggested prompt: How did my week go? (Pro)",
    ]);
  });

  it("a Pro user gets neither variant", () => {
    premium.features = new Set(["coachPro"]);
    const { unmount } = renderChat({ isCoachPro: true, conversationId: null });
    expect(screen.queryAllByLabelText(/^Suggested prompt:/)).toHaveLength(0);
    unmount();
    renderChat({
      isCoachPro: true,
      conversationId: null,
      openingBrief: { brief: BRIEF, form: "full" },
    });
    expect(screen.getByTestId("opening-brief")).toBeTruthy();
    expect(screen.queryAllByLabelText(/^Suggested prompt:/)).toHaveLength(0);
  });

  it("is gone once the conversation has messages", () => {
    messagesState.data = [
      message({ id: 1, role: "user", content: "hi" }),
      message({ id: 2, role: "assistant", content: "Hello there." }),
    ];
    renderChat();
    expect(screen.queryAllByLabelText(/^Suggested prompt:/)).toHaveLength(0);
  });

  it("waits while an open conversation's messages are still loading", () => {
    messagesState.data = undefined;
    renderChat({ conversationId: 5 });
    expect(screen.queryAllByLabelText(/^Suggested prompt:/)).toHaveLength(0);
  });

  it("an ask prompt sends its text, with a tap haptic", async () => {
    renderChat();
    await act(async () => {
      fireEvent.click(
        screen.getByLabelText("Suggested prompt: What should I eat today?"),
      );
    });
    expect(mockStartStream).toHaveBeenCalledWith(
      1,
      "What should I eat today?",
      expect.anything(),
    );
    expect(mockImpact).toHaveBeenCalledTimes(1);
  });

  it("the teaching prompt's action opens the camera to log", () => {
    renderChat();
    fireEvent.click(
      screen.getByLabelText(
        "Suggested prompt: What's the fastest way to log a meal?",
      ),
    );
    fireEvent.click(screen.getByLabelText("Open camera"));
    expect(mockNavigate).toHaveBeenCalledWith("Scan", { intent: "log" });
    expect(mockStartStream).not.toHaveBeenCalled();
  });

  it("the Pro prompt's action opens the upgrade sheet", () => {
    renderChat();
    expect(screen.queryByTestId("upgrade-modal")).toBeNull();
    fireEvent.click(
      screen.getByLabelText("Suggested prompt: How did my week go? (Pro)"),
    );
    fireEvent.click(screen.getByLabelText("See Coach Pro"));
    expect(screen.getByTestId("upgrade-modal")).toBeTruthy();
    expect(mockStartStream).not.toHaveBeenCalled();
  });
});

describe("CoachChat (free) — saved write cards are read-only", () => {
  it("a saved card shows its receipt with no Undo, even one logged at once", () => {
    messagesState.data = writeCardThread({
      status: "saved",
      loggedAtOnce: true,
      receipt: "✓ Logged to Breakfast · 144 cal",
    });
    renderChat();
    expect(screen.getByText("Logged to Breakfast · 144 cal")).toBeTruthy();
    expect(screen.queryByLabelText("Undo")).toBeNull();
  });

  it("a Pro user's at-once log keeps Undo (control)", () => {
    premium.features = new Set(["coachPro"]);
    messagesState.data = writeCardThread({
      status: "saved",
      loggedAtOnce: true,
      receipt: "✓ Logged to Breakfast · 144 cal",
    });
    renderChat({ isCoachPro: true });
    expect(screen.getByLabelText("Undo")).toBeTruthy();
  });

  it("a card left live shows locked, with no controls or Save", () => {
    messagesState.data = writeCardThread({ status: "live" });
    renderChat();
    expect(screen.getByLabelText(/^Expired card: egg/)).toBeTruthy();
    expect(screen.queryAllByRole("button", { name: /^Log /i })).toHaveLength(0);
  });

  it("a Pro user's live card keeps its Save (control)", () => {
    premium.features = new Set(["coachPro"]);
    messagesState.data = writeCardThread({ status: "live" });
    renderChat({ isCoachPro: true });
    expect(screen.queryByLabelText(/^Expired card:/)).toBeNull();
    expect(
      screen.getAllByRole("button", { name: /^Log /i }).length,
    ).toBeGreaterThan(0);
  });
});

describe("CoachChat (free) — daily limit", () => {
  it("shows the inline banner and no toast", () => {
    renderChat();
    act(() => {
      coachStreamRef.onError?.("429: …", "DAILY_LIMIT_REACHED");
    });
    expect(screen.getByText(/reached today.s coaching limit/i)).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", { name: /upgrade to coach pro/i }),
    );
    expect(screen.getByTestId("upgrade-modal")).toBeTruthy();
    expect(mockToastError).not.toHaveBeenCalled();
  });
});

// A first send refused at the daily limit used to leave its new conversation
// behind as an empty "New Chat" (todo 2026-11-30): the host is told, so it
// can delete it. A conversation the user opened is never handed over.
describe("CoachChat (free) — a refused first send", () => {
  function renderDraft() {
    const onCreateConversation = vi.fn().mockResolvedValue(42);
    const onRefusedNewConversation = vi.fn();
    const ui = (conversationId: number | null) => (
      <CoachChat
        conversationId={conversationId}
        onCreateConversation={onCreateConversation}
        onRefusedNewConversation={onRefusedNewConversation}
        isCoachPro={false}
        warmUpHook={warmUpHook}
      />
    );
    const result = renderComponent(ui(null));
    return {
      onCreateConversation,
      onRefusedNewConversation,
      // The host opens the conversation the send created, as CoachProScreen does.
      openCreated: () => result.rerender(ui(42)),
    };
  }

  async function send(text: string) {
    fireEvent.change(input(), { target: { value: text } });
    await act(async () => {
      fireEvent.click(screen.getByLabelText("Send message"));
    });
  }

  it("hands the new, still-empty conversation back to the host", async () => {
    messagesState.data = [];
    const { onCreateConversation, onRefusedNewConversation, openCreated } =
      renderDraft();
    await send("what should I eat?");
    expect(onCreateConversation).toHaveBeenCalledOnce();
    openCreated();
    await act(async () => {
      coachStreamRef.onError?.("429: …", "DAILY_LIMIT_REACHED");
    });
    expect(onRefusedNewConversation).toHaveBeenCalledWith(42);
    // The at-limit notice stays (owner decision).
    expect(screen.getByText(/reached today.s coaching limit/i)).toBeTruthy();
  });

  it("keeps a conversation the user opened, and its messages", async () => {
    messagesState.data = [
      message({ id: 1, role: "user", content: "hi" }),
      message({ id: 2, role: "assistant", content: "Hello there." }),
    ];
    const onRefusedNewConversation = vi.fn();
    renderComponent(
      <CoachChat
        conversationId={7}
        onCreateConversation={vi.fn()}
        onRefusedNewConversation={onRefusedNewConversation}
        isCoachPro={false}
        warmUpHook={warmUpHook}
      />,
    );
    await send("one more?");
    await act(async () => {
      coachStreamRef.onError?.("429: …", "DAILY_LIMIT_REACHED");
    });
    expect(onRefusedNewConversation).not.toHaveBeenCalled();
    expect(screen.getByText("Hello there.")).toBeTruthy();
  });

  it("keeps the new conversation when the send failed for another reason", async () => {
    messagesState.data = [];
    const { onRefusedNewConversation, openCreated } = renderDraft();
    await send("what should I eat?");
    openCreated();
    await act(async () => {
      coachStreamRef.onError?.("503: …", "AI_NOT_CONFIGURED");
    });
    expect(onRefusedNewConversation).not.toHaveBeenCalled();
  });
});

// Regenerate is free (owner decision 2026-11-30): the server replaces the
// exchange without spending a new message, so a free user at the limit keeps
// Regenerate — their last message of the day gets a new reply instead of
// losing the old one. The at-limit notice and Upgrade stay as they are.
describe("CoachChat (free) — Regenerate at the daily limit", () => {
  const thread = () => [
    message({ id: 1, role: "user", content: "hi" }),
    message({ id: 2, role: "assistant", content: "Hello there." }),
  ];

  it("keeps Regenerate at the limit, and it resends as a Regenerate", async () => {
    messagesState.data = thread();
    renderChat();
    act(() => {
      coachStreamRef.onError?.("429: …", "DAILY_LIMIT_REACHED");
    });
    expect(screen.getByText(/reached today.s coaching limit/i)).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByLabelText("Regenerate response"));
    });
    expect(mockStartStream).toHaveBeenCalledWith(
      1,
      "hi",
      expect.objectContaining({ regenerateOf: 1 }),
    );
  });

  it("a Pro user keeps Regenerate (control)", () => {
    premium.features = new Set(["coachPro"]);
    messagesState.data = thread();
    renderChat({ isCoachPro: true });
    act(() => {
      coachStreamRef.onError?.("429: …", "DAILY_LIMIT_REACHED");
    });
    expect(screen.getByLabelText("Regenerate response")).toBeTruthy();
  });
});

// r18: a reply's last line hid whole under the header while its speaker/flag
// row stayed sharp just below, an icon row with nothing above it. The Coach
// tab's top fade runs 56pt, so a line is gone before the solid edge and the
// row beneath it is still half faded, reading as content sliding under.
describe("CoachChat (free) — fade under the header", () => {
  it("is 56pt in a conversation", () => {
    messagesState.data = [
      message({ id: 1, role: "user", content: "hi" }),
      message({ id: 2, role: "assistant", content: "Hello there." }),
    ];
    renderChat();
    expect(
      document.querySelector('[testid="list-top-fade"]')!.getAttribute("style"),
    ).toContain("height: 56px");
  });
});
