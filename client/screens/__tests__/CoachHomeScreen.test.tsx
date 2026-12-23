// @vitest-environment jsdom
/**
 * How the new Coach home wires its docked "Today" line to the timeline, the
 * day sheet and the "+" menu. The parts have their own tests.
 */
import React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { AccessibilityInfo } from "react-native";
import { OpenWeekContext } from "@/components/coach/open-week-context";
import { ShopWeekContext } from "@/components/coach/shop-week-context";
import CoachHomeScreen from "../CoachHomeScreen";
import { OFFER_TEXT } from "@shared/lib/finder-fallback-text";

const {
  timeline,
  turn,
  line,
  list,
  plus,
  week,
  grocery,
  navigate,
  voice,
  finderOptions,
  sendFinderAction,
  sendFrom,
  toastInfo,
  recipes,
  pro,
} = vi.hoisted(() => ({
  pro: { value: true },
  sendFrom: vi.fn(),
  toastInfo: vi.fn(),
  recipes: {
    options: {} as object,
    card: null as null | object,
    state: {
      savedIds: new Map<number, number>(),
      savingIds: new Set<number>(),
      favouriteIds: new Set<number>(),
      onSave: () => {},
      onFavourite: () => {},
      onOpen: () => {},
    },
  },
  voice: { active: false },
  sendFinderAction: vi.fn(async () => true),
  finderOptions: {
    current: {} as {
      send: (action: object, label: string) => Promise<boolean>;
    },
  },
  navigate: vi.fn(),
  timeline: { value: {} as Record<string, unknown> },
  turn: { sentText: null as string | null },
  line: {
    props: {} as { hidden: boolean; onOpenChange: (open: boolean) => void },
  },
  list: {
    props: {} as {
      watchedId: number | null;
      renderMessage: (row: { message: object }) => React.ReactNode;
      onWatchedVisibleChange: (visible: boolean) => void;
      onAwayFromEndChange: (away: boolean) => void;
      extraData: object;
    },
  },
  plus: { disabled: undefined as boolean | undefined },
  week: {
    props: {} as { open: boolean; onClosed: () => void },
  },
  grocery: {
    props: {} as {
      listId: number | null;
      open: boolean;
      onClosed: () => void;
    },
  },
}));

vi.mock("@react-navigation/native", () => ({
  useIsFocused: () => true,
  useNavigation: () => ({
    navigate,
    addListener: () => () => {},
    getParent: () => undefined,
  }),
}));
vi.mock("@/components/coach/CoachChatBase", () => ({
  CoachChatBase: (props: {
    children?: React.ReactNode;
    inlineBanner?: React.ReactNode;
  }) => (
    <div data-testid="chat">
      {props.children}
      {props.inlineBanner}
    </div>
  ),
}));
vi.mock("@/components/coach/HoldToTalk", () => ({
  HoldToTalkMic: () => null,
  VoicePanel: () => null,
  useHoldToTalk: () => ({ mode: "off" }),
}));
vi.mock("@/components/coach/CoachDrawer", () => ({ CoachDrawer: () => null }));
vi.mock("@/components/coach/CoachCardHost", () => ({
  CoachCardHost: (p: {
    content: string;
    askText: string | null;
    onAction: (action: Record<string, unknown>) => void;
  }) => (
    <div
      data-testid="cards"
      data-content={p.content}
      data-ask={p.askText ?? "none"}
    >
      <button onClick={() => p.onAction({ type: "open_scanner" })}>
        Open scanner
      </button>
    </div>
  ),
}));
vi.mock("@/components/UpgradeModal", () => ({
  UpgradeModal: (p: { visible: boolean }) =>
    p.visible ? <p>upgrade</p> : null,
}));
vi.mock("@/components/ChatBubble", () => ({
  ChatBubble: (p: { content: string }) => <p>{p.content}</p>,
}));
vi.mock("@/hooks/useCoachHomeRecipes", () => ({
  useCoachHomeRecipes: (options: object) => {
    recipes.options = options;
    return recipes.state;
  },
}));
vi.mock("@/components/coach/CoachGeneratedRecipe", () => ({
  CoachGeneratedRecipe: (p: object) => {
    recipes.card = p;
    return <span>recipe card</span>;
  },
}));
vi.mock("@/hooks/useCoachHomeFinder", () => ({
  useCoachHomeFinder: (options: unknown) => {
    finderOptions.current = options as typeof finderOptions.current;
    return { finder: {}, adjustChoices: new Map() };
  },
}));
vi.mock("@/components/coach/CoachVoiceCallBar", () => ({
  default: () => null,
}));
vi.mock("@/components/coach/CoachLiveExchange", () => ({
  CoachLiveExchange: () => null,
}));
vi.mock("@/components/coach/CoachPlusMenu", () => ({
  default: () => null,
  CoachPlusButton: () => null,
  usePlusMenu: (disabled?: boolean) => {
    plus.disabled = disabled;
    return { open: false, toggle: vi.fn(), buttonRef: { current: null } };
  },
}));
vi.mock("@/components/coach/CoachTodayLine", () => ({
  default: (props: typeof line.props) => {
    line.props = props;
    return null;
  },
}));
vi.mock("@/components/coach/CoachWeekSheet", () => ({
  default: (props: typeof week.props) => {
    week.props = props;
    return null;
  },
}));
vi.mock("@/components/coach/CoachGrocerySheet", () => ({
  default: (props: typeof grocery.props) => {
    grocery.props = props;
    return null;
  },
}));
vi.mock("@/hooks/useGroceryRemoval", () => ({
  useGroceryRemovals: () => ({ undo: null }),
}));
vi.mock("@/components/coach/TimelineList", () => ({
  TimelineList: (props: typeof list.props) => {
    list.props = props;
    return (
      <>
        <OpenWeekButton />
        <OpenListButton />
      </>
    );
  },
}));
vi.mock("@/context/ToastContext", () => ({
  useToast: () => ({ info: toastInfo, error: vi.fn(), success: vi.fn() }),
}));
vi.mock("@/hooks/usePremiumFeatures", () => ({
  usePremiumFeature: () => pro.value,
}));
vi.mock("@/hooks/useLocalToday", () => ({ useLocalToday: () => "2026-12-22" }));
vi.mock("@/hooks/useCoachTimeline", () => ({
  useCoachTimeline: () => timeline.value,
}));
vi.mock("@/hooks/useCoachHomeTurn", () => ({
  useCoachHomeTurn: () => ({
    inputText: "",
    setInputText: vi.fn(),
    error: null,
    atDailyLimit: false,
    clearDailyLimit: vi.fn(),
    sentText: turn.sentText,
    pendingReply: null,
    photoKind: null,
    isStreaming: false,
    textStore: {},
    send: vi.fn(),
    sendHandoff: vi.fn(),
    sendFinderAction,
    sendFrom,
    isSendingPhoto: false,
    conversationId: 7,
  }),
}));
vi.mock("@/hooks/useShopForWeek", () => ({
  useShopForWeek: (onOpen: (listId: number, opener: object) => void) => ({
    open: (opener: object) => onOpen(9, opener),
  }),
}));
vi.mock("@/hooks/useCoachHomeVoice", () => ({
  useCoachHomeVoice: () => ({
    active: voice.active,
    canCall: false,
    resend: vi.fn(),
    VoiceNoticeModal: () => null,
  }),
}));

/** Stands in for the week card's button, deep in the timeline. */
function OpenWeekButton() {
  const openWeek = React.useContext(OpenWeekContext);
  const ref = React.useRef<never>(null);
  return (
    <button ref={ref} onClick={() => openWeek?.(ref)}>
      Open the week
    </button>
  );
}

/** The same, for the list "Shop for it" made. */
function OpenListButton() {
  const shopping = React.useContext(ShopWeekContext);
  const ref = React.useRef<never>(null);
  return (
    <button ref={ref} onClick={() => shopping?.open(ref)}>
      Open the list
    </button>
  );
}

const totals = { calories: 590, protein: 20, carbs: 40, fat: 20 };
const reply = {
  id: 4,
  role: "assistant",
  content: "Here is today so far.",
  createdAt: "2026-12-22T12:00:00Z",
  metadata: {
    blocks: [
      {
        type: "day_log",
        date: "2026-12-22",
        snapshot: { totals, goals: totals, items: [], planned: [] },
      },
    ],
  },
};
const loaded = {
  data: { pages: [{ messages: [reply] }] },
  isPending: false,
  isLoading: false,
  isError: false,
  hasNextPage: false,
  isFetchingNextPage: false,
  fetchNextPage: vi.fn(),
};

beforeEach(() => {
  timeline.value = loaded;
  turn.sentText = null;
  voice.active = false;
  sendFinderAction.mockClear();
});

describe("CoachHomeScreen: the Today line", () => {
  it("steps aside at the day log and follows it once scrolled back", () => {
    render(<CoachHomeScreen />);
    expect(list.props.watchedId).toBe(4);
    expect(line.props.hidden).toBe(true);
    act(() => list.props.onAwayFromEndChange(true));
    expect(line.props.hidden).toBe(false);
    act(() => list.props.onWatchedVisibleChange(true));
    expect(line.props.hidden).toBe(true);
  });

  it("shows while a new answer pushes the day log up", () => {
    turn.sentText = "and tomorrow?";
    render(<CoachHomeScreen />);
    expect(line.props.hidden).toBe(false);
  });

  it("waits for the chat to load, but not for a connection", () => {
    const first = { ...loaded, data: undefined, isPending: true };
    timeline.value = { ...first, isLoading: true, fetchStatus: "fetching" };
    const { rerender } = render(<CoachHomeScreen />);
    expect(line.props.hidden).toBe(true);
    // Offline: the read is paused, still pending.
    timeline.value = { ...first, isLoading: false, fetchStatus: "paused" };
    rerender(<CoachHomeScreen />);
    act(() => list.props.onAwayFromEndChange?.(false));
    expect(line.props.hidden).toBe(false);
  });

  it("hides the chat from screen readers and closes the + menu while the day is open", () => {
    render(<CoachHomeScreen />);
    const chatHidden = () =>
      screen.getByTestId("chat").parentElement?.getAttribute("aria-hidden");
    expect(chatHidden()).toBeNull();
    expect(plus.disabled).toBe(false);
    act(() => line.props.onOpenChange(true));
    expect(chatHidden()).toBe("true");
    expect(plus.disabled).toBe(true);
    act(() => line.props.onOpenChange(false));
    expect(chatHidden()).toBeNull();
  });
});

describe("CoachHomeScreen: asking again", () => {
  const question = {
    ...reply,
    id: 3,
    role: "user",
    content: "How is today going?",
    metadata: null,
  };
  const asked = () => {
    timeline.value = {
      ...loaded,
      data: { pages: [{ messages: [reply, question] }] },
    };
    render(<CoachHomeScreen />);
    render(<>{list.props.renderMessage({ message: reply })}</>);
    return screen.getByTestId("cards").getAttribute("data-ask");
  };
  afterEach(() => {
    pro.value = true;
  });

  it("gives a reply's cards the question it answered", () => {
    expect(asked()).toBe("How is today going?");
  });

  it("does not without Coach Pro: no card would come back", () => {
    pro.value = false;
    expect(asked()).toBe("none");
  });
});

describe("CoachHomeScreen: a reply's Open scanner button", () => {
  beforeEach(() => {
    sendFrom.mockClear();
    navigate.mockClear();
    toastInfo.mockClear();
  });
  afterEach(() => {
    pro.value = true;
  });
  const tap = () => {
    render(<CoachHomeScreen />);
    render(<>{list.props.renderMessage({ message: reply })}</>);
    fireEvent.click(screen.getByText("Open scanner"));
  };

  it("starts a scan turn, as the + menu does", () => {
    tap();
    expect(sendFrom).toHaveBeenCalledExactlyOnceWith("scan");
    expect(navigate).not.toHaveBeenCalled();
  });

  it("says to wait while a reply is on its way", () => {
    turn.sentText = "and tomorrow?";
    tap();
    expect(sendFrom).not.toHaveBeenCalled();
    expect(toastInfo).toHaveBeenCalledWith(
      "Wait for this reply to finish, then scan",
    );
  });

  it("says why it cannot during a voice call", () => {
    voice.active = true;
    tap();
    expect(sendFrom).not.toHaveBeenCalled();
    expect(toastInfo).toHaveBeenCalledWith("End the voice call to scan");
  });

  it("offers the upgrade once Coach Pro has ended", () => {
    pro.value = false;
    tap();
    expect(sendFrom).not.toHaveBeenCalled();
    expect(screen.getByText("upgrade")).toBeTruthy();
  });
});

describe("CoachHomeScreen: recipe search cards", () => {
  const search = {
    ...reply,
    content: "1. Tomato soup. Reply with a number.",
    metadata: {
      blocks: [
        {
          type: "recipe_results",
          source: "community",
          items: [],
          actions: [],
          notice: "no_matches",
          flow: {
            flowId: "2f1c2f52-7a4e-4a53-9f5e-6f3c1f0f2b11",
            stage: "results",
            request: "tomato soup",
            query: { q: "tomato soup" },
            round: 0,
            shownIds: [],
          },
        },
      ],
    },
  };
  const draw = (message: typeof search | typeof reply) => {
    timeline.value = { ...loaded, data: { pages: [{ messages: [message] }] } };
    render(<CoachHomeScreen />);
    render(<>{list.props.renderMessage({ message })}</>);
  };

  it("leave out the text that only repeats them", () => {
    draw(search);
    expect(screen.queryByText(/Reply with a number/)).toBeNull();
  });

  it("keep the Coach's own words above the card", () => {
    const flow = search.metadata.blocks[0].flow;
    const message = {
      ...reply,
      content: `Good for a cold day.\n\n${OFFER_TEXT}`,
      metadata: { blocks: [{ type: "recipe_offer", flow }] },
    };
    timeline.value = { ...loaded, data: { pages: [{ messages: [message] }] } };
    render(<CoachHomeScreen />);
    render(<>{list.props.renderMessage({ message })}</>);
    expect(screen.getByText("Good for a cold day.")).toBeTruthy();
    // The offer itself is the card's to say.
    expect(screen.queryByText(/make this into a recipe/)).toBeNull();
    expect(screen.getByTestId("cards").getAttribute("data-content")).toBe(
      OFFER_TEXT,
    );
  });

  it("send their taps as a turn, but not while a voice call is on", async () => {
    const action = { type: "none_of_these" };
    const { rerender } = render(<CoachHomeScreen />);
    expect(await finderOptions.current.send(action, "None")).toBe(true);
    expect(sendFinderAction).toHaveBeenCalledWith(action, "None");

    sendFinderAction.mockClear();
    voice.active = true;
    rerender(<CoachHomeScreen />);
    expect(await finderOptions.current.send(action, "None")).toBe(false);
    expect(sendFinderAction).not.toHaveBeenCalled();
  });

  it("other replies keep their text", () => {
    draw(reply);
    expect(screen.getByText("Here is today so far.")).toBeTruthy();
  });
});

describe("CoachHomeScreen: a recipe the Coach wrote", () => {
  const written = (id: number, savedRecipeId?: number) => ({
    id,
    conversationId: 33,
    role: "assistant",
    content: "Here's a recipe for you!",
    createdAt: "2026-12-22T12:00:00Z",
    metadata: {
      metadataVersion: 1,
      recipe: {
        title: "Soup",
        description: "",
        difficulty: "Easy",
        timeEstimate: "30 minutes",
        servings: 2,
        ingredients: [],
        instructions: [],
        dietTags: [],
      },
      allergenWarning: "Contains milk",
      imageUrl: null,
      ...(savedRecipeId && { savedRecipeId }),
    },
  });
  const show = (message: ReturnType<typeof written>) => {
    timeline.value = {
      ...loaded,
      data: { pages: [{ messages: [written(9), message] }] },
    };
    render(<CoachHomeScreen />);
    render(<>{list.props.renderMessage({ message })}</>);
  };
  const fresh = { ...recipes.state };
  beforeEach(() => {
    recipes.state = fresh;
    recipes.card = null;
  });

  it("is drawn under its reply, with the chat it came from", () => {
    show(written(8));
    expect(screen.getByText("Here's a recipe for you!")).toBeTruthy();
    expect(recipes.card).toMatchObject({
      messageId: 8,
      conversationId: 33,
      live: false,
      savedId: null,
      saving: false,
      favourited: false,
    });
    expect(recipes.options).toEqual({
      loaded: true,
      newestReplyId: 9,
      newestRecipe: { title: "Soup", allergenWarning: "Contains milk" },
    });
  });

  it("knows an earlier save from the reply alone, and its heart", () => {
    recipes.state = { ...fresh, favouriteIds: new Set([90]) };
    show(written(8, 90));
    expect(recipes.card).toMatchObject({ savedId: 90, favourited: true });
  });

  // The list redraws its rows only when this changes.
  it("tells the list when it is being saved, saved or a favourite", () => {
    const state = {
      savedIds: new Map([[8, 90]]),
      savingIds: new Set([8]),
      favouriteIds: new Set([90]),
    };
    recipes.state = { ...fresh, ...state };
    show(written(8));
    expect(list.props.extraData).toMatchObject(state);
  });

  it("other replies have none", () => {
    timeline.value = loaded;
    render(<CoachHomeScreen />);
    render(<>{list.props.renderMessage({ message: reply })}</>);
    expect(recipes.card).toBeNull();
  });
});

describe("CoachHomeScreen: the full week", () => {
  it("opens over a chat hidden from screen readers, then gives the button back", () => {
    const event = vi.fn();
    (
      AccessibilityInfo as { sendAccessibilityEvent?: unknown }
    ).sendAccessibilityEvent = event;
    render(<CoachHomeScreen />);
    const chatHidden = () =>
      screen.getByTestId("chat").parentElement?.getAttribute("aria-hidden");
    expect(week.props.open).toBe(false);
    fireEvent.click(screen.getByText("Open the week"));
    expect(week.props.open).toBe(true);
    expect(chatHidden()).toBe("true");
    expect(plus.disabled).toBe(true);
    expect(event).not.toHaveBeenCalled();
    act(() => week.props.onClosed());
    expect(week.props.open).toBe(false);
    expect(chatHidden()).toBeNull();
    expect(event).toHaveBeenCalledWith(
      screen.getByText("Open the week"),
      "focus",
    );
  });

  it("opens the grocery list over the chat, without leaving it", () => {
    render(<CoachHomeScreen />);
    expect(grocery.props).toMatchObject({ listId: null, open: false });
    fireEvent.click(screen.getByText("Open the list"));
    expect(grocery.props).toMatchObject({ listId: 9, open: true });
    expect(navigate).not.toHaveBeenCalled();
    act(() => grocery.props.onClosed());
    expect(grocery.props.open).toBe(false);
  });
});
