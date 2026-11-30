// @vitest-environment jsdom
/**
 * Coach chat audit 2026-11-24, L35 / L36: a streamed tick must not re-render
 * the screen (input bar, list header) or any saved row, and a write-card edit
 * must re-render only the row holding that card. The hook double honours
 * `trackText` like the real hook, so a host that opts out stays still.
 */
import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act } from "@testing-library/react";
import { renderComponent } from "../../../../test/utils/render-component";
import CoachChat from "../CoachChat";

const h = vi.hoisted(() => ({
  baseRenders: 0,
  bubbleRenders: new Map<string, number>(),
  blockRenders: new Map<string, number>(),
  onWriteCardEdit: null as ((id: string, e: unknown) => void) | null,
  store: null as null | {
    setContent: (v: string) => void;
  },
  messages: [] as unknown[],
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
  haptics: { impact: vi.fn(), notification: vi.fn(), selection: vi.fn() },
  navigation: { navigate: vi.fn() },
  startStream: vi.fn(),
  abortStream: vi.fn(),
  ttsSpeak: vi.fn(),
  ttsStop: vi.fn(),
  startListening: vi.fn(),
  stopListening: vi.fn(),
  mutateAsync: vi.fn(),
}));

vi.mock("@/hooks/useCoachPhotoSend", () => {
  const value = {
    openPhotoChooser: vi.fn(),
    isSendingPhoto: false,
    isPhotoBusy: () => false,
  };
  return { useCoachPhotoSend: () => value };
});

vi.mock("react-native", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-native")>();
  const FlatList = React.forwardRef<unknown, Record<string, any>>(
    (props, ref) => {
      React.useImperativeHandle(ref, () => ({
        scrollToEnd: vi.fn(),
        getNativeScrollRef: () => ({ scrollToEnd: vi.fn() }),
      }));
      const data = props.data as { id: string }[];
      return (
        <div>
          {props.ListHeaderComponent}
          {data.map((item) => (
            <div key={item.id}>{props.renderItem({ item })}</div>
          ))}
          {props.ListFooterComponent}
        </div>
      );
    },
  );
  FlatList.displayName = "FlatList";
  return { ...actual, FlatList };
});

vi.mock("@/hooks/useCoachStream", async () => {
  const actual = await vi.importActual<typeof import("@/hooks/useCoachStream")>(
    "@/hooks/useCoachStream",
  );
  return {
    ...actual,
    useCoachStream: (opts: { trackText?: boolean }) => {
      const [store] = React.useState(() => actual.createStreamTextStore());
      h.store = store;
      const text = actual.useStreamText(
        opts.trackText === false ? actual.createStreamTextStore() : store,
      );
      return {
        startStream: h.startStream,
        abortStream: h.abortStream,
        streamingContent: text.content,
        statusText: text.status,
        isStreaming: true,
        textStore: store,
      };
    },
  };
});

vi.mock("@/hooks/useChat", () => ({
  useChatMessages: () => ({ data: h.messages }),
  useDeleteChatMessageForRetry: () => ({ mutateAsync: h.mutateAsync }),
  useSaveRecipeFromChat: () => ({ mutateAsync: h.mutateAsync }),
}));
vi.mock("@/hooks/useSpeechToText", () => ({
  useSpeechToText: () => ({
    isListening: false,
    transcript: "",
    isFinal: false,
    volume: -2,
    startListening: h.startListening,
    stopListening: h.stopListening,
  }),
}));
vi.mock("@/hooks/useTTS", () => ({
  useTTS: () => ({
    isSpeaking: false,
    speakingMessageId: null,
    speak: h.ttsSpeak,
    stop: h.ttsStop,
  }),
}));
vi.mock("@/hooks/usePremiumFeatures", () => ({
  usePremiumFeature: () => false,
}));
vi.mock("@/hooks/usePlanCheck", () => {
  const plan = { planUnknown: false, recheckPlan: () => {} };
  return { usePlanCheck: () => plan };
});
vi.mock("@/components/UpgradeModal", () => ({ UpgradeModal: () => null }));
vi.mock("@react-navigation/native", () => ({
  useIsFocused: () => true,
  useNavigation: () => h.navigation,
}));
const makeSuggestion = vi.hoisted(() => ({ mutateAsync: vi.fn() }));
vi.mock("@/hooks/useInspiredSuggestions", () => ({
  useMakeSuggestion: () => makeSuggestion,
}));
vi.mock("@/context/ToastContext", () => ({ useToast: () => h.toast }));
vi.mock("@/hooks/useHaptics", () => ({ useHaptics: () => h.haptics }));

vi.mock("@/components/coach/CoachChatBase", () => ({
  CoachChatBase: ({ children }: { children: React.ReactNode }) => {
    h.baseRenders += 1;
    return <div>{children}</div>;
  },
}));
vi.mock("@/components/ChatBubble", () => ({
  ChatBubble: ({ content }: { content: string }) => {
    h.bubbleRenders.set(content, (h.bubbleRenders.get(content) ?? 0) + 1);
    return <span>{content}</span>;
  },
}));
vi.mock("@/components/coach/blocks", () => ({
  default: ({
    blockKey,
    onWriteCardEdit,
  }: {
    blockKey?: string;
    onWriteCardEdit?: (id: string, e: unknown) => void;
  }) => {
    if (blockKey) {
      h.blockRenders.set(blockKey, (h.blockRenders.get(blockKey) ?? 0) + 1);
      h.onWriteCardEdit = onWriteCardEdit ?? null;
    }
    return null;
  },
}));

const A = "11111111-1a2b-4c3d-8e9f-0a1b2c3d4e5f";
const B = "22222222-1a2b-4c3d-8e9f-0a1b2c3d4e5f";
const card = (cardId: string) => ({
  type: "write_card",
  cardId,
  kind: "food",
  status: "live",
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
const msg = (
  id: number,
  role: string,
  content: string,
  metadata: Record<string, unknown> | null = null,
) => ({
  id,
  conversationId: 1,
  role,
  content,
  metadata,
  turnKey: null,
  createdAt: new Date("2024-01-01"),
});

const warmUpHook = {
  sendWarmUp: vi.fn(),
  sendTextWarmUp: vi.fn(),
  getWarmUpId: () => null,
  reset: vi.fn(),
};

describe("CoachChat render cost (audit L35, L36)", () => {
  beforeEach(() => {
    h.baseRenders = 0;
    h.bubbleRenders.clear();
    h.blockRenders.clear();
    h.messages = [
      msg(1, "user", "two eggs"),
      msg(2, "assistant", "card A", { blocks: [card(A)] }),
      msg(3, "user", "and toast"),
      msg(4, "assistant", "card B", { blocks: [card(B)] }),
    ];
    renderComponent(
      <CoachChat
        conversationId={1}
        onCreateConversation={vi.fn().mockResolvedValue(1)}
        isCoachPro={false}
        warmUpHook={warmUpHook}
      />,
    );
  });

  it("a streamed tick re-renders neither the screen nor a saved row", () => {
    act(() => h.store?.setContent("Hel"));
    const before = h.baseRenders;
    const rowBefore = h.bubbleRenders.get("two eggs");
    act(() => h.store?.setContent("Hello"));
    act(() => h.store?.setContent("Hello there"));
    expect(h.bubbleRenders.get("Hello there")).toBeGreaterThan(0);
    expect(h.baseRenders).toBe(before);
    expect(h.bubbleRenders.get("two eggs")).toBe(rowBefore);
    expect(h.bubbleRenders.get("card A")).toBe(1);
  });

  it("a write-card edit re-renders only the row holding that card", () => {
    const a = h.blockRenders.get("2-0");
    const b = h.blockRenders.get("4-0");
    const user = h.bubbleRenders.get("two eggs");
    act(() => h.onWriteCardEdit?.(A, { counts: [3] }));
    expect(h.blockRenders.get("2-0")).toBeGreaterThan(a ?? 0);
    expect(h.blockRenders.get("4-0")).toBe(b);
    expect(h.bubbleRenders.get("two eggs")).toBe(user);
  });
});
