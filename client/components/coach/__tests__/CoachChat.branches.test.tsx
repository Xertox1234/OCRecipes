// @vitest-environment jsdom
/**
 * Branch-coverage harness for CoachChat — complements CoachChat.test.tsx
 * (which covers only the daily-limit banner / upgrade CTA).
 *
 * Strategy: child components (CoachChatBase, BlockRenderer, StreamingBubble,
 * ChatBubble) are mocked as thin doubles that surface their callback props as
 * clickable buttons. That lets these tests drive CoachChat's internal handlers
 * (handleSend, handleRetry, handleBlockAction, handleQuickReply,
 * and the rest) and exercise the streaming/state branches directly,
 * without real network, SSE, navigation, or IAP behavior.
 *
 * The hooks (useCoachStream, useChat, useSpeechToText, useTTS, premium feature)
 * are mocked via vi.hoisted mutable refs so each test configures the inputs it
 * needs before render.
 */
import React from "react";
import { clearCardTaps } from "@/lib/coach-card-tap-store";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import * as RN from "react-native";
import { act, screen, fireEvent, waitFor } from "@testing-library/react";
import { renderComponent } from "../../../../test/utils/render-component";
import { setMicLive } from "@/lib/mic-live";
import CoachChat from "../CoachChat";
import { renderOpeningBrief } from "@shared/lib/opening-brief";
import type { ChatMessage } from "@/hooks/useChat";
import { ApiError } from "@/lib/api-error";
import { SAVED_ITEMS_FULL_MESSAGE } from "@/lib/saved-items-full";

// ── Mutable test state, hoisted above vi.mock factories ──────────────────────
const state = vi.hoisted(() => ({
  // useCoachStream
  startStream: vi.fn(),
  abortStream: vi.fn(),
  onDone: null as ((fullText: string, blocks?: unknown[]) => void) | null,
  onError: null as ((message: string, code?: string) => void) | null,
  streamingContent: "",
  statusText: "",
  isStreaming: false,
  // The option CoachChat passes to useCoachStream (one coach chat, PR 2).
  notifyWhenAway: undefined as boolean | undefined,
  // useChat
  messages: [] as ChatMessage[],
  isMessagesError: false,
  refetchMessages: vi.fn(),
  deleteMutate: vi.fn().mockResolvedValue(undefined),
  // useSpeechToText
  speech: {
    isListening: false,
    transcript: "",
    isFinal: false,
    volume: -2,
    startListening: vi.fn(),
    stopListening: vi.fn(),
    cancelListening: vi.fn(),
  },
  // useTTS: stable functions, and the finished-reading callback it was given.
  tts: {
    speak: vi.fn<(id: number, text: string) => boolean>(() => true),
    stop: vi.fn(),
    isSpeaking: false,
    onFinished: undefined as ((id: number) => void) | undefined,
  },
  screenReaderEnabled: false,
  isFocused: true,
  // premium — "coachPro" (mic) stays on the pre-existing `hasVoice` flag;
  // "catalogSave" (the finder's "Get ideas for you" lock) is independent so
  // existing hasVoice-driven tests are unaffected.
  hasVoice: false,
  canSearchOnline: true,
  // navigation
  navigate: vi.fn(),
  // apiRequest
  apiRequest: vi.fn().mockResolvedValue(undefined),
  // Captured from the mocked BlockRenderer's onAction prop so tests can fire
  // an arbitrary action without a canned block.action.
  onAction: null as ((action: Record<string, unknown>) => void) | null,
  // Card taps (C2): the mocked BlockRenderer's reporter for the last block
  // drawn, bound to that block's message and position as the real one is.
  cardTap: null as ((control: string, itemIndex?: number) => void) | null,
  // Coach write cards: captured from the mocked BlockRenderer.
  onWriteCardEdit: null as
    | ((cardId: string, edits: Record<string, unknown>) => void)
    | null,
  // The plan-status check (usePlanCheck): known by default.
  planUnknown: false,
  recheckPlan: vi.fn(),
  // Captured from the mocked BlockRenderer's lockedFinderButtons.
  lockedFinderButtons: undefined as string[] | undefined,
  // Recipe finder: captured from the mocked BlockRenderer's onFinderAction.
  onFinderAction: null as ((a: unknown, label: string) => void) | null,
  // Finder idea cards: captured from the mocked BlockRenderer.
  onOpenFinderItem: null as ((item: unknown) => void) | null,
  onMakeFinderItem: null as ((item: unknown, flowId: string) => void) | null,
  makingFinderItemId: null as number | null | undefined,
  expiredFinderFlowIds: undefined as ReadonlySet<string> | undefined,
  makeSuggestion: vi.fn(),
  saveRecipe: vi.fn().mockResolvedValue({ id: 5 }),
  // ToastContext / useHaptics
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
  toastInfo: vi.fn(),
  hapticsNotification: vi.fn(),
  favouriteIds: [] as { recipeId: number; recipeType: string }[],
  toggleFavourite: vi.fn(),
  addFavourite: vi.fn(),
}));

// The camera button's send path (picker, compression, upload); the real
// modules load Expo's native runtime.
// `photo.busy` is the picker being open (a ref in the real hook, so no
// render); `photo.args` is what CoachChat passed, for its callbacks.
const photo = vi.hoisted(() => ({
  busy: false,
  args: null as { onIdle?: () => void } | null,
  sendFrom: vi.fn(),
}));
vi.mock("@/hooks/useCoachPhotoSend", () => {
  // One object for every render: the real hook's callbacks are stable.
  const value = {
    openPhotoChooser: vi.fn(),
    sendFrom: photo.sendFrom,
    isSendingPhoto: false,
    isPhotoBusy: () => photo.busy,
  };
  return {
    useCoachPhotoSend: (args: { onIdle?: () => void }) => {
      photo.args = args;
      return value;
    },
  };
});

vi.mock("@/hooks/useCoachStream", () => ({
  useCoachStream: (opts: {
    onDone: (fullText: string, blocks?: unknown[]) => void;
    onError: (message: string, code?: string) => void;
    notifyWhenAway?: boolean;
  }) => {
    state.onDone = opts.onDone;
    state.onError = opts.onError;
    state.notifyWhenAway = opts.notifyWhenAway;
    return {
      startStream: state.startStream,
      abortStream: state.abortStream,
      streamingContent: state.streamingContent,
      statusText: state.statusText,
      isStreaming: state.isStreaming,
      textStore: ((snap) => ({
        get: () => snap,
        subscribe: () => () => {},
        setContent: () => {},
        setStatus: () => {},
      }))({ content: state.streamingContent, status: state.statusText }),
    };
  },
}));

vi.mock("@/components/coach/MemoryRefsTag", () => ({
  default: ({ ids }: { ids: number[] }) => (
    <div data-testid="memory-refs">{ids.join(",")}</div>
  ),
}));

vi.mock("@/hooks/useChat", () => ({
  useChatMessages: () => ({
    data: state.messages,
    isError: state.isMessagesError,
    refetch: state.refetchMessages,
  }),
  useDeleteChatMessageForRetry: () => ({ mutateAsync: state.deleteMutate }),
  useSaveRecipeFromChat: () => ({
    mutateAsync: state.saveRecipe,
    isPending: false,
  }),
}));

vi.mock("@/hooks/useSpeechToText", () => ({
  useSpeechToText: () => state.speech,
}));

vi.mock("@/hooks/useTTS", () => ({
  useTTS: (options?: { onFinished?: (id: number) => void }) => {
    state.tts.onFinished = options?.onFinished;
    return {
      isSpeaking: state.tts.isSpeaking,
      speakingMessageId: null,
      speak: state.tts.speak,
      stop: state.tts.stop,
    };
  },
}));

vi.mock("@/hooks/useAccessibility", () => ({
  useAccessibility: () => ({
    reducedMotion: false,
    screenReaderEnabled: state.screenReaderEnabled,
  }),
}));

vi.mock("@/hooks/usePremiumFeatures", () => ({
  usePremiumFeature: (feature: string) =>
    feature === "catalogSave" ? state.canSearchOnline : state.hasVoice,
}));

vi.mock("@/hooks/usePlanCheck", () => ({
  usePlanCheck: () => ({
    planUnknown: state.planUnknown,
    recheckPlan: state.recheckPlan,
  }),
}));

vi.mock("@react-navigation/native", () => ({
  useNavigation: () => ({ navigate: state.navigate }),
  useIsFocused: () => state.isFocused,
}));

vi.mock("@/lib/query-client", () => ({
  apiRequest: (...args: unknown[]) => state.apiRequest(...args),
}));

vi.mock("@/hooks/useInspiredSuggestions", () => ({
  useMakeSuggestion: () => ({ mutateAsync: state.makeSuggestion }),
}));

vi.mock("@/context/ToastContext", () => ({
  useToast: () => ({
    success: state.toastSuccess,
    error: state.toastError,
    info: state.toastInfo,
    dismiss: vi.fn(),
  }),
}));

vi.mock("@/hooks/useHaptics", () => ({
  useHaptics: () => ({
    impact: vi.fn(),
    notification: state.hapticsNotification,
    selection: vi.fn(),
  }),
}));

// Thin CoachChatBase double: renders children + a Send button wired to onSend,
// and surfaces inlineBanner / streamingError so the limit/error branches show.
vi.mock("@/components/coach/CoachChatBase", () => ({
  CoachChatBase: ({
    children,
    inputText,
    onSend,
    onChangeText,
    streamingError,
    inlineBanner,
    inputAdornment,
    fieldAdornment,
    leadingAdornment,
    onFieldFocusChange,
    multilineInput,
    submitOnReturn,
  }: {
    children: React.ReactNode;
    inputText?: string;
    onSend: () => void;
    onChangeText: (t: string) => void;
    streamingError?: string | null;
    inlineBanner?: React.ReactNode;
    inputAdornment?: React.ReactNode;
    fieldAdornment?: React.ReactNode;
    leadingAdornment?: React.ReactNode;
    onFieldFocusChange?: (focused: boolean) => void;
    multilineInput?: boolean;
    submitOnReturn?: boolean;
  }) => (
    <div
      data-testid="chat-base"
      data-multiline-input={String(!!multilineInput)}
      data-submit-on-return={String(!!submitOnReturn)}
    >
      <button data-testid="send" onClick={() => onSend()}>
        send
      </button>
      <input
        data-testid="text-input"
        onChange={(e) => onChangeText(e.target.value)}
        onFocus={() => onFieldFocusChange?.(true)}
        onBlur={() => onFieldFocusChange?.(false)}
      />
      <div data-testid="leading-adornment">{leadingAdornment}</div>
      <div data-testid="input-text">{inputText}</div>
      {streamingError ? (
        <div data-testid="streaming-error">{streamingError}</div>
      ) : null}
      <div data-testid="field-adornment">{fieldAdornment}</div>
      <div data-testid="adornment">{inputAdornment}</div>
      <div data-testid="banner">{inlineBanner}</div>
      {children}
    </div>
  ),
}));

// Thin BlockRenderer double: exposes onAction / onQuickReply
// so tests can drive CoachChat's block handlers.
vi.mock("@/components/coach/blocks", () => ({
  default: ({
    block,
    onAction,
    onQuickReply,
    finder,
    isActive,
    onWriteCardEdit,
    onCardTap,
    messageId,
    blockIndex,
  }: {
    onCardTap?: (
      messageId: number,
      blockIndex: number,
      control: string,
      itemIndex?: number,
    ) => void;
    messageId?: number;
    blockIndex?: number;
    onWriteCardEdit?: (cardId: string, edits: Record<string, unknown>) => void;
    finder?: {
      lockedButtons?: string[];
      onAction?: (a: unknown, label: string) => void;
      onOpenItem?: (item: unknown) => void;
      onMakeItem?: (item: unknown, flowId: string) => void;
      makingItemId?: number | null;
      expiredFlowIds?: ReadonlySet<string>;
    };
    block: { type: string; [k: string]: unknown };
    isActive?: boolean;
    onAction?: (action: Record<string, unknown>) => void;
    onQuickReply?: (message: string, blockKey?: string) => void;
  }) => {
    // Captured so tests can fire an arbitrary action (not just the one fixed
    // block.action a given render was mounted with) via `state.onAction?.(...)`.
    state.onAction = onAction ?? null;
    if (onWriteCardEdit) state.onWriteCardEdit = onWriteCardEdit;
    state.cardTap =
      onCardTap && messageId !== undefined && blockIndex !== undefined
        ? (control, itemIndex) =>
            onCardTap(messageId, blockIndex, control, itemIndex)
        : null;
    state.onFinderAction = finder?.onAction ?? null;
    state.lockedFinderButtons = finder?.lockedButtons;
    state.onOpenFinderItem = finder?.onOpenItem ?? null;
    state.onMakeFinderItem = finder?.onMakeItem ?? null;
    state.makingFinderItemId = finder?.makingItemId;
    state.expiredFinderFlowIds = finder?.expiredFlowIds;
    return (
      <div
        data-testid={`block-${block.type}`}
        data-active={String(isActive)}
        data-status={block.status as string | undefined}
      >
        <button
          data-testid="block-action"
          onClick={() => onAction?.(block.action as Record<string, unknown>)}
        >
          action
        </button>
        <button
          data-testid="block-quick-reply"
          onClick={() => onQuickReply?.("a quick reply", "qk-1")}
        >
          quick-reply
        </button>
      </div>
    );
  },
}));

// Thin StreamingBubble double — presence proves the streamingFooter branch.
vi.mock("@/components/coach/StreamingBubble", () => ({
  LiveStreamingBubble: ({
    textStore,
    statusOverride,
    streamBlocks,
  }: {
    textStore: { get: () => { content: string; status: string } };
    statusOverride: string | null;
    streamBlocks: unknown[];
  }) => (
    <div
      data-testid="streaming-bubble"
      data-blocks={String(streamBlocks.length)}
    >
      {textStore.get().content}
      {statusOverride ?? textStore.get().status}
    </div>
  ),
  default: ({
    streamingContent,
    statusText,
    streamBlocks,
  }: {
    streamingContent: string;
    statusText: string;
    streamBlocks: unknown[];
  }) => (
    <div
      data-testid="streaming-bubble"
      data-blocks={String(streamBlocks.length)}
    >
      {streamingContent}
      {statusText}
    </div>
  ),
}));

// Thin ChatBubble double exposing onSpeak (retry-target / optimistic rendering).
vi.mock("@/components/ChatBubble", () => ({
  ChatBubble: ({ role, content }: { role: string; content: string }) => (
    <div data-testid={`bubble-${role}`}>{content}</div>
  ),
}));

vi.mock("@/components/UpgradeModal", () => ({
  UpgradeModal: ({ visible }: { visible: boolean }) =>
    visible ? <div data-testid="upgrade-modal" /> : null,
}));

vi.mock("@/components/recipe-chat/RecipeCard", () => ({
  RecipeCard: ({
    recipe,
    onSave,
    isSaved,
    isFavourited,
    onFavourite,
  }: {
    recipe: { title: string };
    onSave?: () => void;
    isSaved?: boolean;
    isFavourited?: boolean;
    onFavourite?: () => void;
  }) => (
    <>
      <button data-testid="generated-card" onClick={onSave}>
        {`${recipe.title}${isSaved ? " saved" : ""}`}
      </button>
      {onFavourite ? (
        <button data-testid="generated-heart" onClick={onFavourite}>
          {isFavourited ? "favourited" : "not favourited"}
        </button>
      ) : null}
    </>
  ),
}));

vi.mock("@/hooks/useFavouriteRecipes", () => ({
  useFavouriteRecipeIds: () => ({ data: { ids: state.favouriteIds } }),
  useToggleFavouriteRecipe: () => ({ mutate: state.toggleFavourite }),
  useAddFavouriteRecipe: () => state.addFavourite,
}));

vi.mock("@/components/coach/CoachMicButton", () => ({
  default: ({ onPress }: { onPress?: () => void }) => (
    <button data-testid="mic-button" onClick={onPress} />
  ),
}));

// Coach realtime voice (V3): the call hook (WebRTC in the real one) and the
// first-call notice's storage and sheet.
const voice = vi.hoisted(() => ({
  state: { status: "idle", minutesLeft: 0 } as {
    status: string;
    endReason?: string;
    minutesLeft: number;
  },
  nativeReady: false,
  status: { available: true, minutesLeftToday: 20 },
  start: vi.fn(async () => {}),
  stop: vi.fn(),
  onHandoff: null as
    | ((send: { content: string; regenerateOf?: number }) => void)
    | null,
  noticeSeen: null as string | null,
  setItem: vi.fn(async () => {}),
  confirm: vi.fn(),
}));

vi.mock("@/hooks/useCoachVoiceCall", () => ({
  useCoachVoiceCall: (opts: {
    onHandoff: (send: { content: string; regenerateOf?: number }) => void;
  }) => {
    voice.onHandoff = opts.onHandoff;
    return {
      state: voice.state,
      nativeReady: voice.nativeReady,
      start: voice.start,
      stop: voice.stop,
    };
  },
  fetchVoiceStatus: () => Promise.resolve(voice.status),
}));

vi.mock("@react-native-async-storage/async-storage", () => ({
  default: {
    getItem: () => Promise.resolve(voice.noticeSeen),
    setItem: (...args: unknown[]) => voice.setItem(...(args as [])),
  },
}));

vi.mock("@/components/ConfirmationModal", () => ({
  useConfirmationModal: () => ({
    confirm: voice.confirm,
    ConfirmationModal: () => <div data-testid="voice-notice-host" />,
    behindContentA11yProps: {},
  }),
}));

function makeMessage(overrides: Partial<ChatMessage>): ChatMessage {
  return {
    id: 1,
    conversationId: 1,
    role: "user",
    content: "hi",
    metadata: null,
    turnKey: null,
    createdAt: new Date("2024-01-01") as unknown as string,
    ...overrides,
  } as ChatMessage;
}

const warmUpHook = {
  sendWarmUp: vi.fn(),
  sendTextWarmUp: vi.fn(),
  getWarmUpId: vi.fn(() => null as string | null),
  reset: vi.fn(),
};

function renderCoachChat(
  props: Partial<React.ComponentProps<typeof CoachChat>> = {},
) {
  return renderComponent(
    <CoachChat
      conversationId={1}
      onCreateConversation={vi.fn().mockResolvedValue(99)}
      isCoachPro={false}
      warmUpHook={warmUpHook}
      {...props}
    />,
  );
}

function resetState() {
  state.startStream = vi.fn();
  state.abortStream = vi.fn();
  state.onDone = null;
  state.onError = null;
  state.streamingContent = "";
  state.statusText = "";
  state.isStreaming = false;
  state.messages = [];
  state.isMessagesError = false;
  state.refetchMessages = vi.fn();
  state.deleteMutate = vi.fn().mockResolvedValue(undefined);
  state.speech = {
    isListening: false,
    transcript: "",
    isFinal: false,
    volume: -2,
    startListening: vi.fn(),
    stopListening: vi.fn(),
    cancelListening: vi.fn(),
  };
  state.tts = {
    speak: vi.fn<(id: number, text: string) => boolean>(() => true),
    stop: vi.fn(),
    isSpeaking: false,
    onFinished: undefined,
  };
  state.screenReaderEnabled = false;
  state.isFocused = true;
  state.hasVoice = false;
  state.canSearchOnline = true;
  state.navigate = vi.fn();
  state.apiRequest = vi.fn().mockResolvedValue(undefined);
  state.onAction = null;
  state.onFinderAction = null;
  state.planUnknown = false;
  state.recheckPlan = vi.fn();
  state.lockedFinderButtons = undefined;
  state.saveRecipe = vi.fn().mockResolvedValue({ id: 5 });
  state.onOpenFinderItem = null;
  state.onMakeFinderItem = null;
  state.makingFinderItemId = undefined;
  state.expiredFinderFlowIds = undefined;
  state.makeSuggestion = vi.fn();
  state.toastSuccess = vi.fn();
  state.toastError = vi.fn();
  state.toastInfo = vi.fn();
  state.favouriteIds = [];
  state.toggleFavourite = vi.fn();
  state.addFavourite = vi.fn();
  state.hapticsNotification = vi.fn();
  warmUpHook.sendWarmUp.mockClear();
  warmUpHook.sendTextWarmUp.mockClear();
  warmUpHook.reset.mockClear();
  warmUpHook.getWarmUpId.mockReturnValue(null);
  voice.state = { status: "idle", minutesLeft: 0 };
  voice.nativeReady = false;
  voice.status = { available: true, minutesLeftToday: 20 };
  voice.start = vi.fn(async () => {});
  voice.stop = vi.fn();
  voice.onHandoff = null;
  voice.noticeSeen = null;
  voice.setItem = vi.fn(async () => {});
  voice.confirm = vi.fn();
  photo.busy = false;
  photo.args = null;
}

beforeEach(() => {
  vi.clearAllMocks();
  resetState();
  clearCardTaps();
});

// ── handleSend branches ──────────────────────────────────────────────────────
describe("CoachChat — handleSend", () => {
  it("ignores send with empty/whitespace input", () => {
    renderCoachChat({ conversationId: 1 });
    fireEvent.click(screen.getByTestId("send"));
    expect(state.startStream).not.toHaveBeenCalled();
  });

  it("starts a stream with non-empty input when a conversation exists", () => {
    renderCoachChat({ conversationId: 7 });
    fireEvent.change(screen.getByTestId("text-input"), {
      target: { value: "what should I eat" },
    });
    fireEvent.click(screen.getByTestId("send"));
    expect(state.startStream).toHaveBeenCalledWith(7, "what should I eat", {
      warmUpId: null,
      writeCards: true,
    });
  });

  it("does not start a stream while already streaming", () => {
    state.isStreaming = true;
    renderCoachChat({ conversationId: 7 });
    fireEvent.change(screen.getByTestId("text-input"), {
      target: { value: "hello" },
    });
    fireEvent.click(screen.getByTestId("send"));
    expect(state.startStream).not.toHaveBeenCalled();
  });

  it("creates a conversation first when conversationId is null", async () => {
    const onCreateConversation = vi.fn().mockResolvedValue(55);
    renderCoachChat({ conversationId: null, onCreateConversation });
    fireEvent.change(screen.getByTestId("text-input"), {
      target: { value: "new convo" },
    });
    await act(async () => {
      fireEvent.click(screen.getByTestId("send"));
    });
    expect(onCreateConversation).toHaveBeenCalled();
    expect(state.startStream).toHaveBeenCalledWith(55, "new convo", {
      warmUpId: null,
      writeCards: true,
    });
  });

  // Coach chat audit 2026-11-24 (M20): a second tap while the first send was
  // still creating the conversation used to create a second one.
  it("refuses a second send while the first is still creating the conversation", async () => {
    let finishCreate!: (id: number) => void;
    const onCreateConversation = vi.fn(
      () => new Promise<number>((resolve) => (finishCreate = resolve)),
    );
    renderCoachChat({ conversationId: null, onCreateConversation });
    fireEvent.change(screen.getByTestId("text-input"), {
      target: { value: "first" },
    });
    await act(async () => {
      fireEvent.click(screen.getByTestId("send"));
    });
    fireEvent.change(screen.getByTestId("text-input"), {
      target: { value: "second" },
    });
    await act(async () => {
      fireEvent.click(screen.getByTestId("send"));
    });
    expect(onCreateConversation).toHaveBeenCalledTimes(1);
    // The refused text stays in the input.
    expect(screen.getByTestId("input-text").textContent).toBe("second");

    await act(async () => {
      finishCreate(55);
    });
    expect(state.startStream).toHaveBeenCalledTimes(1);
    expect(state.startStream).toHaveBeenCalledWith(
      55,
      "first",
      expect.anything(),
    );
  });

  it("aborts the send when conversation creation fails, restores the typed text, and shows a visible error", async () => {
    const onCreateConversation = vi.fn().mockRejectedValue(new Error("boom"));
    renderCoachChat({ conversationId: null, onCreateConversation });
    fireEvent.change(screen.getByTestId("text-input"), {
      target: { value: "new convo" },
    });
    await act(async () => {
      fireEvent.click(screen.getByTestId("send"));
    });
    expect(state.startStream).not.toHaveBeenCalled();
    // The optimistic bubble/input clear must not eat the user's message —
    // the typed text comes back so they can retry without retyping it.
    expect(screen.getByTestId("input-text").textContent).toBe("new convo");
    // A bare catch that only clears the optimistic bubble leaves the user
    // with no explanation at all — this must surface visibly.
    expect(screen.getByTestId("streaming-error").textContent).toBe(
      "Couldn't start the conversation. Please try again.",
    );
  });

  it("uses the warm-up id and resets warm-up state when isCoachPro", () => {
    warmUpHook.getWarmUpId.mockReturnValue("warm-123");
    renderCoachChat({ conversationId: 7, isCoachPro: true });
    fireEvent.change(screen.getByTestId("text-input"), {
      target: { value: "pro message" },
    });
    fireEvent.click(screen.getByTestId("send"));
    expect(state.startStream).toHaveBeenCalledWith(7, "pro message", {
      warmUpId: "warm-123",
      writeCards: true,
    });
    expect(warmUpHook.reset).toHaveBeenCalled();
  });
});

// ── handleChangeText warm-up branch ──────────────────────────────────────────
// iOS offered no Paste in the Coach Pro input's long-press menu while
// RecipeChef's multiline input did (user report on device, 2026-09-30). Coach
// Pro now uses a multiline input like RecipeChef and the Coach overlay, and
// Return still sends, as it did single-line.
describe("CoachChat — input", () => {
  it("is multiline and Return still sends", () => {
    renderCoachChat({ conversationId: 7 });
    const base = screen.getByTestId("chat-base");
    expect(base.getAttribute("data-multiline-input")).toBe("true");
    expect(base.getAttribute("data-submit-on-return")).toBe("true");
  });
});

describe("CoachChat — handleChangeText", () => {
  it("sends a text warm-up only when isCoachPro", () => {
    renderCoachChat({ isCoachPro: true });
    fireEvent.change(screen.getByTestId("text-input"), {
      target: { value: "typing" },
    });
    expect(warmUpHook.sendTextWarmUp).toHaveBeenCalledWith("typing");
  });

  it("skips text warm-up when not isCoachPro", () => {
    renderCoachChat({ isCoachPro: false });
    fireEvent.change(screen.getByTestId("text-input"), {
      target: { value: "typing" },
    });
    expect(warmUpHook.sendTextWarmUp).not.toHaveBeenCalled();
  });
});

// ── streamingError branch via onError (non-limit) ────────────────────────────
describe("CoachChat — stream error", () => {
  it("renders static copy (never the raw message) for a non-limit stream error", () => {
    renderCoachChat();
    act(() => {
      // Raw server body must NOT reach the UI — only static copy is rendered.
      state.onError?.("500: server exploded", "INTERNAL_ERROR");
    });
    const banner = screen.getByTestId("streaming-error");
    expect(banner).toBeTruthy();
    expect(banner.textContent).toBe("Something went wrong. Please try again.");
    expect(banner.textContent).not.toContain("server exploded");
  });
  // Coach chat audit 2026-11-24 (L39).
  it("uses the code's own copy when there is one", () => {
    renderCoachChat();
    act(() => {
      state.onError?.("429: slow down", "RATE_LIMITED");
    });
    expect(screen.getByTestId("streaming-error").textContent).toMatch(
      /too fast/i,
    );
  });

  // Coach chat audit 2026-11-24 (M19): the question used to be gone from
  // the screen and from the input after a failed send.
  it("puts the question back in the input when a send fails unsaved", async () => {
    renderCoachChat({ conversationId: 7 });
    fireEvent.change(screen.getByTestId("text-input"), {
      target: { value: "How much protein?" },
    });
    fireEvent.click(screen.getByTestId("send"));
    expect(screen.getByTestId("input-text").textContent).toBe("");
    await act(async () => {
      state.onError?.("Network error");
    });
    expect(screen.getByTestId("input-text").textContent).toBe(
      "How much protein?",
    );
  });

  it("does not overwrite what was typed after the failed send", async () => {
    renderCoachChat({ conversationId: 7 });
    fireEvent.change(screen.getByTestId("text-input"), {
      target: { value: "first" },
    });
    fireEvent.click(screen.getByTestId("send"));
    fireEvent.change(screen.getByTestId("text-input"), {
      target: { value: "typing again" },
    });
    await act(async () => {
      state.onError?.("Network error");
    });
    expect(screen.getByTestId("input-text").textContent).toBe("typing again");
  });
});

// ── history-load error branch ────────────────────────────────────────────────
describe("CoachChat — history load error", () => {
  it("shows an error + retry when the history fetch fails on an empty thread", () => {
    state.isMessagesError = true;
    state.messages = [];
    renderCoachChat({ conversationId: 7 });
    expect(screen.getByText(/couldn.t load this conversation/i)).toBeTruthy();
    expect(
      screen.getByRole("button", { name: /retry loading conversation/i }),
    ).toBeTruthy();
  });

  it("refetches when the retry button is pressed", () => {
    state.isMessagesError = true;
    state.messages = [];
    renderCoachChat({ conversationId: 7 });
    fireEvent.click(
      screen.getByRole("button", { name: /retry loading conversation/i }),
    );
    expect(state.refetchMessages).toHaveBeenCalledTimes(1);
  });

  it("does not show the history error for a genuinely empty new conversation", () => {
    state.isMessagesError = false;
    state.messages = [];
    renderCoachChat({ conversationId: 7 });
    expect(screen.queryByText(/couldn.t load this conversation/i)).toBeNull();
    expect(
      screen.queryByRole("button", { name: /retry loading conversation/i }),
    ).toBeNull();
  });

  it("does not show the history error when cached messages exist despite an error", () => {
    state.isMessagesError = true;
    state.messages = [makeMessage({ id: 1, role: "user", content: "hi" })];
    renderCoachChat({ conversationId: 7 });
    expect(screen.queryByText(/couldn.t load this conversation/i)).toBeNull();
  });
});

// ── onDone branch ────────────────────────────────────────────────────────────
describe("CoachChat — onDone", () => {
  it("does not throw when stream completes with blocks", () => {
    renderCoachChat({ conversationId: 7 });
    // Start a stream so activeConvIdRef is set, then complete it.
    fireEvent.change(screen.getByTestId("text-input"), {
      target: { value: "do it" },
    });
    fireEvent.click(screen.getByTestId("send"));
    act(() => {
      state.onDone?.("done text", [
        {
          type: "action_card",
          title: "t",
          subtitle: "s",
          actionLabel: "go",
          action: { type: "set_goal", goalType: "calories" },
        },
      ]);
    });
    // streamBlocks now populated → streamingFooter renders even when not streaming.
    expect(screen.getByTestId("streaming-bubble")).toBeTruthy();
  });

  it("handles onDone with no blocks", () => {
    renderCoachChat({ conversationId: 7 });
    act(() => {
      state.onDone?.("done text", []);
    });
    expect(screen.queryByTestId("streaming-bubble")).toBeNull();
  });
});

// ── messageBlocks memo + renderItem ──────────────────────────────────────────
describe("CoachChat — message rendering", () => {
  it("renders assistant message blocks from valid metadata", () => {
    state.messages = [
      makeMessage({ id: 1, role: "user", content: "hi" }),
      makeMessage({
        id: 2,
        role: "assistant",
        content: "here",
        metadata: {
          blocks: [
            {
              type: "action_card",
              title: "Log it",
              subtitle: "now",
              actionLabel: "Log",
              action: {
                type: "log_food",
                description: "oats",
                calories: 100,
                protein: 5,
                carbs: 10,
                fat: 2,
              },
            },
          ],
        } as unknown as ChatMessage["metadata"],
      }),
    ];
    renderCoachChat();
    expect(screen.getByTestId("block-action_card")).toBeTruthy();
  });

  it("ignores messages whose metadata.blocks is not an array", () => {
    state.messages = [
      makeMessage({
        id: 3,
        role: "assistant",
        content: "x",
        metadata: { blocks: "not-array" } as unknown as ChatMessage["metadata"],
      }),
    ];
    renderCoachChat();
    expect(screen.queryByTestId("block-action_card")).toBeNull();
  });

  it("renders an optimistic user bubble after sending", () => {
    renderCoachChat({ conversationId: 7 });
    fireEvent.change(screen.getByTestId("text-input"), {
      target: { value: "optimistic text" },
    });
    fireEvent.click(screen.getByTestId("send"));
    expect(screen.getByText("optimistic text")).toBeTruthy();
  });

  it("renders a retry button for the last assistant message when not streaming", () => {
    state.messages = [
      makeMessage({ id: 1, role: "user", content: "q" }),
      makeMessage({ id: 2, role: "assistant", content: "a" }),
    ];
    renderCoachChat();
    expect(
      screen.getByRole("button", { name: /regenerate response/i }),
    ).toBeTruthy();
  });

  it("does not render a retry button when last message is from the user", () => {
    state.messages = [
      makeMessage({ id: 1, role: "assistant", content: "a" }),
      makeMessage({ id: 2, role: "user", content: "q" }),
    ];
    renderCoachChat();
    expect(
      screen.queryByRole("button", { name: /regenerate response/i }),
    ).toBeNull();
  });
});

// ── handleRetry branches ─────────────────────────────────────────────────────
describe("CoachChat — handleRetry", () => {
  function assistantThenUser() {
    state.messages = [
      makeMessage({ id: 1, role: "user", content: "the question" }),
      makeMessage({ id: 2, role: "assistant", content: "the answer" }),
    ];
  }

  // Owner decision 2026-11-30 (Regenerate is free): the server replaces the
  // exchange in the step that admits the resend, so the app deletes nothing
  // itself — a refused resend can no longer leave the reply deleted.
  it("re-sends the last question as a Regenerate of it, with no delete of its own", async () => {
    assistantThenUser();
    renderCoachChat({ conversationId: 7 });
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: /regenerate response/i }),
      );
    });
    expect(state.deleteMutate).not.toHaveBeenCalled();
    expect(state.startStream).toHaveBeenCalledWith(
      7,
      "the question",
      expect.objectContaining({ regenerateOf: 1 }),
    );
  });

  it("a plain send carries no regenerateOf (control)", async () => {
    assistantThenUser();
    renderCoachChat({ conversationId: 7 });
    fireEvent.change(screen.getByTestId("text-input"), {
      target: { value: "next question" },
    });
    fireEvent.click(screen.getByTestId("send"));
    expect(state.startStream).toHaveBeenCalledWith(
      7,
      "next question",
      expect.not.objectContaining({ regenerateOf: expect.anything() }),
    );
  });

  // Coach chat audit 2026-11-24 (M21): the stored text of a photo turn is a
  // placeholder, so Regenerate would delete the food card and resend nothing.
  it.each(["Sent a photo", "Scanned a barcode"])(
    "offers no Regenerate under a turn whose text is %s",
    (content) => {
      state.messages = [
        makeMessage({ id: 1, role: "user", content }),
        makeMessage({ id: 2, role: "assistant", content: "a food card" }),
      ];
      renderCoachChat({ conversationId: 7 });
      expect(
        screen.queryByRole("button", { name: /regenerate response/i }),
      ).toBeNull();
    },
  );

  // A refused resend left the exchange saved on the server: the error path
  // re-reads the chat to bring it back, and the question is not also put
  // back in the input (it is still on screen).
  it("a refused Regenerate re-reads the chat and releases the turn guard", async () => {
    assistantThenUser();
    const { QueryClient } = await import("@tanstack/react-query");
    const invalidate = vi.spyOn(QueryClient.prototype, "invalidateQueries");
    renderCoachChat({ conversationId: 7 });
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: /regenerate response/i }),
      );
    });
    await act(async () => {
      state.onError?.("429: limit", "DAILY_LIMIT_REACHED");
    });
    expect(invalidate).toHaveBeenCalledWith({
      queryKey: ["/api/chat/conversations/7/messages"],
    });
    invalidate.mockRestore();
    expect((screen.getByTestId("text-input") as HTMLInputElement).value).toBe(
      "",
    );

    // The guard held while the rows left the screen is released.
    fireEvent.change(screen.getByTestId("text-input"), {
      target: { value: "next question" },
    });
    fireEvent.click(screen.getByTestId("send"));
    expect(state.startStream).toHaveBeenCalledWith(
      7,
      "next question",
      expect.anything(),
    );
  });

  it("does nothing when there are fewer than two messages", async () => {
    // Single assistant message: retry button shows (last is assistant) but
    // handleRetry guards on messages.length < 2.
    state.messages = [makeMessage({ id: 1, role: "assistant", content: "a" })];
    renderCoachChat({ conversationId: 7 });
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: /regenerate response/i }),
      );
    });
    expect(state.startStream).not.toHaveBeenCalled();
  });
});

// ── handleBlockAction branches ───────────────────────────────────────────────
describe("CoachChat — handleBlockAction", () => {
  function renderWithBlock(action: Record<string, unknown>) {
    state.messages = [
      makeMessage({
        id: 9,
        role: "assistant",
        content: "with block",
        metadata: {
          blocks: [
            {
              type: "action_card",
              title: "T",
              subtitle: "S",
              actionLabel: "Go",
              action,
            },
          ],
        } as unknown as ChatMessage["metadata"],
      }),
    ];
    renderCoachChat({ conversationId: 7 });
  }

  // Re-sending "Please log: …" only drew another unsaved proposal from the
  // coach's log tool, which then pointed back at Quick Log — a loop. The card
  // now opens Quick Log with the food filled in (2026-11-08).
  it("log_food action opens Quick Log with the food filled in", () => {
    renderWithBlock({
      type: "log_food",
      description: "an apple",
      calories: 95,
      protein: 0,
      carbs: 25,
      fat: 0,
    });
    fireEvent.click(screen.getByTestId("block-action"));
    expect(state.navigate).toHaveBeenCalledWith("QuickLog", {
      initialText: "an apple",
    });
    expect(state.startStream).not.toHaveBeenCalled();
  });

  // Each row: [screen, params-on-block, expected-navigate-args].
  // Some screen branches forward `params` as a 2nd navigate arg (even when
  // undefined); param-less branches call navigate(screen) with no 2nd arg.
  it.each<[string, Record<string, unknown> | undefined, unknown[]]>([
    [
      "NutritionDetail",
      { barcode: "123" },
      ["NutritionDetail", { barcode: "123" }],
    ],
    [
      "FeaturedRecipeDetail",
      { recipeId: 1 },
      ["FeaturedRecipeDetail", { recipeId: 1 }],
    ],
    [
      "RecipeChat",
      { conversationId: 2 },
      ["RecipeChat", { conversationId: 2 }],
    ],
    ["Scan", undefined, ["Scan", undefined]],
    ["RecipeBrowserModal", undefined, ["RecipeBrowser", undefined]],
    ["QuickLog", undefined, ["QuickLog"]],
    ["DailyNutritionDetail", undefined, ["DailyNutritionDetail"]],
    ["GoalSetup", undefined, ["GoalSetup"]],
    // The AI's "*Modal" screen names open the Coach-stack routes.
    ["GroceryListsModal", undefined, ["GroceryLists"]],
    ["PantryModal", undefined, ["Pantry"]],
    ["CookbookListModal", undefined, ["CookbookList"]],
  ])("navigate action routes to %s", (screenName, params, expectedArgs) => {
    renderWithBlock({ type: "navigate", screen: screenName, params });
    fireEvent.click(screen.getByTestId("block-action"));
    expect(state.navigate).toHaveBeenCalledWith(...expectedArgs);
  });

  it("add_meal_plan navigates to RecipeBrowser with parsed plan days", () => {
    renderWithBlock({ type: "add_meal_plan", plan: [] });
    fireEvent.click(screen.getByTestId("block-action"));
    expect(state.navigate).toHaveBeenCalledWith("RecipeBrowser", {
      planDays: [],
    });
  });

  it("add_grocery_list navigates to GroceryLists", () => {
    renderWithBlock({ type: "add_grocery_list", items: [] });
    fireEvent.click(screen.getByTestId("block-action"));
    expect(state.navigate).toHaveBeenCalledWith("GroceryLists");
  });

  it("add_allergy opens the dietary profile with that allergen picked", () => {
    renderWithBlock({ type: "add_allergy", allergen: "shellfish" });
    fireEvent.click(screen.getByTestId("block-action"));
    expect(state.navigate).toHaveBeenCalledWith("EditDietaryProfile", {
      addAllergen: "shellfish",
    });
  });

  it("set_goal navigates to GoalSetup", () => {
    renderWithBlock({ type: "set_goal", goalType: "calories" });
    fireEvent.click(screen.getByTestId("block-action"));
    expect(state.navigate).toHaveBeenCalledWith("GoalSetup");
  });
});

// ── handleQuickReply ─────────────────────────────────────────────────────────
describe("CoachChat — quick reply", () => {
  it("quick reply triggers a send", () => {
    state.messages = [
      makeMessage({
        id: 12,
        role: "assistant",
        content: "qr",
        metadata: {
          blocks: [{ type: "quick_replies", options: [] }],
        } as unknown as ChatMessage["metadata"],
      }),
    ];
    renderCoachChat({ conversationId: 7 });
    fireEvent.click(screen.getByTestId("block-quick-reply"));
    expect(state.startStream).toHaveBeenCalledWith(
      7,
      "a quick reply",
      expect.anything(),
    );
  });

  // Coach chat audit 2026-11-24 (M22): a chip tapped while a reply streams
  // used to be marked used although nothing was sent.
  it("a quick reply tapped while a reply is streaming sends nothing", () => {
    state.isStreaming = true;
    state.messages = [
      makeMessage({
        id: 12,
        role: "assistant",
        content: "qr",
        metadata: {
          blocks: [{ type: "quick_replies", options: [] }],
        } as unknown as ChatMessage["metadata"],
      }),
    ];
    renderCoachChat({ conversationId: 7 });
    fireEvent.click(screen.getByTestId("block-quick-reply"));
    expect(state.startStream).not.toHaveBeenCalled();
  });
});

// ── streamingFooter branches ─────────────────────────────────────────────────
// Coach chat audit 2026-11-24 (M24): the host holds its thread controls
// while a turn is on its way.
describe("CoachChat — onTurnBusyChange", () => {
  it("reports idle when nothing is on its way", () => {
    const onTurnBusyChange = vi.fn();
    renderCoachChat({ conversationId: 7, onTurnBusyChange });
    expect(onTurnBusyChange).toHaveBeenLastCalledWith(false);
  });

  // The first send: the reply has not started, but the turn has.
  it("reports busy while the first send is still creating the conversation", async () => {
    let finishCreate!: (id: number) => void;
    const onCreateConversation = vi.fn(
      () => new Promise<number>((resolve) => (finishCreate = resolve)),
    );
    const onTurnBusyChange = vi.fn();
    renderCoachChat({
      conversationId: null,
      onCreateConversation,
      onTurnBusyChange,
    });
    fireEvent.change(screen.getByTestId("text-input"), {
      target: { value: "first" },
    });
    await act(async () => {
      fireEvent.click(screen.getByTestId("send"));
    });
    expect(onTurnBusyChange).toHaveBeenLastCalledWith(true);

    await act(async () => {
      finishCreate(55);
    });
    // isStreaming is a test double here and stays false, so the turn reads
    // idle again once the create is done.
    expect(onTurnBusyChange).toHaveBeenLastCalledWith(false);
  });

  it("reports busy while a reply streams", () => {
    state.isStreaming = true;
    const onTurnBusyChange = vi.fn();
    renderCoachChat({ conversationId: 7, onTurnBusyChange });
    expect(onTurnBusyChange).toHaveBeenLastCalledWith(true);
  });
});

describe("CoachChat — streamingFooter", () => {
  it("renders the streaming bubble while streaming", () => {
    state.isStreaming = true;
    state.streamingContent = "partial...";
    renderCoachChat();
    expect(screen.getByTestId("streaming-bubble")).toBeTruthy();
  });

  it("does not render the streaming bubble when idle with no blocks", () => {
    state.isStreaming = false;
    renderCoachChat();
    expect(screen.queryByTestId("streaming-bubble")).toBeNull();
  });
});

// ── mic adornment branch (hasVoice) ──────────────────────────────────────────
describe("CoachChat — mic adornment", () => {
  it("renders the mic button when voice is available", () => {
    state.hasVoice = true;
    renderCoachChat();
    expect(screen.getByTestId("mic-button")).toBeTruthy();
  });

  it("omits the mic button when voice is unavailable", () => {
    state.hasVoice = false;
    renderCoachChat();
    expect(screen.queryByTestId("mic-button")).toBeNull();
  });
});

// ── speech-driven effects ────────────────────────────────────────────────────
describe("CoachChat — speech effects", () => {
  // The field mic dictates like Apple's dictation (owner 2026-12-15): the
  // words land in the field and the user sends. Only hands-free sends by
  // itself (its tests below).
  it("does not send when speech finalizes with hands-free off", () => {
    state.hasVoice = true;
    state.speech = {
      ...state.speech,
      isFinal: true,
      transcript: "spoken text",
    };
    renderCoachChat({ conversationId: 7 });
    expect(state.startStream).not.toHaveBeenCalled();
  });

  it("with hands-free off, the chat does not copy the transcript over the field", () => {
    state.hasVoice = true;
    state.speech = {
      ...state.speech,
      isListening: true,
      transcript: "interim",
    };
    renderCoachChat({ conversationId: 7, isCoachPro: true });
    expect(warmUpHook.sendWarmUp).not.toHaveBeenCalled();
  });

  it("the Coach Pro mic starts dictation", () => {
    state.hasVoice = true;
    renderCoachChat({ conversationId: 7, isCoachPro: true });
    fireEvent.click(screen.getByTestId("mic-button"));
    expect(state.speech.startListening).toHaveBeenCalledOnce();
  });
});

// ── hands-free turn-taking (Coach roadmap V2) ────────────────────────────────
describe("CoachChat — hands-free", () => {
  const START = "Start hands-free conversation";
  const ui = () => (
    <CoachChat
      conversationId={7}
      onCreateConversation={vi.fn().mockResolvedValue(99)}
      isCoachPro
      warmUpHook={warmUpHook}
    />
  );
  /** Change what the speech recognizer reports and re-render. */
  const speech = (
    view: ReturnType<typeof renderComponent>,
    change: Partial<typeof state.speech> & {
      error?: string | null;
      errorKind?: string | null;
    },
  ) => {
    state.speech = { ...state.speech, ...change };
    // As the real hook does.
    act(() => setMicLive(state.speech.isListening));
    view.rerender(ui());
  };
  afterEach(() => setMicLive(false));
  /** Start the loop and let the microphone open. */
  const begin = () => {
    state.hasVoice = true;
    const view = renderComponent(ui());
    fireEvent.click(screen.getByLabelText(START));
    speech(view, { isListening: true });
    return view;
  };
  /** The user says something and the recognizer ends. */
  const say = (view: ReturnType<typeof renderComponent>, text: string) => {
    speech(view, { isFinal: true, transcript: text });
    speech(view, { isListening: false });
  };

  // Asked aloud, the loop is listening again when the user taps, and the
  // send path refuses while the mic is open.
  it("Open scanner stops the loop, then scans once the mic has closed", () => {
    state.messages = [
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
    ] as unknown as typeof state.messages;
    const view = begin();
    photo.sendFrom.mockClear();
    act(() => state.onAction?.({ type: "open_scanner" }));
    expect(state.speech.cancelListening).toHaveBeenCalledOnce();
    expect(photo.sendFrom).not.toHaveBeenCalled();
    speech(view, { isListening: false });
    expect(photo.sendFrom).toHaveBeenCalledExactlyOnceWith("scan");
  });

  it("is offered beside the mic to a user with voice", () => {
    state.hasVoice = true;
    renderComponent(ui());
    expect(screen.getByLabelText(START)).toBeDefined();
    expect(screen.queryByText("Hands-free")).toBeNull();
  });

  it("is not offered without voice, or while a screen reader is on", () => {
    renderComponent(ui());
    expect(screen.queryByLabelText(START)).toBeNull();
    state.hasVoice = true;
    state.screenReaderEnabled = true;
    renderComponent(ui());
    expect(screen.queryByLabelText(START)).toBeNull();
  });

  it("opens the microphone and says it is listening", () => {
    begin();
    expect(state.speech.startListening).toHaveBeenCalledOnce();
    expect(screen.getByText("Listening…")).toBeDefined();
  });

  it("sends what was heard, reads the reply aloud, then listens again", () => {
    const view = begin();
    say(view, "log an apple");
    expect(state.startStream).toHaveBeenCalledExactlyOnceWith(
      7,
      "log an apple",
      expect.anything(),
    );
    expect(screen.getByText("Thinking…")).toBeDefined();

    act(() => state.onDone?.("Logged. Anything else?"));
    expect(state.tts.speak).toHaveBeenCalledExactlyOnceWith(
      -2,
      "Logged. Anything else?",
    );
    expect(screen.getByText("Speaking…")).toBeDefined();
    // The microphone stays shut while the reply is read.
    expect(state.speech.startListening).toHaveBeenCalledOnce();

    act(() => state.tts.onFinished?.(-2));
    expect(state.speech.startListening).toHaveBeenCalledTimes(2);
    expect(screen.getByText("Listening…")).toBeDefined();
  });

  it("does not read replies aloud when hands-free is off", () => {
    state.hasVoice = true;
    state.speech = { ...state.speech, isFinal: true, transcript: "hello" };
    renderComponent(ui());
    act(() => state.onDone?.("Hi there."));
    expect(state.tts.speak).not.toHaveBeenCalled();
  });

  it("ignores another reading finishing", () => {
    const view = begin();
    say(view, "log an apple");
    act(() => state.onDone?.("Logged."));
    act(() => state.tts.onFinished?.(42));
    expect(state.speech.startListening).toHaveBeenCalledOnce();
  });

  it("stops from the Stop button and closes the microphone", () => {
    begin();
    fireEvent.click(screen.getByLabelText("Stop hands-free"));
    expect(state.speech.cancelListening).toHaveBeenCalledOnce();
    // Not stop(): that would deliver the half-heard words as a turn.
    expect(state.speech.stopListening).not.toHaveBeenCalled();
    expect(screen.queryByText("Hands-free")).toBeNull();
    expect(state.toastInfo).not.toHaveBeenCalled();
  });

  it("stops when the user starts typing", () => {
    begin();
    fireEvent.change(screen.getByTestId("text-input"), {
      target: { value: "a" },
    });
    expect(state.speech.cancelListening).toHaveBeenCalledOnce();
    // Not stop(): that would deliver the half-heard words as a turn.
    expect(state.speech.stopListening).not.toHaveBeenCalled();
    expect(screen.queryByText("Hands-free")).toBeNull();
  });

  it("stops when the user sends the half-heard words by hand", () => {
    const view = begin();
    // The interim transcript fills the message box; the user taps Send.
    speech(view, { transcript: "log an app" });
    fireEvent.click(screen.getByTestId("send"));
    expect(state.startStream).toHaveBeenCalledExactlyOnceWith(
      7,
      "log an app",
      expect.anything(),
    );
    expect(state.speech.cancelListening).toHaveBeenCalledOnce();
    // Not stop(): that would deliver the half-heard words as a turn.
    expect(state.speech.stopListening).not.toHaveBeenCalled();
    expect(screen.queryByText("Hands-free")).toBeNull();
    // That reply is not read aloud: the loop is over.
    act(() => state.onDone?.("Logged."));
    expect(state.tts.speak).not.toHaveBeenCalled();
  });

  it("stops quietly, with a line saying why, when nothing was said", () => {
    const view = begin();
    speech(view, {
      isListening: false,
      error: "No speech detected. Please try again.",
      errorKind: "no-speech",
    });
    expect(screen.queryByText("Hands-free")).toBeNull();
    expect(state.toastError).not.toHaveBeenCalled();
    expect(state.toastInfo).toHaveBeenCalledExactlyOnceWith(
      "Hands-free stopped: I didn't hear anything.",
    );
    expect(state.startStream).not.toHaveBeenCalled();
  });

  it("still shows the no-speech error for a plain tap on the mic", () => {
    state.hasVoice = true;
    const view = renderComponent(ui());
    fireEvent.click(screen.getByTestId("mic-button"));
    speech(view, {
      error: "No speech detected. Please try again.",
      errorKind: "no-speech",
    });
    expect(state.toastError).toHaveBeenCalledExactlyOnceWith(
      "No speech detected. Please try again.",
    );
  });

  it("stops when the reply fails, leaving the chat's own error to say so", () => {
    const view = begin();
    say(view, "log an apple");
    act(() => state.onError?.("500: boom"));
    expect(screen.queryByText("Hands-free")).toBeNull();
    expect(screen.getByTestId("streaming-error")).toBeDefined();
    expect(state.toastInfo).not.toHaveBeenCalled();
    expect(state.tts.speak).not.toHaveBeenCalled();
  });

  it("stops when the spoken reply is cut off", () => {
    const view = begin();
    say(view, "log an apple");
    act(() => state.onDone?.("A long reply."));
    state.tts.isSpeaking = true;
    view.rerender(ui());
    state.tts.isSpeaking = false;
    view.rerender(ui());
    expect(screen.queryByText("Hands-free")).toBeNull();
    expect(state.speech.startListening).toHaveBeenCalledOnce();
  });

  it("listens again after a reply with nothing to read", () => {
    const view = begin();
    state.tts.speak = vi.fn(() => false);
    say(view, "log an apple");
    act(() => state.onDone?.("```coach_blocks\n[]\n```"));
    expect(state.speech.startListening).toHaveBeenCalledTimes(2);
    expect(screen.getByText("Listening…")).toBeDefined();
  });

  it("keeps waiting when another send is turned away mid-turn", () => {
    const view = begin();
    say(view, "log an apple");
    // A tap on Send with nothing typed is refused; the heard turn is not.
    fireEvent.click(screen.getByTestId("send"));
    expect(screen.getByText("Thinking…")).toBeDefined();
    act(() => state.onDone?.("Logged."));
    expect(state.tts.speak).toHaveBeenCalledOnce();
  });

  it("stops when the chat is no longer the screen in front", () => {
    const view = begin();
    state.isFocused = false;
    view.rerender(ui());
    expect(state.speech.cancelListening).toHaveBeenCalledOnce();
    expect(screen.queryByText("Hands-free")).toBeNull();
  });

  it("cannot be started while a reply is on its way", () => {
    state.hasVoice = true;
    state.isStreaming = true;
    renderComponent(ui());
    fireEvent.click(screen.getByLabelText(START));
    expect(state.speech.startListening).not.toHaveBeenCalled();
  });
});

// ── initialMessage auto-send ─────────────────────────────────────────────────
describe("CoachChat — initialMessage", () => {
  it("auto-sends an initial message and signals it was sent", () => {
    const onInitialMessageSent = vi.fn();
    renderCoachChat({
      conversationId: 7,
      initialMessage: "auto hello",
      onInitialMessageSent,
    });
    expect(state.startStream).toHaveBeenCalledWith(
      7,
      "auto hello",
      expect.anything(),
    );
    expect(onInitialMessageSent).toHaveBeenCalled();
  });

  // One coach chat, PR 2: a message handed in while a turn is still busy is
  // refused by handleSend. It must not be reported sent (the host would drop
  // it); it goes out once the turn is over, exactly once.
  it("keeps a message a busy turn refused, and sends it once the turn ends", () => {
    const onInitialMessageSent = vi.fn();
    state.isStreaming = true;
    const props = {
      conversationId: 7,
      initialMessage: "auto hello",
      onInitialMessageSent,
    };
    const { rerender } = renderCoachChat(props);
    expect(state.startStream).not.toHaveBeenCalled();
    expect(onInitialMessageSent).not.toHaveBeenCalled();

    state.isStreaming = false;
    rerender(
      <CoachChat
        onCreateConversation={vi.fn().mockResolvedValue(99)}
        isCoachPro={false}
        warmUpHook={warmUpHook}
        {...props}
      />,
    );
    expect(state.startStream).toHaveBeenCalledTimes(1);
    expect(state.startStream).toHaveBeenCalledWith(
      7,
      "auto hello",
      expect.anything(),
    );
    expect(onInitialMessageSent).toHaveBeenCalledTimes(1);
  });

  it("sends a message only once, even if the host never clears it", () => {
    const props = { conversationId: 7, initialMessage: "auto hello" };
    const { rerender } = renderCoachChat(props);
    expect(state.startStream).toHaveBeenCalledTimes(1);
    // The reply streams, then ends: the effect re-runs, and must not resend.
    state.isStreaming = true;
    const ui = () => (
      <CoachChat
        onCreateConversation={vi.fn().mockResolvedValue(99)}
        isCoachPro={false}
        warmUpHook={warmUpHook}
        {...props}
      />
    );
    rerender(ui());
    state.isStreaming = false;
    rerender(ui());
    expect(state.startStream).toHaveBeenCalledTimes(1);
  });
});

// CoachProScreen's path: in one update the open thread gives way to a new
// draft (conversationId null) and the message arrives with it.
describe("CoachChat — initialMessage into a new draft", () => {
  it("creates the conversation once and sends the message into it", async () => {
    const onCreateConversation = vi.fn().mockResolvedValue(99);
    const onInitialMessageSent = vi.fn();
    const ui = (props: Partial<React.ComponentProps<typeof CoachChat>>) => (
      <CoachChat
        conversationId={7}
        onCreateConversation={onCreateConversation}
        isCoachPro={false}
        warmUpHook={warmUpHook}
        onInitialMessageSent={onInitialMessageSent}
        {...props}
      />
    );
    const { rerender } = renderComponent(ui({}));
    await act(async () => {
      rerender(
        ui({ conversationId: null, initialMessage: "How was my week?" }),
      );
    });
    expect(onCreateConversation).toHaveBeenCalledTimes(1);
    expect(state.startStream).toHaveBeenCalledTimes(1);
    expect(state.startStream).toHaveBeenCalledWith(
      99,
      "How was my week?",
      expect.anything(),
    );
    expect(onInitialMessageSent).toHaveBeenCalledTimes(1);
    // The user's turn stays on screen while the reply is on its way.
    expect(screen.getByText("How was my week?")).toBeTruthy();
  });
});

describe("CoachChat — Coach replied (notifyWhenAway)", () => {
  it("asks the stream to mark a reply that finishes while the user is away", () => {
    renderCoachChat();
    expect(state.notifyWhenAway).toBe(true);
  });
});

// ── unmount cleanup ──────────────────────────────────────────────────────────
describe("CoachChat — cleanup", () => {
  it("aborts the active stream on unmount", () => {
    const { unmount } = renderCoachChat();
    unmount();
    expect(state.abortStream).toHaveBeenCalled();
  });
});

describe("CoachChat — recipe finder", () => {
  const FLOW = "11111111-1111-4111-8111-111111111111";
  const finderBlock = {
    type: "recipe_results",
    source: "community",
    items: [],
    actions: ["generate"],
    notice: "no_matches",
    flow: {
      flowId: FLOW,
      stage: "results",
      request: "x",
      query: { q: "x" },
      round: 0,
      shownIds: [],
    },
  };
  const recipe = {
    title: "Chicken Curry",
    description: "d",
    difficulty: "Easy",
    timeEstimate: "30 min",
    servings: 2,
    ingredients: [],
    instructions: ["cook"],
    dietTags: [],
  };

  it("a finder button sends a finder action with its label as the message", () => {
    state.messages = [
      makeMessage({
        id: 2,
        role: "assistant",
        content: "No community recipes matched.",
        metadata: { blocks: [finderBlock] },
      }),
    ];
    renderCoachChat({ conversationId: 1 });
    act(() => {
      state.onFinderAction?.({ type: "generate", flowId: FLOW }, "Generate");
    });
    expect(state.startStream).toHaveBeenCalledWith(1, "Generate", {
      finderAction: { type: "generate", flowId: FLOW },
      writeCards: true,
    });
  });

  it("a known free user sees the premium finder buttons locked", () => {
    state.canSearchOnline = false;
    state.messages = [
      makeMessage({
        id: 2,
        role: "assistant",
        content: "No community recipes matched.",
        metadata: { blocks: [finderBlock] },
      }),
    ];
    renderCoachChat({ conversationId: 1 });
    expect(state.lockedFinderButtons).toContain("search_online");
  });

  it("while the plan is unknown: no finder locks, and a premium button re-checks the plan", () => {
    // Unknown status falls back to free-tier features (owner ruling 2026-11-02).
    state.canSearchOnline = false;
    state.planUnknown = true;
    state.messages = [
      makeMessage({
        id: 2,
        role: "assistant",
        content: "No community recipes matched.",
        metadata: { blocks: [finderBlock] },
      }),
    ];
    renderCoachChat({ conversationId: 1 });
    expect(state.lockedFinderButtons).toEqual([]);
    act(() => {
      state.onFinderAction?.({ type: "generate", flowId: FLOW }, "Generate");
    });
    expect(state.recheckPlan).toHaveBeenCalledTimes(1);
    expect(state.startStream).not.toHaveBeenCalled();

    act(() => {
      state.onFinderAction?.(
        { type: "none_of_these", flowId: FLOW },
        "None of these",
      );
    });
    expect(state.recheckPlan).toHaveBeenCalledTimes(1);
    expect(state.startStream).toHaveBeenCalledWith(1, "None of these", {
      finderAction: { type: "none_of_these", flowId: FLOW },
      writeCards: true,
    });
  });

  it("only the latest assistant message's finder block is active", () => {
    state.messages = [
      makeMessage({
        id: 2,
        role: "assistant",
        content: "a",
        metadata: { blocks: [finderBlock] },
      }),
      makeMessage({ id: 3, role: "user", content: "Generate" }),
      makeMessage({
        id: 4,
        role: "assistant",
        content: "b",
        metadata: {
          blocks: [
            {
              ...finderBlock,
              flow: {
                ...finderBlock.flow,
                flowId: "22222222-2222-4222-8222-222222222222",
              },
            },
          ],
        },
      }),
    ];
    renderCoachChat({ conversationId: 1 });
    const actives = screen
      .getAllByTestId("block-recipe_results")
      .map((el) => el.getAttribute("data-active"));
    expect(actives).toEqual(["false", "true"]);
  });

  // Regenerate re-sends the last user text with no finderAction. After a
  // "Search Spoonacular" tap that text is the button label, and the server
  // reads it as a typed refinement: a community search for "<request>.
  // Search Spoonacular". The finder message carries its own next steps.
  it.each([
    ["a results list", finderBlock],
    [
      "a clarifying-questions block",
      {
        type: "recipe_questions",
        questions: [{ question: "How much time?", options: ["Quick", "Any"] }],
        flow: { ...finderBlock.flow, stage: "clarifying" },
      },
    ],
  ])("shows no Regenerate under %s", (_label, block) => {
    state.messages = [
      makeMessage({ id: 1, role: "user", content: "Search Spoonacular" }),
      makeMessage({
        id: 2,
        role: "assistant",
        content: "Here are 3 Spoonacular recipes: …",
        metadata: { blocks: [block] },
      }),
    ];
    renderCoachChat({ conversationId: 1 });
    expect(
      screen.queryByRole("button", { name: /regenerate response/i }),
    ).toBeNull();
  });

  it("hides a finder message's plain-text fallback", () => {
    state.messages = [
      makeMessage({
        id: 2,
        role: "assistant",
        content: "Here are 3 community recipes: …",
        metadata: { blocks: [finderBlock] },
      }),
    ];
    renderCoachChat({ conversationId: 1 });
    expect(screen.queryByText("Here are 3 community recipes: …")).toBeNull();
  });

  it("renders a generated recipe from top-level metadata and saves it via save-recipe", async () => {
    state.messages = [
      makeMessage({
        id: 9,
        role: "assistant",
        content: "Here's a curry!",
        metadata: {
          metadataVersion: 1,
          recipe,
          allergenWarning: null,
          imageUrl: null,
        },
      }),
    ];
    renderCoachChat({ conversationId: 1 });
    fireEvent.click(screen.getByTestId("generated-card"));
    await waitFor(() =>
      expect(state.saveRecipe).toHaveBeenCalledWith({
        conversationId: 1,
        messageId: 9,
      }),
    );
    await waitFor(() =>
      expect(screen.getByTestId("generated-card").textContent).toBe(
        "Chicken Curry saved",
      ),
    );
  });

  it("the heart on an unsaved generated recipe saves it, then favourites the saved copy", async () => {
    state.saveRecipe = vi
      .fn()
      .mockResolvedValue({ id: 5, savedItemStatus: "linked" });
    state.messages = [
      makeMessage({
        id: 9,
        role: "assistant",
        content: "Here's a curry!",
        metadata: {
          metadataVersion: 1,
          recipe,
          allergenWarning: null,
          imageUrl: null,
        },
      }),
    ];
    renderCoachChat({ conversationId: 1 });
    fireEvent.click(screen.getByTestId("generated-heart"));

    await waitFor(() =>
      expect(state.addFavourite).toHaveBeenCalledWith({
        recipeId: 5,
        recipeType: "community",
      }),
    );
    expect(state.saveRecipe).toHaveBeenCalledWith({
      conversationId: 1,
      messageId: 9,
    });
    expect(state.toggleFavourite).not.toHaveBeenCalled();
  });

  it("a generated recipe saved earlier reads as saved, and its heart toggles that copy", () => {
    state.favouriteIds = [{ recipeId: 77, recipeType: "community" }];
    state.messages = [
      makeMessage({
        id: 9,
        role: "assistant",
        content: "Here's a curry!",
        metadata: {
          metadataVersion: 1,
          recipe,
          allergenWarning: null,
          imageUrl: null,
          savedRecipeId: 77,
        },
      }),
    ];
    renderCoachChat({ conversationId: 1 });

    expect(screen.getByTestId("generated-card").textContent).toBe(
      "Chicken Curry saved",
    );
    expect(screen.getByTestId("generated-heart").textContent).toBe(
      "favourited",
    );
    fireEvent.click(screen.getByTestId("generated-heart"));
    expect(state.toggleFavourite).toHaveBeenCalledWith({
      recipeId: 77,
      recipeType: "community",
    });
    expect(state.saveRecipe).not.toHaveBeenCalled();
  });

  it("a save that finds Saved Items full says the recipe isn't listed there", async () => {
    state.saveRecipe = vi
      .fn()
      .mockResolvedValue({ id: 5, savedItemStatus: "limit_reached" });
    state.messages = [
      makeMessage({
        id: 9,
        role: "assistant",
        content: "Here's a curry!",
        metadata: {
          metadataVersion: 1,
          recipe,
          allergenWarning: null,
          imageUrl: null,
        },
      }),
    ];
    renderCoachChat({ conversationId: 1 });
    fireEvent.click(screen.getByTestId("generated-card"));

    await waitFor(() =>
      expect(state.toastInfo).toHaveBeenCalledWith(SAVED_ITEMS_FULL_MESSAGE),
    );
    expect(state.toastSuccess).not.toHaveBeenCalled();
  });

  it("drops finder blocks from the live stream footer (the refetched message renders them)", () => {
    renderCoachChat({ conversationId: 1 });
    act(() => {
      state.onDone?.("", [finderBlock, { type: "quick_replies", options: [] }]);
    });
    expect(
      screen.getByTestId("streaming-bubble").getAttribute("data-blocks"),
    ).toBe("1");
  });

  describe("idea cards (Make this mine)", () => {
    const idea = {
      id: 44,
      source: "inspired",
      title: "Smoky Chickpea Tacos",
      imageUrl: null,
      readyInMinutes: 25,
      calories: null,
    };
    const FLOW_ID = "flow-1";
    const ideasBlock = { ...finderBlock, source: "inspired", items: [idea] };

    function renderWithIdeas() {
      state.messages = [
        makeMessage({
          id: 2,
          role: "assistant",
          content: "Here are ideas for you:",
          metadata: { blocks: [ideasBlock] },
        }),
      ];
      renderCoachChat({ conversationId: 1 });
    }

    it("makes the recipe, then opens it as a community recipe", async () => {
      state.makeSuggestion = vi.fn().mockResolvedValue({ recipeId: 901 });
      renderWithIdeas();
      act(() => {
        state.onMakeFinderItem?.(idea, FLOW_ID);
      });
      expect(state.makingFinderItemId).toBe(44);
      expect(state.makeSuggestion).toHaveBeenCalledWith(44);
      await waitFor(() =>
        expect(state.navigate).toHaveBeenCalledWith("FeaturedRecipeDetail", {
          recipeId: 901,
          recipeType: "community",
        }),
      );
      await waitFor(() => expect(state.makingFinderItemId).toBeNull());
    });

    it("ignores a second card's tap while one is being made", () => {
      state.makeSuggestion = vi.fn(() => new Promise(() => {}));
      renderWithIdeas();
      act(() => {
        state.onMakeFinderItem?.(idea, FLOW_ID);
      });
      act(() => {
        state.onMakeFinderItem?.({ ...idea, id: 45 }, FLOW_ID);
      });
      expect(state.makeSuggestion).toHaveBeenCalledTimes(1);
    });

    it("ignores two taps landing in the same frame", () => {
      state.makeSuggestion = vi.fn(() => new Promise(() => {}));
      renderWithIdeas();
      act(() => {
        state.onMakeFinderItem?.(idea, FLOW_ID);
        state.onMakeFinderItem?.({ ...idea, id: 45 }, FLOW_ID);
      });
      expect(state.makeSuggestion).toHaveBeenCalledTimes(1);
    });

    it("a 410 marks that flow's ideas expired", async () => {
      state.makeSuggestion = vi
        .fn()
        .mockRejectedValue(new ApiError("410: gone", undefined, 410));
      renderWithIdeas();
      act(() => {
        state.onMakeFinderItem?.(idea, FLOW_ID);
      });
      await waitFor(() =>
        expect(state.expiredFinderFlowIds?.has(FLOW_ID)).toBe(true),
      );
    });

    it.each([
      [429, "You've reached today's recipe limit."],
      [410, "These ideas expired — search again."],
      [500, "Couldn't make this recipe. Try again."],
    ])(
      "a %i make failure toasts its copy and frees the card",
      async (status, copy) => {
        state.makeSuggestion = vi
          .fn()
          .mockRejectedValue(
            new ApiError(`${status}: failed`, undefined, status),
          );
        renderWithIdeas();
        act(() => {
          state.onMakeFinderItem?.(idea, FLOW_ID);
        });
        await waitFor(() =>
          expect(state.toastError).toHaveBeenCalledWith(copy),
        );
        expect(state.navigate).not.toHaveBeenCalled();
        await waitFor(() => expect(state.makingFinderItemId).toBeNull());
      },
    );

    it("an idea row never opens a detail screen", () => {
      renderWithIdeas();
      act(() => {
        state.onOpenFinderItem?.(idea);
      });
      expect(state.navigate).not.toHaveBeenCalled();
    });
  });
});

describe("CoachChat — opening brief", () => {
  beforeEach(resetState);

  const brief = renderOpeningBrief(
    {
      localHour: 14,
      name: null,
      consumedCalories: 0,
      calorieGoal: 1949,
      consumedProtein: 0,
      proteinGoal: null,
      tonightPlan: null,
      expiringPantry: [],
      suggestions: [],
      reminder: { type: "meal-log" },
    },
    "full",
  );

  it("shows the brief in a new chat and flags the first send", async () => {
    const onCreateConversation = vi.fn().mockResolvedValue(99);
    renderCoachChat({
      conversationId: null,
      onCreateConversation,
      openingBrief: { brief, form: "full" },
    });
    expect(screen.getByText("Good afternoon.")).toBeTruthy();

    fireEvent.change(screen.getByTestId("text-input"), {
      target: { value: "hello" },
    });
    fireEvent.click(screen.getByTestId("send"));

    await waitFor(() =>
      expect(state.startStream).toHaveBeenCalledWith(99, "hello", {
        warmUpId: null,
        openingBrief: "full",
        writeCards: true,
      }),
    );
  });

  // Owner 2026-12-14: the greeting goes as soon as the chat starts, not
  // when the server's saved copy of the brief arrives.
  it("drops the greeting once the first message is sent", async () => {
    renderCoachChat({
      conversationId: null,
      onCreateConversation: vi.fn().mockResolvedValue(99),
      openingBrief: { brief, form: "full" },
    });
    expect(screen.getByText("Good afternoon.")).toBeTruthy();
    fireEvent.change(screen.getByTestId("text-input"), {
      target: { value: "hello" },
    });
    fireEvent.click(screen.getByTestId("send"));
    await waitFor(() => expect(state.startStream).toHaveBeenCalled());
    await waitFor(() =>
      expect(screen.queryByText("Good afternoon.")).toBeNull(),
    );
  });

  // Owner 2026-12-14 (later the same day): the empty chat shows no starter
  // prompts at all, only the greeting and the brief bubble with its chips.
  it("shows no starter prompts on the empty chat", () => {
    renderCoachChat({
      conversationId: null,
      openingBrief: {
        brief: { ...brief, suggestions: ["Plan my dinner"] },
        form: "full",
      },
    });
    expect(screen.queryByTestId("brief-starters")).toBeNull();
    expect(screen.queryByLabelText("Plan my dinner")).toBeNull();
  });

  it("leaves clearing reminders to the server on a brief send, then refreshes the dot", async () => {
    const { QueryClient } = await import("@tanstack/react-query");
    const invalidate = vi.spyOn(QueryClient.prototype, "invalidateQueries");
    const onMessageSent = vi.fn();
    renderCoachChat({
      conversationId: null,
      onCreateConversation: vi.fn().mockResolvedValue(99),
      openingBrief: { brief, form: "full" },
      onMessageSent,
    });
    fireEvent.change(screen.getByTestId("text-input"), {
      target: { value: "It went well" },
    });
    fireEvent.click(screen.getByTestId("send"));
    await waitFor(() => expect(state.startStream).toHaveBeenCalled());
    expect(onMessageSent).not.toHaveBeenCalled();

    act(() => state.onDone?.("Great!"));
    expect(invalidate).toHaveBeenCalledWith({
      queryKey: ["/api/reminders/pending"],
    });
    expect(invalidate).toHaveBeenCalledWith({
      queryKey: ["/api/coach/brief"],
    });
    invalidate.mockRestore();
  });

  it("sends no flag into a conversation that already exists", async () => {
    state.messages = [makeMessage({ id: 5 })];
    renderCoachChat({
      conversationId: 1,
      openingBrief: { brief, form: "full" },
    });
    expect(screen.queryByText("Good afternoon.")).toBeNull();

    fireEvent.change(screen.getByTestId("text-input"), {
      target: { value: "again" },
    });
    fireEvent.click(screen.getByTestId("send"));

    await waitFor(() =>
      expect(state.startStream).toHaveBeenCalledWith(1, "again", {
        warmUpId: null,
        writeCards: true,
      }),
    );
  });

  it("opens Quick Log from the brief's missed-meal button and reports the reminder handled", () => {
    const onReminderHandled = vi.fn();
    renderCoachChat({
      conversationId: null,
      openingBrief: { brief, form: "full" },
      onReminderHandled,
    });
    // Coach sheet slice 3: the answers show only while the field is focused.
    expect(screen.queryByLabelText("Log lunch, Want to log lunch?")).toBeNull();
    fireEvent.focus(screen.getByTestId("text-input"));
    fireEvent.click(screen.getByLabelText("Log lunch, Want to log lunch?"));
    expect(state.navigate).toHaveBeenCalledWith("QuickLog");
    expect(onReminderHandled).toHaveBeenCalledTimes(1);
  });
});

describe("CoachChat — reply finished", () => {
  beforeEach(resetState);

  it("tells the host when a reply finishes, so it can look for new saves", () => {
    const onReplyDone = vi.fn();
    renderCoachChat({ onReplyDone });
    act(() => state.onDone?.("All set."));
    expect(onReplyDone).toHaveBeenCalledTimes(1);
  });
});

describe("CoachChat — From your notebook", () => {
  beforeEach(resetState);

  it("tags only the reply that used memories", () => {
    state.messages = [
      makeMessage({ id: 1, role: "user", content: "breakfast?" }),
      makeMessage({
        id: 2,
        role: "assistant",
        content: "Tofu scramble.",
        metadata: { blocks: [{ type: "memory_refs", ids: [5, 6] }] },
      }),
      makeMessage({ id: 3, role: "assistant", content: "Anything else?" }),
    ];
    renderCoachChat();
    const tags = screen.getAllByTestId("memory-refs");
    expect(tags).toHaveLength(1);
    expect(tags[0].textContent).toBe("5,6");
  });
});

describe("CoachChat — brief Not today / Drop it", () => {
  beforeEach(resetState);

  it("Not today hands the reminder type to the host and sends nothing", () => {
    const onDismissReminder = vi.fn();
    const brief = renderOpeningBrief(
      {
        localHour: 13,
        name: null,
        consumedCalories: 0,
        calorieGoal: null,
        consumedProtein: 0,
        proteinGoal: null,
        tonightPlan: null,
        expiringPantry: [],
        suggestions: [],
        reminder: { type: "meal-log" },
      },
      "full",
    );
    renderCoachChat({
      conversationId: null,
      openingBrief: { brief, form: "full" },
      onDismissReminder,
    });
    fireEvent.focus(screen.getByTestId("text-input"));
    fireEvent.click(screen.getByLabelText("Not today, Want to log lunch?"));
    expect(onDismissReminder).toHaveBeenCalledWith("meal-log");
    expect(state.startStream).not.toHaveBeenCalled();
  });

  it("Drop it archives the commitment and sends the message", async () => {
    const brief = renderOpeningBrief(
      {
        localHour: 13,
        name: null,
        consumedCalories: 0,
        calorieGoal: null,
        consumedProtein: 0,
        proteinGoal: null,
        tonightPlan: null,
        expiringPantry: [],
        suggestions: [],
        reminder: { type: "commitment", notebookEntryId: 3, label: "oats" },
      },
      "full",
    );
    renderCoachChat({
      conversationId: 1,
      openingBrief: { brief, form: "full" },
    });
    fireEvent.focus(screen.getByTestId("text-input"));
    fireEvent.click(
      screen.getByLabelText(
        "Drop it, You were going to try oats. How's that going?",
      ),
    );
    expect(state.apiRequest).toHaveBeenCalledWith(
      "PATCH",
      "/api/coach/notebook/3",
      { status: "archived" },
    );
    await waitFor(() =>
      expect(state.startStream).toHaveBeenCalledWith(1, "I want to drop it", {
        warmUpId: null,
        writeCards: true,
      }),
    );
  });
});

// Coach Pro's: without it the cards are read-only (CoachChat.free.test.tsx).
describe("CoachChat — write cards (spec 2026-11-09)", () => {
  const A = "11111111-1a2b-4c3d-8e9f-0a1b2c3d4e5f";
  const B = "22222222-1a2b-4c3d-8e9f-0a1b2c3d4e5f";
  const card = (cardId: string, replacesCardId?: string) => ({
    type: "write_card",
    cardId,
    kind: "food",
    status: "live",
    ...(replacesCardId && { replacesCardId }),
    payload: {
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
    },
  });

  it("edits to the live card ride along with the next message", () => {
    state.messages = [
      makeMessage({ id: 1, role: "user", content: "two eggs" }),
      makeMessage({
        id: 2,
        role: "assistant",
        content: "Here's what I've got.",
        metadata: { blocks: [card(A)] },
      }),
    ];
    renderCoachChat({ conversationId: 7, isCoachPro: true });
    act(() => state.onWriteCardEdit?.(A, { counts: [3] }));
    fireEvent.change(screen.getByTestId("text-input"), {
      target: { value: "make it toast too" },
    });
    fireEvent.click(screen.getByTestId("send"));
    expect(state.startStream).toHaveBeenCalledWith(7, "make it toast too", {
      warmUpId: null,
      writeCards: true,
      liveCard: { cardId: A, edits: { counts: [3] } },
    });
  });

  describe("card taps (Coach roadmap C2)", () => {
    const recipeCard = {
      type: "recipe_card",
      recipe: {
        title: "Lemon chicken",
        calories: 450,
        protein: 38,
        prepTime: "25 min",
        imageUrl: null,
        recipeId: 77,
        source: "community",
      },
    };
    const send = (text: string) => {
      fireEvent.change(screen.getByTestId("text-input"), {
        target: { value: text },
      });
      fireEvent.click(screen.getByTestId("send"));
    };

    it("a tap rides along with the next message, once", () => {
      state.messages = [
        makeMessage({
          id: 2,
          role: "assistant",
          content: "Try this.",
          metadata: { blocks: [recipeCard] },
        }),
      ];
      renderCoachChat({ conversationId: 7, isCoachPro: true });
      act(() => state.cardTap?.("view"));
      act(() => state.cardTap?.("view"));
      send("what do you think of it?");
      expect(state.startStream).toHaveBeenLastCalledWith(
        7,
        "what do you think of it?",
        {
          warmUpId: null,
          writeCards: true,
          cardTaps: [{ messageId: 2, blockIndex: 0, control: "view" }],
        },
      );
      send("and one more thing");
      expect(state.startStream).toHaveBeenLastCalledWith(
        7,
        "and one more thing",
        { warmUpId: null, writeCards: true },
      );
    });

    it("a tap made before the chat screen closed is sent after it reopens", () => {
      // The weekly report card leaves the Coach screen when it opens.
      state.messages = [
        makeMessage({
          id: 2,
          role: "assistant",
          content: "Try this.",
          metadata: { blocks: [recipeCard] },
        }),
      ];
      const first = renderCoachChat({ conversationId: 7, isCoachPro: true });
      act(() => state.cardTap?.("cook"));
      first.unmount();
      renderCoachChat({ conversationId: 7, isCoachPro: true });
      send("that was good");
      expect(state.startStream).toHaveBeenLastCalledWith(7, "that was good", {
        warmUpId: null,
        writeCards: true,
        cardTaps: [{ messageId: 2, blockIndex: 0, control: "cook" }],
      });
    });

    it("records nothing for a message with a card this build cannot read", () => {
      // The card's position on screen is then not its stored position.
      state.messages = [
        makeMessage({
          id: 2,
          role: "assistant",
          content: "Try this.",
          metadata: { blocks: [{ type: "card_from_the_future" }, recipeCard] },
        }),
      ];
      renderCoachChat({ conversationId: 7, isCoachPro: true });
      act(() => state.cardTap?.("view"));
      send("and this?");
      expect(state.startStream).toHaveBeenLastCalledWith(7, "and this?", {
        warmUpId: null,
        writeCards: true,
      });
    });
  });

  it("no liveCard when the card was never edited", () => {
    state.messages = [
      makeMessage({
        id: 2,
        role: "assistant",
        content: "x",
        metadata: { blocks: [card(A)] },
      }),
    ];
    renderCoachChat({ conversationId: 7, isCoachPro: true });
    fireEvent.change(screen.getByTestId("text-input"), {
      target: { value: "hi" },
    });
    fireEvent.click(screen.getByTestId("send"));
    expect(state.startStream).toHaveBeenCalledWith(7, "hi", {
      warmUpId: null,
      writeCards: true,
    });
  });

  it("an older live card shows locked once a newer card is in the chat", () => {
    state.messages = [
      makeMessage({
        id: 2,
        role: "assistant",
        content: "x",
        metadata: { blocks: [card(A)] },
      }),
      makeMessage({
        id: 4,
        role: "assistant",
        content: "Updated.",
        metadata: { blocks: [card(B, A)] },
      }),
    ];
    renderCoachChat({ conversationId: 7, isCoachPro: true });
    const cards = screen.getAllByTestId("block-write_card");
    expect(cards.map((c) => c.getAttribute("data-status"))).toEqual([
      "replaced",
      "live",
    ]);
  });
});

// ── Coach realtime voice (roadmap V3) ────────────────────────────────────────
// Coach sheet slice 3 (owner pick C): one orange button, hands-free at
// rest and Send while typing; the mic sits in the field.
describe("CoachChat — the message box with Coach Pro voice", () => {
  beforeEach(() => {
    resetState();
    state.hasVoice = true;
  });

  it("at rest: the mic in the field and hands-free as the orange button", () => {
    renderCoachChat({ isCoachPro: true });
    expect(
      screen
        .getByTestId("field-adornment")
        .querySelector('[data-testid="mic-button"]'),
    ).not.toBeNull();
    expect(
      screen.getByLabelText("Start hands-free conversation"),
    ).toBeDefined();
  });

  // The mic is dictation like Apple's and adds to the typed text (owner
  // ruling 2026-12-15), so it stays; hands-free gives way to Send.
  it("while typing: the mic stays and hands-free steps aside", () => {
    renderCoachChat({ isCoachPro: true });
    fireEvent.change(screen.getByTestId("text-input"), {
      target: { value: "lunch" },
    });
    expect(screen.getByTestId("mic-button")).toBeTruthy();
    expect(screen.queryByLabelText("Start hands-free conversation")).toBeNull();
  });

  it("with a screen reader on, there is no hands-free button", () => {
    state.screenReaderEnabled = true;
    renderCoachChat({ isCoachPro: true });
    expect(screen.queryByLabelText("Start hands-free conversation")).toBeNull();
  });
});

describe("CoachChat — voice call", () => {
  // The call lives in the message box's "+" menu (coach sheet slice 3).
  const START = "Start a voice call";
  const PLUS = "Add a photo or scan";
  // Android hands a menu pick over at once; iOS waits for the menu's close.
  const originalOS = RN.Platform.OS;
  beforeEach(() => {
    RN.Platform.OS = "android";
  });
  afterEach(() => {
    RN.Platform.OS = originalOS;
  });
  const openPlus = () => {
    if (!screen.queryByRole("menu"))
      fireEvent.click(screen.getByLabelText(PLUS));
  };
  const findCallItem = () =>
    waitFor(() => {
      openPlus();
      return screen.getByLabelText(START);
    });
  const queryCallItem = () => {
    openPlus();
    return screen.queryByLabelText(START);
  };
  const ui = (conversationId: number | null = 7) => (
    <CoachChat
      conversationId={conversationId}
      onCreateConversation={vi.fn().mockResolvedValue(99)}
      isCoachPro
      warmUpHook={warmUpHook}
    />
  );
  const ready = () => {
    state.hasVoice = true;
    voice.nativeReady = true;
  };

  it("offers the call when the status says it is available", async () => {
    ready();
    renderComponent(ui());
    expect(await findCallItem()).toBeDefined();
  });

  it("is not offered while a screen reader is on", async () => {
    ready();
    const first = renderComponent(ui());
    expect(await findCallItem()).toBeDefined();
    first.unmount();
    state.screenReaderEnabled = true;
    renderComponent(ui());
    await act(async () => {});
    expect(queryCallItem()).toBeNull();
  });

  it("is not offered when unavailable, without WebRTC, or with no chat yet", async () => {
    ready();
    voice.status = { available: false, minutesLeftToday: 0 };
    const off = renderComponent(ui());
    await act(async () => {});
    expect(queryCallItem()).toBeNull();
    off.unmount();
    voice.status = { available: true, minutesLeftToday: 20 };
    voice.nativeReady = false;
    const noNative = renderComponent(ui());
    await act(async () => {});
    expect(queryCallItem()).toBeNull();
    noNative.unmount();
    voice.nativeReady = true;
    renderComponent(ui(null));
    await act(async () => {});
    expect(queryCallItem()).toBeNull();
  });

  // An open sheet that unmounts without its own dismissal leaves the chat
  // hidden from screen readers (behindContentA11yProps), so the host stays
  // mounted however the button's conditions change.
  it("keeps the notice host mounted when the call could not show", async () => {
    ready();
    const view = renderComponent(ui());
    expect(await findCallItem()).toBeDefined();
    expect(screen.getByTestId("voice-notice-host")).toBeDefined();
    state.screenReaderEnabled = true;
    view.rerender(ui());
    expect(queryCallItem()).toBeNull();
    expect(screen.getByTestId("voice-notice-host")).toBeDefined();
    state.hasVoice = false;
    view.rerender(ui());
    expect(screen.getByTestId("voice-notice-host")).toBeDefined();
  });

  it("shows the notice before the first call and starts on Start call", async () => {
    ready();
    renderComponent(ui());
    fireEvent.click(await findCallItem());
    await waitFor(() => expect(voice.confirm).toHaveBeenCalledOnce());
    const opts = voice.confirm.mock.calls[0][0] as {
      title: string;
      message: string;
      confirmLabel: string;
      cancelLabel: string;
      onConfirm: () => void;
    };
    expect(opts.title).toBe("Voice calls use OpenAI");
    expect(opts.confirmLabel).toBe("Start call");
    expect(opts.cancelLabel).toBe("Not now");
    expect(voice.start).not.toHaveBeenCalled();
    act(() => opts.onConfirm());
    expect(voice.setItem).toHaveBeenCalledWith("coachVoiceNoticeSeen", "1");
    expect(voice.start).toHaveBeenCalledOnce();
  });

  it("starts at once once the notice was seen", async () => {
    ready();
    voice.noticeSeen = "1";
    renderComponent(ui());
    fireEvent.click(await findCallItem());
    await waitFor(() => expect(voice.start).toHaveBeenCalledOnce());
    expect(voice.confirm).not.toHaveBeenCalled();
  });

  it("shows Live, the minutes left and a Stop while live", () => {
    ready();
    voice.state = { status: "live", minutesLeft: 7 };
    renderComponent(ui());
    expect(screen.getByText("Live")).toBeDefined();
    expect(screen.getByText("7 min left")).toBeDefined();
    expect(queryCallItem()).toBeNull();
    fireEvent.click(screen.getByLabelText("End voice call"));
    expect(voice.stop).toHaveBeenCalled();
  });

  it("ends the call when the chat loses focus", () => {
    ready();
    voice.state = { status: "live", minutesLeft: 7 };
    const view = renderComponent(ui());
    voice.stop.mockClear();
    state.isFocused = false;
    view.rerender(ui());
    expect(voice.stop).toHaveBeenCalled();
  });

  it("says the connection dropped when the call drops", async () => {
    ready();
    voice.state = { status: "live", minutesLeft: 7 };
    const view = renderComponent(ui());
    voice.state = {
      status: "ended",
      endReason: "channel_closed",
      minutesLeft: 7,
    };
    view.rerender(ui());
    expect(
      await screen.findByText("Voice call ended: the connection dropped."),
    ).toBeDefined();
  });

  it("says today's time is used up only when the status says 0 left", async () => {
    ready();
    voice.state = { status: "live", minutesLeft: 1 };
    const view = renderComponent(ui());
    // The status read when the call started has landed.
    await act(async () => {});
    voice.status = { available: true, minutesLeftToday: 0 };
    voice.state = { status: "ended", endReason: "cap", minutesLeft: 0 };
    view.rerender(ui());
    expect(
      await screen.findByText(
        "Voice call ended: today's voice time is used up.",
      ),
    ).toBeDefined();
  });

  it("says only that the call ended at the per-call cap", async () => {
    ready();
    voice.state = { status: "live", minutesLeft: 1 };
    const view = renderComponent(ui());
    await act(async () => {});
    voice.status = { available: true, minutesLeftToday: 10 };
    voice.state = { status: "ended", endReason: "cap", minutesLeft: 0 };
    view.rerender(ui());
    expect(await screen.findByText("Voice call ended.")).toBeDefined();
  });

  it("sends a hand-off as a Regenerate of the spoken line", () => {
    ready();
    renderComponent(ui());
    act(() =>
      voice.onHandoff?.({ content: "What about lunch?", regenerateOf: 41 }),
    );
    expect(state.startStream).toHaveBeenCalledWith(
      7,
      "What about lunch?",
      expect.objectContaining({ regenerateOf: 41 }),
    );
  });

  it("resends a refused hand-off plain, without an error or a draft", async () => {
    ready();
    const view = renderComponent(ui());
    act(() =>
      voice.onHandoff?.({ content: "What about lunch?", regenerateOf: 41 }),
    );
    state.isStreaming = true;
    view.rerender(ui());
    act(() => state.onError?.("409", "CONFLICT"));
    state.isStreaming = false;
    view.rerender(ui());
    await waitFor(() => expect(state.startStream).toHaveBeenCalledTimes(2));
    expect(state.startStream).toHaveBeenLastCalledWith(
      7,
      "What about lunch?",
      expect.not.objectContaining({ regenerateOf: expect.anything() }),
    );
    expect(screen.queryByTestId("streaming-error")).toBeNull();
    await act(async () => {});
    expect(screen.getByTestId("input-text").textContent).toBe("");
  });

  it("sends a hand-off held by the photo picker once the pick is cancelled", () => {
    ready();
    renderComponent(ui());
    photo.busy = true; // the picker is open
    act(() => voice.onHandoff?.({ content: "And dinner?" }));
    expect(state.startStream).not.toHaveBeenCalled();
    // Backing out of the picker changes no state in the chat.
    photo.busy = false;
    act(() => photo.args?.onIdle?.());
    expect(state.startStream).toHaveBeenCalledWith(
      7,
      "And dinner?",
      expect.anything(),
    );
  });

  it("holds a hand-off that arrives mid-reply until the reply ends", () => {
    ready();
    state.isStreaming = true;
    const view = renderComponent(ui());
    act(() => voice.onHandoff?.({ content: "And dinner?" }));
    expect(state.startStream).not.toHaveBeenCalled();
    state.isStreaming = false;
    view.rerender(ui());
    expect(state.startStream).toHaveBeenCalledWith(
      7,
      "And dinner?",
      expect.anything(),
    );
  });
});
