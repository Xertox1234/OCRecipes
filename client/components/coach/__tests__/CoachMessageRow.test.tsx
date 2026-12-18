// @vitest-environment jsdom
import type { ComponentProps } from "react";
import { act, screen, within } from "@testing-library/react";
import { renderComponent } from "../../../../test/utils/render-component";
import { reactProps } from "../../../../test/utils/react-props";
import { CoachMessageRow } from "../CoachMessageRow";
import OpeningBrief from "../OpeningBrief";
import type { MessageView } from "../coach-chat-utils";
import type { ChatMessage } from "@/hooks/useChat";
import type { AdjustChoicesStore } from "@/components/recipe-finder/recipe-offer-utils";
import type { FinderContext } from "@/components/coach/blocks";
import { STANDARD_SAFETY_MESSAGE } from "@shared/constants/coach-safety-messages";
import {
  OPENING_BRIEF_METADATA,
  openingBriefMetadata,
  renderOpeningBrief,
  type BriefInput,
} from "@shared/lib/opening-brief";

// The row's children are covered by their own tests.
vi.mock("@/components/ChatBubble", () => ({
  ChatBubble: ({
    content,
    rating,
    onRate,
  }: {
    content: string;
    rating?: string | null;
    onRate?: unknown;
  }) => (
    <div data-testid="bubble" data-rating={onRate ? String(rating) : "none"}>
      {content}
    </div>
  ),
}));
vi.mock("@/components/coach/blocks", () => ({ default: () => null }));
vi.mock("@/components/coach/ReportReplyButton", () => ({
  default: () => null,
}));
vi.mock("@/components/coach/MemoryRefsTag", () => ({ default: () => null }));
vi.mock("@/components/recipe-chat/RecipeCard", () => ({
  RecipeCard: () => null,
}));
vi.mock("@/lib/feature-tips-storage", () => ({ hasUsedFeature: () => true }));
const a11y = vi.hoisted(() => ({
  screenReaderEnabled: false,
  reducedMotion: true,
}));
vi.mock("@/hooks/useAccessibility", () => ({ useAccessibility: () => a11y }));
const haptics = vi.hoisted(() => ({ selection: vi.fn() }));
vi.mock("@/hooks/useHaptics", () => ({ useHaptics: () => haptics }));
beforeEach(() => {
  a11y.screenReaderEnabled = false;
  haptics.selection.mockClear();
});

const input: BriefInput = {
  localHour: 14,
  name: "Will",
  consumedCalories: 0,
  calorieGoal: 1949,
  consumedProtein: 0,
  proteinGoal: 146,
  tonightPlan: null,
  expiringPantry: [],
  suggestions: [],
  reminder: null,
};
const brief = renderOpeningBrief(input, "full");

const view: MessageView = {
  isAssistant: true,
  hasFinderBlock: false,
  isHeld: false,
  blocksForMsg: undefined,
  isRetryTarget: false,
  isLatestReply: false,
  memoryRefIds: null,
  savedRecipeId: null,
};

function renderRow(
  message: Partial<ChatMessage>,
  viewOverride: Partial<MessageView> = {},
  onSpeak?: (id: number, text: string) => void,
) {
  const msg = {
    id: 1,
    conversationId: 1,
    role: "assistant",
    content: brief.text,
    metadata: null,
    createdAt: "2026-11-30T12:00:00.000Z",
    ...message,
  } as ChatMessage;
  return renderComponent(
    <CoachMessageRow
      message={msg}
      view={{ ...view, ...viewOverride }}
      isSpeaking={false}
      showLiveReply={false}
      isActive={false}
      usedQuickReplies={new Set()}
      onBlockAction={vi.fn()}
      onQuickReply={vi.fn()}
      finder={{} as FinderContext}
      adjustChoices={{} as AdjustChoicesStore}
      writeCardEdits={{}}
      onWriteCardEdit={vi.fn()}
      generated={undefined}
      isSavingRecipe={false}
      isRecipeFavourited={false}
      onSaveRecipe={vi.fn()}
      onFavouriteRecipe={vi.fn()}
      onRetry={vi.fn()}
      onSpeak={onSpeak}
    />,
  );
}

it("draws the same stat tiles before and after the brief is saved", () => {
  const before = renderComponent(
    <OpeningBrief brief={brief} onSend={vi.fn()} onQuickLog={vi.fn()} />,
  );
  expect(screen.getByText("1,949")).toBeTruthy();
  expect(screen.getByText("Remaining")).toBeTruthy();
  expect(screen.getByText("146 g")).toBeTruthy();
  expect(screen.getByText("Protein to go")).toBeTruthy();
  before.unmount();

  // The first send saves the brief with its tiles (acknowledge-once save).
  renderRow({ metadata: openingBriefMetadata(brief.stats) });
  expect(screen.getByText("1,949")).toBeTruthy();
  expect(screen.getByText("Remaining")).toBeTruthy();
  expect(screen.getByText("146 g")).toBeTruthy();
  expect(screen.getByText("Protein to go")).toBeTruthy();
});

it("reads the saved tiles to a screen reader as one group", () => {
  renderRow({ metadata: openingBriefMetadata(brief.stats) });
  expect(
    screen.getByLabelText("Remaining: 1,949, Protein to go: 146 g"),
  ).toBeTruthy();
});

it("draws no tiles for a brief saved without them", () => {
  renderRow({ metadata: { ...OPENING_BRIEF_METADATA } });
  // The saved text starts at the recap: no greeting (owner 2026-12-14).
  expect(screen.getByText(brief.recap, { exact: false })).toBeTruthy();
  expect(screen.queryByText(/Good afternoon/)).toBeNull();
  expect(screen.queryByText("Remaining")).toBeNull();
});

it("draws no tiles for an ordinary reply", () => {
  renderRow({
    content: "Try a lentil stew.",
    metadata: { stats: [{ value: "1", label: "Remaining" }] },
  });
  expect(screen.queryByText("Remaining")).toBeNull();
});

describe("Open and Pin under a card (Coach roadmap M1)", () => {
  const plan = { type: "meal_plan_card", title: "Week", days: [] } as const;
  const replies = {
    type: "quick_replies",
    options: [{ label: "Yes", message: "Yes" }],
  } as const;

  function renderWithCards(
    overrides: Partial<MessageView>,
    surfaces?: ComponentProps<typeof CoachMessageRow>["surfaces"],
  ) {
    const msg = {
      id: 9,
      conversationId: 1,
      role: "assistant",
      content: "Here's your week.",
      metadata: null,
      createdAt: "2026-12-11T12:00:00.000Z",
    } as ChatMessage;
    return renderComponent(
      <CoachMessageRow
        message={msg}
        view={{
          ...view,
          blocksForMsg: [
            plan,
            replies,
          ] as unknown as MessageView["blocksForMsg"],
          ...overrides,
        }}
        isSpeaking={false}
        showLiveReply={false}
        isActive={false}
        usedQuickReplies={new Set()}
        onBlockAction={vi.fn()}
        onQuickReply={vi.fn()}
        finder={{} as FinderContext}
        adjustChoices={{} as AdjustChoicesStore}
        writeCardEdits={{}}
        onWriteCardEdit={vi.fn()}
        generated={undefined}
        isSavingRecipe={false}
        isRecipeFavourited={false}
        onSaveRecipe={vi.fn()}
        onFavouriteRecipe={vi.fn()}
        onRetry={vi.fn()}
        surfaces={surfaces}
      />,
    );
  }

  const surfaces = {
    onOpen: vi.fn(),
    onTogglePin: vi.fn(),
  };

  it("draws Open only under a card that can open", () => {
    renderWithCards({}, surfaces);
    expect(screen.queryByText("Pinned")).toBeNull();
    expect(
      screen
        .getAllByRole("button", { name: /^Open / })
        .map((b) => b.textContent),
    ).toHaveLength(1);
    screen.getByRole("button", { name: "Open Meal plan: Week" }).click();
    expect(surfaces.onOpen).toHaveBeenCalledWith(9, 0, plan);
  });

  it("draws nothing on a held reply, where the card's place is not its stored one", () => {
    renderWithCards({ isHeld: true }, surfaces);
    expect(screen.queryByRole("button", { name: /^Open / })).toBeNull();
  });

  it("draws nothing where the chat offers no surfaces", () => {
    renderWithCards({});
    expect(screen.queryByRole("button", { name: /^Open / })).toBeNull();
  });
});

describe("the pinned card's row (Coach roadmap M1)", () => {
  it("marks only the card at the pinned place", () => {
    const day = {
      type: "day_progress",
      date: "2026-12-11",
      snapshot: {
        totals: { calories: 900, protein: 40, carbs: 100, fat: 30 },
        goals: { calories: 2000, protein: 150, carbs: 250, fat: 67 },
      },
    };
    const msg = {
      id: 9,
      conversationId: 1,
      role: "assistant",
      content: "Two days.",
      metadata: null,
      createdAt: "2026-12-11T12:00:00.000Z",
    } as ChatMessage;
    renderComponent(
      <CoachMessageRow
        message={msg}
        view={{
          ...view,
          blocksForMsg: [day, day] as unknown as MessageView["blocksForMsg"],
        }}
        isSpeaking={false}
        showLiveReply={false}
        isActive={false}
        usedQuickReplies={new Set()}
        onBlockAction={vi.fn()}
        onQuickReply={vi.fn()}
        finder={{} as FinderContext}
        adjustChoices={{} as AdjustChoicesStore}
        writeCardEdits={{}}
        onWriteCardEdit={vi.fn()}
        generated={undefined}
        isSavingRecipe={false}
        isRecipeFavourited={false}
        onSaveRecipe={vi.fn()}
        onFavouriteRecipe={vi.fn()}
        onRetry={vi.fn()}
        surfaces={{ onOpen: vi.fn(), onTogglePin: vi.fn() }}
        pinnedBlockIndex={1}
      />,
    );
    expect(screen.getAllByText("Pinned")).toHaveLength(1);
    expect(screen.getAllByText("Pin")).toHaveLength(1);
  });
});

describe("the action row under a reply", () => {
  it("holds Regenerate on the reply that can be retried", () => {
    renderRow(
      { content: "Try a lentil stew." },
      { isRetryTarget: true, isLatestReply: true },
    );
    expect(screen.getByTestId("reply-actions-1").textContent).toContain(
      "Regenerate",
    );
  });

  it("is drawn under the newest reply", () => {
    renderRow({ content: "Try a lentil stew." }, { isLatestReply: true });
    expect(screen.getByTestId("reply-actions-1")).toBeTruthy();
    expect(screen.queryByText("Regenerate")).toBeNull();
  });

  // Owner 2026-12-15: an older reply's speaker/flag row sat orphaned under the
  // header whenever its text scrolled away. Only the newest reply draws it;
  // an older one shows it on a long-press, and hides it on the next.
  it("waits for a long-press under an older reply", () => {
    renderRow({ content: "Try a lentil stew." });
    expect(screen.queryByTestId("reply-actions-1")).toBeNull();
    const longPress = () =>
      act(() =>
        (
          reactProps(screen.getByTestId("reply-press-1"))
            .onLongPress as () => void
        )(),
      );
    longPress();
    expect(screen.getByTestId("reply-actions-1")).toBeTruthy();
    expect(haptics.selection).toHaveBeenCalledTimes(1);
    longPress();
    expect(screen.queryByTestId("reply-actions-1")).toBeNull();
  });

  // Privacy audit G7: every saved reply can be reported. A screen reader has
  // no dependable long-press, so there every reply keeps its row.
  it("is drawn under every reply while a screen reader runs", () => {
    a11y.screenReaderEnabled = true;
    renderRow({ content: "Try a lentil stew." });
    expect(screen.getByTestId("reply-actions-1")).toBeTruthy();
  });

  it("keeps the row's press area out of the screen reader's way", () => {
    renderRow({ content: "Try a lentil stew." });
    expect(reactProps(screen.getByTestId("reply-press-1")).accessible).toBe(
      false,
    );
  });

  it("offers read aloud under an ordinary reply", () => {
    renderRow(
      { content: "Try a lentil stew." },
      { isLatestReply: true },
      vi.fn(),
    );
    const row = screen.getByTestId("reply-actions-1");
    expect(within(row).queryByLabelText("Read aloud")).not.toBeNull();
  });

  // The row's speak button is hidden from screen readers because the
  // ChatBubble carries read aloud as an accessibility action. A finder
  // reply draws no ChatBubble, so a speak button there would be touch-only.
  it("offers no read aloud under a finder reply, which has no bubble", () => {
    renderRow(
      { content: "Here are three dinners." },
      { hasFinderBlock: true, isLatestReply: true },
      vi.fn(),
    );
    // The row is still drawn (report stays); only read aloud is left out.
    const row = screen.getByTestId("reply-actions-1");
    expect(within(row).queryByLabelText("Read aloud")).toBeNull();
  });

  it("is not drawn under the user's own message", () => {
    renderRow(
      { role: "user", content: "What's for dinner?" },
      { isAssistant: false },
    );
    expect(screen.queryByTestId("reply-actions-1")).toBeNull();
  });
});

// Coach v2 step 1: thumbs on a saved Coach reply, under it and as row actions.
describe("the thumbs on a reply", () => {
  const latest = { isLatestReply: true };

  it("are drawn under an ordinary reply, starting from its saved rating", () => {
    renderRow(
      {
        content: "Try a lentil stew.",
        metadata: { feedback: { rating: "up", at: "2026-12-18T22:00:00Z" } },
      },
      latest,
    );
    const row = screen.getByTestId("reply-actions-1");
    expect(within(row).getByRole("button", { name: "Helpful" })).toBeTruthy();
    expect(screen.getByTestId("bubble").getAttribute("data-rating")).toBe("up");
  });

  it("are not offered on a held reply, still finishing in the footer", () => {
    renderRow({ content: "Try a lentil stew." }, { ...latest, isHeld: true });
    expect(screen.queryByRole("button", { name: "Helpful" })).toBeNull();
    expect(screen.getByTestId("bubble").getAttribute("data-rating")).toBe(
      "none",
    );
  });

  it("are not offered on a fixed safety reply", () => {
    renderRow({ content: STANDARD_SAFETY_MESSAGE }, latest);
    expect(screen.queryByRole("button", { name: "Helpful" })).toBeNull();
    expect(screen.getByTestId("bubble").getAttribute("data-rating")).toBe(
      "none",
    );
  });

  it("are not offered on the user's own message", () => {
    renderRow(
      { role: "user", content: "What's for dinner?" },
      { isAssistant: false },
    );
    expect(screen.getByTestId("bubble").getAttribute("data-rating")).toBe(
      "none",
    );
  });
});
