// @vitest-environment jsdom
/**
 * Regression coverage for todos/P2-2026-10-29-touch-targets-per-site-pass.md
 * (audit M-a11y-1): icon-only buttons rely on hitSlop={8} for a 44pt target,
 * but RN clips hitSlop to the parent's bounds (Android) and a slop that
 * reaches a neighbour steals its taps. These buttons must instead be a real
 * 44pt box (minWidth/minHeight 44) with no hitSlop.
 *
 * The shared react-native mock drops Pressable's `style`, so this file wraps
 * Pressable to capture its raw props, keyed by accessibilityLabel.
 */
import React from "react";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { renderComponent } from "../../../test/utils/render-component";
import { ChatBubble } from "../ChatBubble";
import { ParsedFoodPreview } from "../ParsedFoodPreview";
import { ServingStepperChip } from "../recipe-detail/ServingStepperChip";
import { Toast } from "../Toast";
import { UpgradeModal } from "../UpgradeModal";
import { SheetHeader } from "../sheet/SheetChrome";
import { MealSlotSection } from "../meal-plan/MealSlotSection";
import { CardStepper } from "../coach/blocks/write-cards/CardStepper";
import { Chip } from "../Chip";
import CoachChat from "../coach/CoachChat";
import QuickReplies from "../coach/blocks/QuickReplies";
import MealPlanCard from "../coach/blocks/MealPlanCard";
import ActionCard from "../coach/blocks/ActionCard";
import { Colors } from "@/constants/theme";

const { captured, scheme } = vi.hoisted(() => ({
  captured: {} as Record<string, Record<string, unknown>>,
  // The ActionCard fill checks render dark mode, where the text and fill
  // status tones differ (they are the same colour in light mode).
  scheme: { current: "light" as "light" | "dark" },
}));

// The Coach camera button's send path (picker, compression, upload); the
// real modules load Expo's native runtime.
vi.mock("@/hooks/useCoachPhotoSend", () => {
  // One object for every render: the real hook's callbacks are stable.
  const value = {
    openPhotoChooser: vi.fn(),
    isSendingPhoto: false,
    isPhotoBusy: () => false,
  };
  return { useCoachPhotoSend: () => value };
});

vi.mock("@/hooks/usePurchase", () => ({
  usePurchase: () => ({
    state: { status: "idle" },
    purchase: vi.fn(),
    restore: vi.fn(),
    reset: vi.fn(),
    product: null,
    refreshProduct: vi.fn(),
  }),
}));

// CoachChat: only the hooks it needs, with the history fetch failing so the
// retry button renders. Child components stay real.
vi.mock("@/hooks/useCoachStream", () => ({
  useCoachStream: () => ({
    startStream: vi.fn(),
    abortStream: vi.fn(),
    streamingContent: "",
    statusText: "",
    isStreaming: false,
    textStore: {
      get: () => ({ content: "", status: "" }),
      subscribe: () => () => {},
      setContent: () => {},
      setStatus: () => {},
    },
  }),
}));
vi.mock("@/hooks/useChat", () => ({
  useChatMessages: () => ({ data: [], isError: true, refetch: vi.fn() }),
  useDeleteChatMessageForRetry: () => ({ mutateAsync: vi.fn() }),
  useSaveRecipeFromChat: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock("@/hooks/useSpeechToText", () => ({
  useSpeechToText: () => ({
    isListening: false,
    transcript: "",
    isFinal: false,
    volume: -2,
    startListening: vi.fn(),
    stopListening: vi.fn(),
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
vi.mock("@/hooks/usePlanCheck", () => ({
  usePlanCheck: () => ({ planUnknown: false, recheckPlan: vi.fn() }),
}));
vi.mock("@react-navigation/native", () => ({
  useNavigation: () => ({ navigate: vi.fn() }),
  useIsFocused: () => true,
}));
vi.mock("@/lib/query-client", () => ({ apiRequest: vi.fn() }));
vi.mock("@/hooks/useInspiredSuggestions", () => ({
  useMakeSuggestion: () => ({ mutateAsync: vi.fn() }),
}));
vi.mock("@/context/ToastContext", () => ({
  useToast: () => ({
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    dismiss: vi.fn(),
  }),
}));
vi.mock("@/hooks/useHaptics", () => ({
  useHaptics: () => ({
    impact: vi.fn(),
    notification: vi.fn(),
    selection: vi.fn(),
  }),
}));
vi.mock("@/hooks/useFavouriteRecipes", () => ({
  useFavouriteRecipeIds: () => ({ data: { ids: [] } }),
  useToggleFavouriteRecipe: () => ({ mutate: vi.fn() }),
  useAddFavouriteRecipe: () => vi.fn(),
}));
vi.mock("@/components/coach/CoachMicButton", () => ({
  default: () => null,
}));

vi.mock("@/hooks/useAccessibility", () => ({
  useAccessibility: () => ({ reducedMotion: false }),
}));

vi.mock("react-native", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-native")>();
  const Capturing = React.forwardRef<unknown, Record<string, unknown>>(
    (props, ref) => {
      const label = props.accessibilityLabel as string | undefined;
      if (label) captured[label] = props;
      return React.createElement(
        actual.Pressable as React.ComponentType<Record<string, unknown>>,
        { ...props, ref },
      );
    },
  );
  Capturing.displayName = "Pressable";
  return {
    ...actual,
    Pressable: Capturing,
    useColorScheme: () => scheme.current,
  };
});

function flatten(style: unknown): Record<string, unknown> {
  if (typeof style === "function") {
    return flatten(
      (style as (s: { pressed: boolean }) => unknown)({ pressed: false }),
    );
  }
  if (Array.isArray(style)) {
    return style.reduce<Record<string, unknown>>(
      (acc, s) => ({ ...acc, ...flatten(s) }),
      {},
    );
  }
  return (style as Record<string, unknown> | null | undefined) ?? {};
}

function expectRealBox(label: string) {
  const props = captured[label];
  expect(props, `no Pressable captured for "${label}"`).toBeDefined();
  expect(props.hitSlop).toBeUndefined();
  const style = flatten(props.style);
  const w = (style.width ?? style.minWidth) as number;
  const h = (style.height ?? style.minHeight) as number;
  expect(w).toBeGreaterThanOrEqual(44);
  expect(h).toBeGreaterThanOrEqual(44);
}

describe("icon-only buttons are a real 44pt box, not hitSlop", () => {
  it("Coach write card stepper buttons", () => {
    renderComponent(
      <CardStepper value={2} name="Large eggs" onChange={vi.fn()} />,
    );
    expectRealBox("More Large eggs");
    expectRealBox("Fewer Large eggs");
  });

  // Accessibility audit 2026-11-21 M4: filter/outline chips were ~28pt tall
  // with no hitSlop. The pressable is a 44pt target around the visual pill.
  it.each(["filter", "outline"] as const)("a pressable %s chip", (variant) => {
    renderComponent(<Chip label="Me" variant={variant} onPress={vi.fn()} />);
    expectRealBox("Me");
  });

  it("ChatBubble read-aloud button", () => {
    renderComponent(
      <ChatBubble role="assistant" content="Hi" onSpeak={vi.fn()} />,
    );
    expectRealBox("Read aloud");
  });

  it("ParsedFoodPreview remove button", () => {
    renderComponent(
      <ParsedFoodPreview
        items={[
          {
            name: "Apple",
            quantity: 1,
            unit: "each",
            calories: 95,
            protein: 0,
            carbs: 25,
            fat: 0,
            servingSize: null,
          },
        ]}
        onRemoveItem={vi.fn()}
        onLogAll={vi.fn()}
        isLogging={false}
      />,
    );
    expectRealBox("Remove Apple");
  });

  it("ServingStepperChip minus and plus buttons", () => {
    renderComponent(
      <ServingStepperChip
        servingCount={4}
        isAdjusted={false}
        onIncrement={vi.fn()}
        onDecrement={vi.fn()}
        onSetServings={vi.fn()}
      />,
    );
    expectRealBox("Decrease servings");
    expectRealBox("Increase servings");
  });
});

describe("remaining hitSlop={8} sites are a real 44pt box", () => {
  it("Toast action button", () => {
    renderComponent(
      <Toast
        message="Item removed"
        variant="info"
        theme={Colors.light}
        onDismiss={vi.fn()}
        action={{ label: "Undo toast action", onPress: vi.fn() }}
      />,
    );
    expectRealBox("Undo toast action");
  });

  it("UpgradeModal Terms and Privacy links", () => {
    renderComponent(<UpgradeModal visible onClose={vi.fn()} />);
    expectRealBox("Terms of Service");
    expectRealBox("Privacy Policy");
  });

  it("SheetHeader Done button", () => {
    renderComponent(<SheetHeader title="Filters" onDone={vi.fn()} />);
    expectRealBox("Close");
  });

  it("MealSlotSection suggest chip", () => {
    renderComponent(
      <MealSlotSection
        mealType="breakfast"
        items={[]}
        confirmedIds={new Set()}
        onItemPress={vi.fn()}
        onRemoveItem={vi.fn()}
        onAddItem={vi.fn()}
        onSuggest={vi.fn()}
        onConfirmItem={vi.fn()}
        canSuggest
        canConfirm={false}
        isExpanded
        onToggle={vi.fn()}
        sectionSummary={{ itemCount: 0, totalCalories: 0 }}
      />,
    );
    expectRealBox("AI suggest breakfast");
  });

  it("CoachChat history retry button", () => {
    renderComponent(
      <CoachChat
        conversationId={7}
        onCreateConversation={vi.fn()}
        isCoachPro={false}
        warmUpHook={{
          sendWarmUp: vi.fn(),
          sendTextWarmUp: vi.fn(),
          getWarmUpId: vi.fn(() => null),
          reset: vi.fn(),
        }}
      />,
    );
    expectRealBox("Retry loading conversation");
  });
});

// Coach chat audit 2026-11-24, bundle E. Text buttons need the height only:
// their width comes from the label.
function expectTallBox(label: string) {
  const props = captured[label];
  expect(props, `no Pressable captured for "${label}"`).toBeDefined();
  expect(props.hitSlop).toBeUndefined();
  const style = flatten(props.style);
  const h = (style.height ?? style.minHeight) as number;
  expect(h).toBeGreaterThanOrEqual(44);
}

describe("Coach card buttons are at least 44pt tall", () => {
  // M4: the chip was about 36pt and its vertical hitSlop was clipped by the
  // horizontal ScrollView, which is exactly as tall as the chip row.
  it("quick-reply chip", () => {
    renderComponent(
      <QuickReplies
        block={{
          type: "quick_replies",
          options: [{ label: "Yes please", message: "Yes" }],
        }}
      />,
    );
    expectTallBox("Yes please");
  });

  // L4: the card's only commit action was about 37pt.
  it("meal plan 'Add to meal plan' button", () => {
    renderComponent(
      <MealPlanCard
        block={{
          type: "meal_plan_card",
          title: "3-Day High Protein",
          days: [
            {
              label: "Monday",
              meals: [],
              totals: { calories: 1800, protein: 140 },
            },
          ],
        }}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /expand meal plan/i }));
    expectTallBox("Add to meal plan");
  });
});

// L2: white text sat on theme.success / theme.error, the TEXT tones
// (2.7:1 and 3.1:1 in dark mode). Fills under white use the solid tones.
describe("ActionCard result fills (dark mode)", () => {
  beforeEach(() => {
    scheme.current = "dark";
  });
  afterEach(() => {
    scheme.current = "light";
  });

  // Only the labels and the result state matter here.
  const block = {
    type: "action_card",
    title: "Log it",
    subtitle: "Adds the meal",
    actionLabel: "Log",
    action: { type: "log_food", description: "oats", calories: 300 },
  } as unknown as React.ComponentProps<typeof ActionCard>["block"];

  it("success uses successSolid", async () => {
    renderComponent(
      <ActionCard block={block} onPressAsync={() => Promise.resolve()} />,
    );
    fireEvent.click(screen.getByLabelText("Log"));
    await waitFor(() => expect(captured["Done"]).toBeDefined());
    expect(flatten(captured["Done"].style).backgroundColor).toBe(
      Colors.dark.successSolid,
    );
  });

  it("failure uses errorSolid", async () => {
    renderComponent(
      <ActionCard
        block={block}
        onPressAsync={() => Promise.reject(new Error("no"))}
      />,
    );
    fireEvent.click(screen.getByLabelText("Log"));
    await waitFor(() => expect(captured["Failed"]).toBeDefined());
    expect(flatten(captured["Failed"].style).backgroundColor).toBe(
      Colors.dark.errorSolid,
    );
  });
});
