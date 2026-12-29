// @vitest-environment jsdom
/**
 * How the new Coach home wires the calories at its top, the day, the calendar
 * and the "+" menu to the timeline. The parts have their own tests.
 */
import React from "react";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import * as ReactNative from "react-native";
import {
  type ViewInstance,
  AccessibilityInfo,
  Alert,
  AppState,
  Keyboard,
} from "react-native";
import { OpenWeekContext } from "@/components/coach/open-week-context";
import { messageSent } from "@/lib/composed-uses";
import { ComposedOpenContext } from "@/components/coach/composed-open-context";
import { CardPressContext } from "@/components/coach/card-press-context";
import { ShopWeekContext } from "@/components/coach/shop-week-context";
import CoachHomeScreen from "../CoachHomeScreen";
import type { MessageLine } from "@/components/coach/MessageLine";
import { DRAWER_AREAS } from "@/components/coach/coach-drawer-utils";
import { runCoachBlockAction } from "@/components/coach/coach-block-actions";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  clearChatCook,
  endChatCook,
  getChatCook,
  isCookStepOpen,
  setCookStepOpen,
  startChatCook,
} from "@/lib/chat-cook-session";
import { OFFER_TEXT } from "@shared/lib/finder-fallback-text";

const {
  timeline,
  turn,
  left,
  day,
  list,
  plus,
  week,
  grocery,
  navigate,
  route,
  voice,
  finderOptions,
  sendFinderAction,
  sendFrom,
  toastInfo,
  toastError,
  recipes,
  pro,
  cards,
  cooked,
  menu,
  menuPage,
  lists,
  mic,
  words,
  phone,
  person,
  notices,
  past,
  calendar,
  days,
  chat,
  finding,
  replies,
  sendAgain,
  reading,
  saved,
  stale,
  syncRings,
} = vi.hoisted(() => ({
  /** Brings the phone's rings in line with the cooking timers. */
  syncRings: vi.fn(async () => {}),
  stale: vi.fn(),
  /** What the Coach wrote in the notebook. */
  saved: {
    asked: {} as Record<
      "notebook" | "focused" | "sending" | "covered",
      boolean
    >,
    saves: [] as object[],
    undo: vi.fn(),
  },
  /** Each reply's props, by message. */
  replies: new Map<
    number,
    {
      live: boolean;
      newest: boolean;
      recipeKept: boolean;
      isSpeaking: boolean;
      onSpeak?: (id: number, words: string) => void;
      onRetry?: () => void;
      onOlderMenu: (open: boolean) => void;
    }
  >(),
  sendAgain: vi.fn(async (_question: object) => true),
  reading: { speak: vi.fn(), stop: vi.fn(), id: null as number | null },
  /** The search, and the panel's props while it is open. */
  finding: {
    neighbour: vi.fn(
      async (_way: string): Promise<number | null | "failed"> => null,
    ),
    ended: vi.fn(),
    props: null as null | {
      active: boolean;
      fieldRef: React.RefObject<unknown>;
      onOpen: (id: number) => Promise<string>;
      onClose: () => void;
    },
  },
  person: { under18: false },
  /** The AI notices shown so far; the other tests never get an answer. */
  notices: { read: () => new Promise<object[]>(() => {}) },
  /** What the recipe hook was asked for. */
  cooked: { asked: [] as unknown[] },
  mic: {
    props: {} as { onSend: (text: string) => boolean | void },
    send: vi.fn(async (_text: string) => true),
    mode: "off",
  },
  /** Cook mode's listening, and what it was given. */
  words: {
    args: {} as {
      allowed: boolean;
      paused: boolean;
      onPhrase: (said: string) => void;
      onStopped: (why: "not-allowed" | "not-downloaded" | "failed") => void;
    },
    state: { available: true, on: false, start: vi.fn(), stop: vi.fn() },
  },
  phone: {
    speaking: false,
    screenReader: false,
    reducedMotion: false,
    focused: true,
    picking: false,
  },
  menu: {
    props: {} as {
      open?: boolean;
      onSelect: (area: object) => void;
      returnFocusRef?: object;
      progress?: object;
      drag?: object;
    },
  },
  /** What moves the page: the menu gets two of them, the page the third. */
  menuPage: { progress: {}, drag: {}, pageStyle: { left: 41 } },
  lists: { value: { data: undefined as { id: number }[] | undefined } },
  /** What a tap on the stand-in card asks for. */
  cards: { action: null as Record<string, unknown> | null },
  pro: { value: true },
  sendFrom: vi.fn(),
  toastInfo: vi.fn(),
  toastError: vi.fn(),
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
  voice: { active: false, noticeOpen: false },
  sendFinderAction: vi.fn(async () => true),
  finderOptions: {
    current: {} as {
      send: (action: object, label: string) => Promise<boolean>;
      onUpgrade: () => void;
    },
  },
  navigate: vi.fn(),
  /** What the screen was opened with. */
  route: { params: undefined as object | undefined, setParams: vi.fn() },
  timeline: { value: {} as Record<string, unknown> },
  past: {
    value: null as object | null,
    open: vi.fn(async (_anchor: object) => "opened"),
    close: vi.fn(),
    cancel: vi.fn(),
  },
  /** The calendar's props while it is open. */
  calendar: {
    props: null as null | {
      startDay: string | null;
      active: boolean;
      onGo: (day: string) => Promise<string>;
      onOpenLog: (day: string) => void;
      onClose: () => void;
      titleRef: object;
    },
  },
  days: {
    asked: {} as { months: string[]; away: boolean; newest?: object },
    lines: {} as Record<string, string>,
  },
  chat: {
    focusField: (_focused: boolean) => {},
    bar: null as React.ComponentProps<typeof MessageLine> | null,
  },
  turn: {
    focused: false,
    sentText: null as string | null,
    unsent: [] as {
      id: string;
      text: string;
      reason: string;
      canRetry: boolean;
      after: number | null;
      loaded: boolean;
      sentAt: number;
    }[],
    retryUnsent: vi.fn(),
    editUnsent: vi.fn(),
    checkingChat: false,
    unsureQuestion: null as number | null,
    screenContext: undefined as string | undefined,
    pages: [] as { id: number }[][],
    scrollToEnd: () => {},
    inputText: "",
    setInputText: vi.fn(),
    readChat: vi.fn(async () => true),
  },
  left: {
    props: {} as {
      disabled: boolean;
      onOpen: (button: { current: null }) => void;
    },
  },
  day: {
    props: {} as {
      open: boolean;
      date: string | null;
      onClosed: () => void;
    },
  },
  list: {
    props: {} as {
      rows: { key: string }[];
      stay: boolean;
      renderMessage: (row: { message: object }) => React.ReactNode;
      onAwayFromEndChange: (away: boolean) => void;
      onRestAtEnd: () => void;
      extraData: object;
      footer: React.ReactNode;
      landedId: number | null;
      past?: { startAt: object; onLoadNewer: () => void; onEnd: () => void };
      onLoadOlder: () => void;
      onTopDayChange: (day: string | null) => void;
    },
  },
  plus: {
    disabled: undefined as boolean | undefined,
    open: false,
    toggle: vi.fn(),
    closed: vi.fn(),
  },
  week: {
    props: {} as { open: boolean; onClosed: () => void },
  },
  grocery: {
    props: {} as {
      listId: number | null;
      open: boolean;
      onClosed: () => void;
      onAllLists: () => void;
    },
  },
}));

const mockUnread = vi.hoisted(() => ({ recipe: false }));
/** Null: the test machine's own. */
const clock = vi.hoisted(() => ({ zone: null as string | null }));
vi.mock("@/lib/timezone", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/timezone")>();
  return {
    ...real,
    getDeviceTimezone: () => clock.zone ?? real.getDeviceTimezone(),
  };
});
vi.mock("@/hooks/useGeneratedRecipeNotices", () => ({
  useHasUnreadGeneratedRecipe: () => mockUnread.recipe,
}));
vi.mock("@/lib/composed-uses", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/composed-uses")>()),
  messageSent: vi.fn(),
}));
vi.mock("@react-navigation/native", () => ({
  useIsFocused: () => phone.focused,
  useNavigation: () => ({
    navigate,
    setParams: route.setParams,
    addListener: () => () => {},
    getParent: () => undefined,
  }),
  useRoute: () => ({ params: route.params }),
}));
vi.mock("@/navigation/navigationRef", () => ({
  navigationRef: { isReady: () => false, navigate: vi.fn() },
}));
vi.mock("@/components/coach/CoachChatBase", () => ({
  CoachChatBase: (props: {
    header?: React.ReactNode;
    children?: React.ReactNode;
    inlineBanner?: React.ReactNode;
    inputBar: React.ReactElement<React.ComponentProps<typeof MessageLine>>;
  }) => {
    const bar = props.inputBar.props;
    chat.focusField = bar.onFocusChange;
    chat.bar = bar;
    return (
      <div data-testid="chat" data-placeholder={bar.placeholder}>
        {props.header}
        {props.children}
        {props.inlineBanner}
        {bar.scan}
        {bar.mic}
        {bar.bloom}
      </div>
    );
  },
}));
vi.mock("@/components/coach/HoldToTalk", () => ({
  HoldToTalkMic: (p: { listen?: { on: boolean; toggle: () => void } }) =>
    p.listen ? (
      <button onClick={p.listen.toggle} data-on={p.listen.on}>
        listen
      </button>
    ) : null,
  useHoldToTalk: (p: typeof mic.props) => {
    mic.props = p;
    return { mode: mic.mode };
  },
}));
vi.mock("@/components/coach/TalkBloom", () => ({
  TalkBloom: (p: { on: boolean }) => <i data-testid="bloom" data-on={p.on} />,
  TalkWords: (p: { talk: { mode: string } }) => (
    <i data-testid="talk-words" data-mode={p.talk.mode} />
  ),
}));
vi.mock("@/hooks/useSpokenWords", () => ({
  useSpokenWords: (args: typeof words.args) => {
    words.args = args;
    return words.state;
  },
}));
vi.mock("@/lib/speaking", () => ({ useSpeaking: () => phone.speaking }));
vi.mock("@/hooks/useAccessibility", () => ({
  useAccessibility: () => ({
    reducedMotion: phone.reducedMotion,
    screenReaderEnabled: phone.screenReader,
  }),
}));
vi.mock("@/components/coach/useMenuPage", () => ({
  useMenuPage: () => menuPage,
}));
vi.mock("@/components/coach/CoachDrawer", () => ({
  CoachDrawer: (props: typeof menu.props) => {
    menu.props = props;
    return null;
  },
}));
vi.mock("@/hooks/useGroceryList", () => ({
  useGroceryLists: () => lists.value,
}));
vi.mock("@/components/coach/CoachCardHost", () => ({
  CoachCardHost: (p: {
    content: string;
    askText: string | null;
    blocks: readonly { type: string; status?: string }[];
    places?: readonly number[];
    saidOn?: string;
    onAction: (action: Record<string, unknown>) => void;
  }) => (
    <div
      data-status={p.blocks.map((b) => b.status ?? b.type).join()}
      onClick={() => cards.action && p.onAction(cards.action)}
      data-testid="cards"
      data-places={p.places?.join()}
      data-said={p.saidOn}
      data-content={p.content}
      data-ask={p.askText ?? "none"}
    >
      <button onClick={() => p.onAction({ type: "open_scanner" })}>
        Open scanner
      </button>
    </div>
  ),
}));
vi.mock("@/context/AuthContext", () => ({
  useAuthContext: () => ({ user: { id: 41, under18: person.under18 } }),
}));
vi.mock("@/lib/cook-timer-rings", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/cook-timer-rings")>()),
  syncCookTimerRings: syncRings,
}));
vi.mock("@/components/coach/chat-cook/CoachCookPanel", () => ({
  default: (p: {
    onDock: () => void;
    heard: { word: string; n: number } | null;
  }) => (
    <button
      onClick={p.onDock}
      data-heard={p.heard?.word}
      data-count={p.heard?.n}
    >
      step
    </button>
  ),
}));
vi.mock("@/components/coach/chat-cook/CoachCookDock", () => ({
  CoachCookDock: (p: {
    onOpen: () => void;
    takeFocus: boolean;
    disabled: boolean;
  }) => (
    <button onClick={p.onOpen} data-focus={p.takeFocus} disabled={p.disabled}>
      docked
    </button>
  ),
}));
vi.mock("@/components/coach/chat-cook/CoachCookAlarm", () => ({
  CoachCookAlarm: () => <span>alarm</span>,
}));
// The real one, watched.
vi.mock("@/components/coach/coach-block-actions", async (importOriginal) => {
  const real =
    await importOriginal<
      typeof import("@/components/coach/coach-block-actions")
    >();
  return {
    ...real,
    runCoachBlockAction: vi.fn(real.runCoachBlockAction),
  };
});
vi.mock("@/components/UpgradeModal", () => ({
  UpgradeModal: (p: { visible: boolean }) =>
    p.visible ? <p>upgrade</p> : null,
}));
vi.mock("@/components/coach/Messages", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/components/coach/Messages")>()),
  YourWords: (p: { text: string }) => <p>{p.text}</p>,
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
vi.mock("@/components/coach/CoachHomeReply", () => ({
  CoachHomeReply: (p: {
    message: { id: number };
    text: string;
    live: boolean;
    newest: boolean;
    recipeKept: boolean;
    isSpeaking: boolean;
    onOlderMenu: (open: boolean) => void;
    children: React.ReactNode;
  }) => {
    replies.set(p.message.id, p);
    return (
      <div>
        {p.text.trim() ? <p>{p.text}</p> : null}
        {p.children}
      </div>
    );
  },
}));
vi.mock("@/hooks/useTTS", () => ({
  useTTS: () => ({
    speak: reading.speak,
    stop: reading.stop,
    speakingMessageId: reading.id,
  }),
}));
// The same objects each time: new ones would redraw the rows by themselves.
const { noFinder } = vi.hoisted(() => ({
  noFinder: { finder: {}, adjustChoices: new Map() },
}));
vi.mock("@/hooks/useCoachHomeFinder", () => ({
  useCoachHomeFinder: (options: unknown) => {
    finderOptions.current = options as typeof finderOptions.current;
    return noFinder;
  },
}));
vi.mock("@/components/coach/CoachVoiceCallBar", () => ({
  default: () => <p>call bar</p>,
}));
vi.mock("@/components/coach/CoachLiveExchange", () => ({
  CoachLiveExchange: (p: {
    sentText: string;
    lifting?: boolean;
    wordsRef?: unknown;
  }) => (
    <p data-lifting={p.lifting} data-place={p.wordsRef === lift.place}>
      {p.sentText}
    </p>
  ),
}));
vi.mock("@/components/coach/CoachPlusMenu", () => ({
  default: () => null,
  CoachScanButton: (p: {
    menu?: { open: boolean };
    onPress: () => void;
    disabled?: boolean;
  }) => (
    <button
      onClick={p.onPress}
      disabled={p.disabled}
      data-menu={p.menu !== undefined}
    >
      scan icon
    </button>
  ),
  usePlusMenu: (disabled?: boolean) => {
    plus.disabled = disabled;
    return {
      open: plus.open,
      toggle: plus.toggle,
      close: (how?: { picked?: boolean }) => {
        plus.open = false;
        plus.closed(how);
      },
      buttonRef: { current: null },
    };
  },
}));
vi.mock("@/components/coach/CaloriesLeft", () => ({
  default: (props: typeof left.props) => {
    left.props = props;
    return null;
  },
}));
vi.mock("@/components/coach/CoachDaySheet", () => ({
  default: (props: typeof day.props) => {
    day.props = props;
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
const { listEnd, listKeep, lift } = vi.hoisted(() => ({
  listKeep: vi.fn(),
  listEnd: vi.fn(),
  lift: {
    now: null as object | null,
    off: false,
    flying: false,
    place: () => {},
    begin: vi.fn(),
    end: vi.fn(),
  },
}));
vi.mock("@/components/coach/SendLift", () => ({
  SendLift: () => null,
  useSendLift: (off: boolean) => {
    lift.off = off;
    return {
      lift: lift.now,
      wordsRef: { current: null },
      messageRef: lift.place,
      screenRef: { current: null },
      chatRef: { current: null },
      begin: lift.begin,
      end: lift.end,
      isFlying: () => lift.flying,
    };
  },
}));
vi.mock("@/components/coach/TimelineList", () => ({
  AiNotice: () => <span>Your Coach is AI, not a person.</span>,
  TimelineList: ({
    ref,
    ...props
  }: typeof list.props & { ref?: React.Ref<object> }) => {
    list.props = props;
    React.useImperativeHandle(ref, () => ({
      scrollToEnd: listEnd,
      keepInView: listKeep,
    }));
    return (
      <>
        <OpenWeekButton />
        <OpenListButton />
        <CardButtons />
        <PressCardButton />
      </>
    );
  },
}));
vi.mock("@/context/ToastContext", () => ({
  useToast: () => ({ info: toastInfo, error: toastError, success: vi.fn() }),
}));
vi.mock("@/hooks/usePremiumFeatures", () => ({
  usePremiumFeature: () => pro.value,
}));
vi.mock("@/lib/ai-notice-log", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/ai-notice-log")>()),
  readAiNotices: () => notices.read(),
}));
vi.mock("@/hooks/useLocalToday", () => ({ useLocalToday: () => "2026-12-22" }));
vi.mock("@/hooks/useCoachTimeline", () => ({
  useCoachTimeline: () => timeline.value,
}));
vi.mock("@/hooks/useCoachDays", () => ({
  useDayLines: (asked: typeof days.asked) => {
    days.asked = asked;
    return days.lines;
  },
}));
vi.mock("@/components/coach/CoachCalendar", () => ({
  default: (p: NonNullable<typeof calendar.props>) => {
    calendar.props = p;
    return <p>calendar</p>;
  },
}));
vi.mock("@/components/coach/CoachSearch", () => ({
  default: (p: NonNullable<typeof finding.props>) => {
    finding.props = p;
    return <p>search panel</p>;
  },
}));
// Three results, the newest first.
vi.mock("@/hooks/useCoachSearch", () => ({
  useCoachSearch: () => {
    const [at, setAt] = React.useState<number | null>(null);
    const ids = [9, 4, 2];
    const index = at === null ? -1 : ids.indexOf(at);
    return {
      typed: "salmon",
      hasMore: false,
      results: ids.map((messageId) => ({
        messageId,
        role: "user",
        text: `salmon ${messageId}`,
        lines: [],
      })),
      at,
      setAt,
      place: index < 0 ? null : { index, newer: index > 0, older: index < 2 },
      neighbour: finding.neighbour,
      end: () => {
        finding.ended();
        setAt(null);
      },
    };
  },
}));
vi.mock("@/hooks/useCoachPast", () => ({
  useCoachPast: () => ({
    past: past.value,
    open: past.open,
    close: past.close,
    cancel: past.cancel,
  }),
}));
vi.mock("@/hooks/useCoachHomeSaves", () => ({
  useCoachHomeSaves: (asked: typeof saved.asked) => {
    saved.asked = asked;
    return { saves: saved.saves, undo: saved.undo };
  },
}));
vi.mock("@/hooks/useStaleReminders", () => ({ useStaleReminders: stale }));
vi.mock("@/components/coach/MemoryRefsTag", () => ({
  default: (p: { ids: readonly number[] }) => (
    <p>{`from the notebook ${p.ids.join()}`}</p>
  ),
}));
vi.mock("@/hooks/useCoachHomeTurn", () => ({
  useCoachHomeTurn: (p: {
    focused: boolean;
    screenContext?: string;
    pages: { id: number }[][];
    scrollToEnd: () => void;
  }) => {
    turn.focused = p.focused;
    turn.screenContext = p.screenContext;
    turn.pages = p.pages;
    turn.scrollToEnd = p.scrollToEnd;
    return {
      inputText: turn.inputText,
      setInputText: turn.setInputText,
      readChat: turn.readChat,
      error: null,
      atDailyLimit: false,
      clearDailyLimit: vi.fn(),
      sentText: turn.sentText,
      unsent: turn.unsent,
      retryUnsent: turn.retryUnsent,
      editUnsent: turn.editUnsent,
      checkingChat: turn.checkingChat,
      unsureQuestion: turn.unsureQuestion,
      pendingReply: null,
      photoKind: null,
      isStreaming: false,
      textStore: {},
      send: mic.send,
      sendAgain,
      sendHandoff: vi.fn(),
      sendFinderAction,
      sendFrom,
      isSendingPhoto: false,
      photoUnderWay: phone.picking,
      conversationId: 7,
    };
  },
}));
vi.mock("@/hooks/useCookRecipe", () => ({
  useCookRecipe: (...asked: unknown[]) => {
    cooked.asked = asked;
    return {
      title: "Bean chili",
      cards: [{ kind: "step", number: 1, text: "Chop the onion." }],
      ingredients: [],
      scaledFrom: null,
    };
  },
}));
vi.mock("@/hooks/useShopForWeek", () => ({
  useShopForWeek: (onOpen: (listId: number, opener: object) => void) => ({
    open: (opener: object) => onOpen(9, opener),
  }),
}));
vi.mock("@/hooks/useCoachHomeVoice", () => ({
  useCoachHomeVoice: () => ({
    active: voice.active,
    noticeOpen: voice.noticeOpen,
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

const CARD_HEADING = { id: "heading" } as unknown as ViewInstance;
const CARD_PART = { id: "part" } as unknown as ViewInstance;
/** Stands in for a heading of a card in the chat. */
function PressCardButton() {
  const onPress = React.useContext(CardPressContext);
  return (
    <button onClick={() => onPress?.(CARD_HEADING, CARD_PART)}>
      press a card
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

/** The same, for a composed card's buttons. */
function CardButtons() {
  const opens = React.useContext(ComposedOpenContext);
  const ref = React.useRef<never>(null);
  return (
    <>
      {(["today", "week", "groceries", "pantry"] as const).map((view) => (
        <button key={view} ref={ref} onClick={() => opens?.view(view, ref)}>
          {`card: ${view}`}
        </button>
      ))}
      <button onClick={() => opens?.day("2026-12-20", ref)}>card: a day</button>
    </>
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
  listKeep.mockClear();
  sendFinderAction.mockClear();
});

/** From the menu, as a tap on its row does it. */
const pickArea = (key: string) =>
  act(() => menu.props.onSelect(DRAWER_AREAS.find((a) => a.key === key)!));

describe("CoachHomeScreen: calories left", () => {
  it("hides the chat from screen readers and closes the + menu while the day is open", () => {
    render(<CoachHomeScreen />);
    const chatHidden = () =>
      screen.getByTestId("chat").parentElement?.getAttribute("aria-hidden");
    expect(chatHidden()).toBeNull();
    expect(plus.disabled).toBe(false);
    act(() => left.props.onOpen({ current: null }));
    expect(chatHidden()).toBe("true");
    expect(plus.disabled).toBe(true);
    act(() => day.props.onClosed());
    expect(chatHidden()).toBeNull();
  });

  // The day would cover the words and the way to stop, and the mic stays on.
  it("does not open the day while you talk", () => {
    const view = render(<CoachHomeScreen />);
    expect(left.props.disabled).toBe(false);
    mic.mode = "locked";
    view.rerender(<CoachHomeScreen />);
    expect(left.props.disabled).toBe(true);
    mic.mode = "off";
  });
});

describe("CoachHomeScreen: what the Coach remembered", () => {
  it("names the notes a reply used, under it", () => {
    const used = {
      ...reply,
      metadata: { blocks: [{ type: "memory_refs", ids: [5, 6] }] },
    };
    timeline.value = { ...loaded, data: { pages: [{ messages: [used] }] } };
    render(<CoachHomeScreen />);
    render(<>{list.props.renderMessage({ message: used })}</>);
    expect(screen.getByText("from the notebook 5,6")).toBeTruthy();
  });

  it("clears old phone reminders, and says when the chat is in front", () => {
    render(<CoachHomeScreen />);
    expect(stale).toHaveBeenLastCalledWith(true);
    expect(turn.focused).toBe(true);
  });
});

describe("CoachHomeScreen: under a reply", () => {
  const asked = {
    id: 5,
    conversationId: 7,
    role: "user",
    content: "what can I make?",
    createdAt: "2026-12-22T12:01:00Z",
  };
  const answer = {
    ...asked,
    id: 6,
    role: "assistant",
    content: "A warm bowl.",
  };
  const draw = () => {
    const view = render(<CoachHomeScreen />);
    const drawRows = () => {
      replies.clear();
      render(<>{list.props.renderMessage({ message: answer })}</>);
      return replies.get(6)!;
    };
    return { ...view, drawRows };
  };
  beforeEach(() => {
    timeline.value = {
      ...loaded,
      data: { pages: [{ messages: [answer, asked, reply] }] },
    };
    sendAgain.mockClear();
    reading.speak.mockClear();
    reading.stop.mockClear();
  });
  afterEach(() => {
    reading.id = null;
    mic.mode = "off";
    phone.focused = true;
    past.value = null;
  });

  it("asks again with the exchange out of sight, and shows it again if that fails", async () => {
    const say = vi.spyOn(AccessibilityInfo, "announceForAccessibility");
    say.mockClear();
    const { drawRows, rerender } = draw();
    const reply6 = drawRows();
    expect(reply6.live).toBe(true);
    const keys = () => list.props.rows.map((r) => r.key);
    sendAgain.mockImplementationOnce(async () => {
      turn.sentText = "what can I make?";
      return true;
    });
    await act(async () => reply6.onRetry?.());
    // The button and the reply just went from under a screen reader.
    expect(say).toHaveBeenCalledWith("Asking again");
    expect(sendAgain).toHaveBeenCalledWith({
      messageId: 5,
      content: "what can I make?",
      cardGoes: false,
    });
    expect(keys()).toEqual(["day-2026-12-22", "msg-4"]);
    // The reply above does not turn into the newest one meanwhile.
    expect(list.props.extraData).toMatchObject({ liveReplyId: 6 });
    // The turn still counts from the newest message the server had.
    expect(turn.pages).toEqual([[answer, asked, reply]]);
    turn.sentText = null;
    rerender(<CoachHomeScreen />);
    expect(keys()).toContain("msg-6");
  });

  describe("with a message that wasn't sent", () => {
    /** Failed after the newest message, unless said otherwise. */
    const unsent = (id: string, text: string, after = 6) => ({
      id,
      text,
      reason: "No.",
      canRetry: true,
      after,
      loaded: true,
      sentAt: 0,
    });
    beforeEach(() => {
      turn.unsent = [unsent("send-1", "a soup"), unsent("send-2", "a stew")];
    });
    afterEach(() => {
      turn.unsent = [];
      turn.sentText = null;
      turn.checkingChat = false;
    });
    const footer = () => render(<>{list.props.footer}</>);

    it("keeps it at the end of the chat, and the reply above it small", () => {
      render(<CoachHomeScreen />);
      expect(list.props.extraData).toMatchObject({ newestReplyId: null });
      const drawn = footer();
      const text = drawn.container.textContent ?? "";
      expect(text.indexOf("a soup")).toBeGreaterThan(-1);
      expect(text.indexOf("a stew")).toBeGreaterThan(text.indexOf("a soup"));
      fireEvent.click(drawn.getAllByLabelText("Try again")[1]);
      expect(turn.retryUnsent).toHaveBeenCalledWith("send-2");
      fireEvent.click(drawn.getByText("a soup"));
      expect(turn.editUnsent).toHaveBeenCalledWith("send-1");
    });

    it("sends nothing else while one is looked for in the chat", () => {
      turn.checkingChat = true;
      render(<CoachHomeScreen />);
      turn.retryUnsent.mockClear();
      fireEvent.click(footer().getAllByLabelText("Try again")[1]);
      expect(turn.retryUnsent).not.toHaveBeenCalled();
    });

    it("draws what is being sent below it, in the order it was said", () => {
      turn.sentText = "and now?";
      render(<CoachHomeScreen />);
      const drawn = footer();
      const text = drawn.container.textContent ?? "";
      expect(text.indexOf("and now?")).toBeGreaterThan(text.indexOf("a stew"));
      turn.retryUnsent.mockClear();
      fireEvent.click(drawn.getAllByLabelText("Try again")[0]);
      expect(turn.retryUnsent).not.toHaveBeenCalled();
    });

    it("keeps it above what was saved after it, and that reply big", () => {
      // Failed after 4; 5 and 6 were asked and answered since.
      turn.unsent = [unsent("send-1", "a soup", 4)];
      const view = render(<CoachHomeScreen />);
      expect(list.props.footer).toBeNull();
      expect(list.props.extraData).toMatchObject({ newestReplyId: 6 });
      const row = (message: typeof asked) =>
        render(<>{list.props.renderMessage({ message })}</>);
      const drawn = row(asked);
      const text = drawn.container.textContent ?? "";
      expect(text.indexOf("a soup")).toBeGreaterThan(-1);
      expect(text.indexOf(asked.content)).toBeGreaterThan(
        text.indexOf("a soup"),
      );
      fireEvent.click(drawn.getByLabelText("Try again"));
      expect(turn.retryUnsent).toHaveBeenCalledWith("send-1");
      fireEvent.click(drawn.getByText("a soup"));
      expect(turn.editUnsent).toHaveBeenCalledWith("send-1");
      drawn.unmount();
      expect(row(answer).container.textContent).not.toContain("a soup");
      // Gone or busy, the list has to draw the row again.
      const said = () =>
        list.props.extraData as {
          passed: Map<number, unknown>;
          passedBusy: boolean;
        };
      expect(said().passed.has(5)).toBe(true);
      expect(said().passedBusy).toBe(false);
      turn.checkingChat = true;
      view.rerender(<CoachHomeScreen />);
      expect(said().passedBusy).toBe(true);
      turn.unsent = [];
      view.rerender(<CoachHomeScreen />);
      expect(said().passed.size).toBe(0);
    });
  });

  it("tells the list which saved reply takes over from the exchange", () => {
    const { rerender } = draw();
    turn.sentText = "and now?";
    rerender(<CoachHomeScreen />);
    expect(list.props.footer).not.toBeNull();
    expect(list.props.landedId).toBeNull();
    turn.sentText = null;
    const saved = { ...reply, id: 8 };
    timeline.value = {
      ...loaded,
      data: {
        pages: [
          { messages: [saved, { ...asked, id: 7 }, answer, asked, reply] },
        ],
      },
    };
    rerender(<CoachHomeScreen />);
    expect(list.props.footer).toBeNull();
    expect(list.props.landedId).toBe(8);
  });

  describe("when it was asked again", () => {
    /** Asks again, then ends the exchange with these messages in the chat. */
    const askAgain = async (after: object[]) => {
      const { drawRows, rerender } = draw();
      const reply6 = drawRows();
      sendAgain.mockImplementationOnce(async () => {
        turn.sentText = "what can I make?";
        return true;
      });
      await act(async () => reply6.onRetry?.());
      expect(list.props.footer).not.toBeNull();
      turn.sentText = null;
      timeline.value = { ...loaded, data: { pages: [{ messages: after }] } };
      rerender(<CoachHomeScreen />);
      expect(list.props.footer).toBeNull();
    };

    it("names the new reply, in place of the one before", async () => {
      await askAgain([{ ...reply, id: 8 }, { ...asked, id: 7 }, reply]);
      expect(list.props.landedId).toBe(8);
    });

    it("names none when that failed and the old one is back", async () => {
      await askAgain([answer, asked, reply]);
      expect(list.props.landedId).toBeNull();
    });
  });

  it("names none when no reply came of it", () => {
    const { rerender } = draw();
    turn.sentText = "and now?";
    rerender(<CoachHomeScreen />);
    turn.sentText = null;
    rerender(<CoachHomeScreen />);
    expect(list.props.footer).toBeNull();
    expect(list.props.landedId).toBeNull();
  });

  it("draws the newest reply big until something is asked, and redraws the rows", () => {
    const { drawRows, rerender } = draw();
    expect(drawRows().newest).toBe(true);
    expect(list.props.extraData).toMatchObject({ newestReplyId: 6 });
    turn.sentText = "and now?";
    rerender(<CoachHomeScreen />);
    expect(drawRows()).toMatchObject({ newest: false, live: true });
    expect(list.props.extraData).toMatchObject({ newestReplyId: null });
    // The question was saved and no answer came: it stays small above it.
    turn.sentText = null;
    timeline.value = {
      ...loaded,
      data: {
        pages: [{ messages: [{ ...asked, id: 7 }, answer, asked, reply] }],
      },
    };
    rerender(<CoachHomeScreen />);
    expect(drawRows()).toMatchObject({ newest: false, live: true });
    // Nothing was saved: the newest again.
    timeline.value = {
      ...loaded,
      data: { pages: [{ messages: [answer, asked, reply] }] },
    };
    rerender(<CoachHomeScreen />);
    expect(drawRows().newest).toBe(true);
  });

  it("holds the chat still under an older reply's menu, until a message is sent", () => {
    const { drawRows, rerender } = draw();
    expect(list.props.stay).toBe(false);
    const older = drawRows();
    act(() => older.onOlderMenu(true));
    expect(list.props.stay).toBe(true);
    turn.sentText = "and now?";
    rerender(<CoachHomeScreen />);
    expect(list.props.stay).toBe(false);
    // The menu is still open, and the answer is in: the end is followed.
    turn.sentText = null;
    rerender(<CoachHomeScreen />);
    expect(list.props.stay).toBe(false);
  });

  describe("while a card is open", () => {
    const pressCard = () => fireEvent.click(screen.getByText("press a card"));

    it("holds the chat still from the press, and keeps the part in view", () => {
      draw();
      expect(list.props.stay).toBe(false);
      pressCard();
      expect(list.props.stay).toBe(true);
      expect(listKeep).toHaveBeenCalledExactlyOnceWith(CARD_HEADING, CARD_PART);
    });

    it("follows the end again once a message is sent, open card or not", () => {
      const { rerender } = draw();
      pressCard();
      turn.sentText = "and now?";
      rerender(<CoachHomeScreen />);
      expect(list.props.stay).toBe(false);
      turn.sentText = null;
      rerender(<CoachHomeScreen />);
      expect(list.props.stay).toBe(false);
    });

    it("follows it again when a call starts, but holds a card pressed in one", () => {
      const { rerender } = draw();
      pressCard();
      voice.active = true;
      rerender(<CoachHomeScreen />);
      expect(list.props.stay).toBe(false);
      pressCard();
      expect(list.props.stay).toBe(true);
      voice.active = false;
    });

    it("follows it again when a new reply comes on its own", () => {
      const { rerender } = draw();
      pressCard();
      timeline.value = {
        ...loaded,
        data: { pages: [{ messages: [{ ...answer, id: 9 }, answer, asked] }] },
      };
      rerender(<CoachHomeScreen />);
      expect(list.props.stay).toBe(false);
    });

    it("follows it again when the user goes to the end", () => {
      draw();
      pressCard();
      act(() => list.props.onRestAtEnd());
      expect(list.props.stay).toBe(false);
      pressCard();
      act(() => list.props.onAwayFromEndChange(true));
      fireEvent.click(screen.getByRole("button", { name: "Latest" }));
      expect(list.props.stay).toBe(false);
    });

    it("leaves the end alone while a reply is on its way", () => {
      turn.sentText = "and now?";
      draw();
      pressCard();
      expect(list.props.stay).toBe(false);
      expect(listKeep).not.toHaveBeenCalled();
      turn.sentText = null;
    });
  });

  it("offers Try again on the newest question only, and not while busy or in the past", () => {
    const { drawRows, rerender } = draw();
    expect(drawRows().onRetry).toBeTruthy();
    turn.sentText = "and now?";
    rerender(<CoachHomeScreen />);
    expect(drawRows().onRetry).toBeUndefined();
    turn.sentText = null;
    voice.active = true;
    rerender(<CoachHomeScreen />);
    expect(drawRows().onRetry).toBeUndefined();
    voice.active = false;
    rerender(<CoachHomeScreen />);
    expect(drawRows().onRetry).toBeTruthy();
    past.value = {
      key: "past-1",
      anchor: { around: 2 },
      pages: [[answer, asked, reply]],
      hasOlder: true,
      hasNewer: true,
      older: "idle",
      newer: "idle",
      loadOlder: vi.fn(),
      loadNewer: vi.fn(),
    };
    rerender(<CoachHomeScreen />);
    expect(drawRows().onRetry).toBeUndefined();
  });

  it("waits with Try again until it is known whether the question is still there", () => {
    turn.unsureQuestion = 5;
    const { drawRows, rerender } = draw();
    expect(drawRows().onRetry).toBeUndefined();
    turn.unsureQuestion = 3;
    rerender(<CoachHomeScreen />);
    expect(drawRows().onRetry).toBeTruthy();
    turn.unsureQuestion = null;
  });

  it("says nothing when the send is refused", async () => {
    const say = vi.spyOn(AccessibilityInfo, "announceForAccessibility");
    say.mockClear();
    sendAgain.mockResolvedValueOnce(false);
    const { onRetry } = draw().drawRows();
    await act(async () => onRetry?.());
    expect(say).not.toHaveBeenCalledWith("Asking again");
  });

  it("leaves a timer being called out alone: only its own reading stops", () => {
    const { rerender } = draw();
    turn.sentText = "and now?";
    rerender(<CoachHomeScreen />);
    turn.sentText = null;
    phone.focused = false;
    rerender(<CoachHomeScreen />);
    expect(reading.stop).not.toHaveBeenCalled();
  });

  it("says when the card being edited goes with the reply", async () => {
    const card = {
      type: "write_card",
      kind: "allergy",
      cardId: "3f0f8a52-6a53-4a86-9a5e-0b8d2f4f7c12",
      status: "live",
      payload: { allergen: "tree_nuts" },
    };
    timeline.value = {
      ...loaded,
      data: {
        pages: [
          {
            messages: [
              { ...answer, metadata: { blocks: [card] } },
              asked,
              reply,
            ],
          },
        ],
      },
    };
    const { onRetry } = draw().drawRows();
    await act(async () => onRetry?.());
    expect(sendAgain).toHaveBeenCalledWith(
      expect.objectContaining({ cardGoes: true }),
    );
  });

  it("reads aloud, without Coach Pro too, and stops for the mic or when left", () => {
    pro.value = false;
    reading.id = 6;
    const { drawRows, rerender } = draw();
    const reply6 = drawRows();
    expect(reply6.isSpeaking).toBe(true);
    reply6.onSpeak?.(6, "A warm bowl.");
    expect(reading.speak).toHaveBeenCalledWith(6, "A warm bowl.");
    expect(reading.stop).not.toHaveBeenCalled();
    mic.mode = "holding";
    rerender(<CoachHomeScreen />);
    expect(reading.stop).toHaveBeenCalledTimes(1);
    expect(drawRows().onSpeak).toBeUndefined();
    mic.mode = "off";
    rerender(<CoachHomeScreen />);
    phone.focused = false;
    rerender(<CoachHomeScreen />);
    expect(reading.stop).toHaveBeenCalledTimes(2);
    pro.value = true;
  });
});

describe("CoachHomeScreen: in the past", () => {
  const save = {
    type: "write_card",
    kind: "food",
    cardId: "3f0f8a52-6a53-4a86-9a5e-0b8d2f4f7c11",
    status: "live",
    payload: {
      items: [
        {
          name: "Eggs",
          unitLabel: "egg",
          perUnit: { calories: 70, protein: 6, carbs: 0, fat: 5 },
          count: 2,
          source: "lookup",
        },
      ],
      mealType: "dinner",
      day: "today",
    },
  };
  const old = {
    id: 2,
    role: "assistant",
    content: "Dinner then.",
    createdAt: "2026-11-20T19:00:00Z",
    metadata: { blocks: [save] },
  };
  const loadOlder = vi.fn();
  const loadNewer = vi.fn();
  const stretch = {
    key: "past-1",
    anchor: { around: 2 },
    pages: [[old]],
    hasOlder: true,
    hasNewer: true,
    older: "idle",
    newer: "idle",
    loadOlder,
    loadNewer,
  };
  const back = () => screen.queryByText("Back to today");
  beforeEach(() => {
    past.close.mockClear();
    past.value = stretch;
  });
  afterEach(() => {
    past.value = null;
    turn.sentText = null;
  });

  it("draws only that stretch, and what is live stays with today's", () => {
    turn.sentText = "and now?";
    render(<CoachHomeScreen />);
    expect(list.props.rows.map((r) => r.key)).toEqual([
      "day-2026-11-20",
      "msg-2",
    ]);
    expect(list.props.past).toMatchObject({
      startAt: { index: 1, viewPosition: 0.3, viewPositionFallback: "start" },
      onLoadNewer: loadNewer,
    });
    expect(list.props.onLoadOlder).toBe(loadOlder);
    // The answer under way belongs under the newest message.
    expect(list.props.footer).toBeNull();
    expect(turn.pages).toEqual([[reply]]);
    expect(list.props.extraData).toMatchObject({ liveReplyId: 4 });
    expect(recipes.options).toMatchObject({ newestReplyId: 4 });
  });

  it("lets go of a card that was open there, so today follows its end", () => {
    const view = render(<CoachHomeScreen />);
    fireEvent.click(screen.getByText("press a card"));
    expect(list.props.stay).toBe(true);
    past.value = null;
    view.rerender(<CoachHomeScreen />);
    expect(list.props.stay).toBe(false);
  });

  it("names the day on screen", () => {
    render(<CoachHomeScreen />);
    act(() => list.props.onTopDayChange("2026-11-20"));
    expect(screen.getByText("Fri, Nov 20")).toBeTruthy();
  });

  it("goes back by the button, by sending, or by scrolling to the very end", () => {
    const view = render(<CoachHomeScreen />);
    const say = vi.spyOn(AccessibilityInfo, "announceForAccessibility");
    fireEvent.click(back()!);
    expect(past.close).toHaveBeenCalledTimes(1);
    // The button is gone from under a screen reader's finger.
    expect(say).toHaveBeenCalledWith("Back to today");
    act(() => turn.scrollToEnd());
    expect(past.close).toHaveBeenCalledTimes(2);
    // The end of what is loaded is not the end of the chat.
    act(() => list.props.past?.onEnd());
    expect(past.close).toHaveBeenCalledTimes(2);
    past.value = { ...stretch, hasNewer: false };
    view.rerender(<CoachHomeScreen />);
    // Near it is not there: the last lines may still be unread.
    act(() => list.props.onAwayFromEndChange(false));
    expect(past.close).toHaveBeenCalledTimes(2);
    act(() => list.props.past?.onEnd());
    expect(past.close).toHaveBeenCalledTimes(3);
    // The list is drawn anew under a screen reader here too.
    expect(say).toHaveBeenCalledTimes(2);
    expect(say).toHaveBeenLastCalledWith("Back to today");
    say.mockRestore();
    past.value = null;
    view.rerender(<CoachHomeScreen />);
    expect(back()).toBeNull();
    expect(list.props.past).toBeUndefined();
  });

  it("draws a save card there closed, unless the newest messages hold it", () => {
    const drawn = () => {
      const view = render(<CoachHomeScreen />);
      const card = render(<>{list.props.renderMessage({ message: old })}</>);
      const status = screen.getByTestId("cards").dataset.status;
      card.unmount();
      view.unmount();
      return status;
    };
    expect(drawn()).toBe("expired");
    timeline.value = {
      ...loaded,
      data: { pages: [{ messages: [reply, old] }] },
    };
    expect(drawn()).toBe("live");
  });

  it("says the Coach is AI there too when it is due", async () => {
    notices.read = async () => [];
    render(<CoachHomeScreen />);
    expect(
      await screen.findByText("Your Coach is AI, not a person."),
    ).toBeTruthy();
    expect(list.props.rows.map((r) => r.key)).toEqual([
      "day-2026-11-20",
      "msg-2",
    ]);
  });

  it("starts today's list fresh, at its end", () => {
    past.value = null;
    const view = render(<CoachHomeScreen />);
    act(() => list.props.onAwayFromEndChange(true));
    expect(screen.getByText("Latest")).toBeTruthy();
    past.value = stretch;
    view.rerender(<CoachHomeScreen />);
    expect(screen.queryByText("Latest")).toBeNull();
    past.value = null;
    view.rerender(<CoachHomeScreen />);
    expect(screen.queryByText("Latest")).toBeNull();
  });
});

describe("CoachHomeScreen: the calendar", () => {
  const pill = () => screen.getByTestId("coach-day");
  const isOpen = () => screen.queryByText("calendar") !== null;
  const area = () => screen.getByTestId("coach-chat-area");
  const open = () => {
    const view = render(<CoachHomeScreen />);
    pickArea("calendar");
    expect(isOpen()).toBe(true);
    return view;
  };
  /** Who a screen reader is sent to while `during` runs. */
  const focusedBy = async (during: () => unknown) => {
    const read: (string | null)[] = [];
    const info = AccessibilityInfo as { sendAccessibilityEvent?: unknown };
    const before = info.sendAccessibilityEvent;
    info.sendAccessibilityEvent = (node: HTMLElement) =>
      read.push(node.getAttribute("aria-label"));
    await act(async () => void (await during()));
    info.sendAccessibilityEvent = before;
    return read;
  };
  beforeEach(() => {
    vi.clearAllMocks();
    past.open.mockResolvedValue("opened");
    timeline.value = loaded;
  });
  afterEach(() => {
    past.value = null;
    turn.sentText = null;
    phone.focused = true;
    plus.open = false;
    mic.mode = "off";
    days.lines = {};
    endChatCook();
  });

  it("shows the day only when scrolled back, or while the calendar is open", () => {
    render(<CoachHomeScreen />);
    const shown = () => screen.queryByTestId("coach-day") !== null;
    expect(shown()).toBe(false);
    act(() => list.props.onAwayFromEndChange(true));
    expect(shown()).toBe(true);
    // Beside the chat, not in it: it moves nothing there.
    expect(area().contains(pill())).toBe(false);
    act(() => list.props.onAwayFromEndChange(false));
    expect(shown()).toBe(false);
    pickArea("calendar");
    expect(pill().textContent).toContain("Today");
    fireEvent.click(pill());
    expect(shown()).toBe(false);
  });

  it("opens and closes at the day, over the chat", () => {
    render(<CoachHomeScreen />);
    act(() => list.props.onAwayFromEndChange(true));
    fireEvent.click(pill());
    expect(isOpen()).toBe(true);
    expect(calendar.props).toMatchObject({ startDay: null, active: true });
    expect(pill().getAttribute("aria-expanded")).toBe("true");
    expect(area().getAttribute("aria-hidden")).toBe("true");
    fireEvent.click(pill());
    expect(isOpen()).toBe(false);
    expect(area().getAttribute("aria-hidden")).not.toBe("true");
  });

  it("takes the focus from the menu, once that is gone", () => {
    open();
    expect(calendar.props?.titleRef).toBeTruthy();
    expect(menu.props.returnFocusRef).toBe(calendar.props?.titleRef);
  });

  it("gives the focus back to what opened it", async () => {
    render(<CoachHomeScreen />);
    act(() => list.props.onAwayFromEndChange(true));
    pickArea("calendar");
    expect(await focusedBy(() => calendar.props?.onClose())).toEqual(["Menu"]);
    fireEvent.click(pill());
    expect(await focusedBy(() => calendar.props?.onClose())).toEqual(["Today"]);
  });

  it("gives it to the menu button when the day has gone", async () => {
    open();
    expect(await focusedBy(() => fireEvent.click(pill()))).toEqual(["Menu"]);
  });

  it("moves a screen reader to the day the chat went to", async () => {
    open();
    past.open.mockImplementation(async () => {
      past.value = {
        key: "past-1",
        anchor: { from: "2026-11-20" },
        pages: [[{ ...reply, createdAt: "2026-11-20T18:00:00.000Z" }]],
        hasOlder: false,
        hasNewer: true,
        older: "idle",
        newer: "idle",
        loadOlder: vi.fn(),
        loadNewer: vi.fn(),
      };
      return "opened";
    });
    const read = await focusedBy(() => calendar.props?.onGo("2026-11-20"));
    expect(read).toEqual(["Fri, Nov 20"]);
  });

  it("starts at the day the chat is at", () => {
    past.value = {
      key: "past-1",
      anchor: { from: "2026-11-20" },
      pages: [[{ ...reply, createdAt: "2026-11-20T18:00:00.000Z" }]],
      hasOlder: false,
      hasNewer: true,
      older: "idle",
      newer: "idle",
      loadOlder: vi.fn(),
      loadNewer: vi.fn(),
    };
    open();
    expect(calendar.props).toMatchObject({ startDay: "2026-11-20" });
  });

  it("starts at the day the newest messages were scrolled back to", () => {
    render(<CoachHomeScreen />);
    act(() => {
      list.props.onTopDayChange("2026-12-15");
      list.props.onAwayFromEndChange(true);
    });
    fireEvent.click(pill());
    expect(calendar.props).toMatchObject({ startDay: "2026-12-15" });
  });

  it("goes to a day, and closes only once it is there", async () => {
    open();
    past.open.mockResolvedValue("failed");
    await act(async () => {
      expect(await calendar.props?.onGo("2026-12-15")).toBe("failed");
    });
    expect(isOpen()).toBe(true);
    past.open.mockResolvedValue("opened");
    await act(async () => void (await calendar.props?.onGo("2026-12-15")));
    expect(past.open).toHaveBeenLastCalledWith({ from: "2026-12-15" });
    expect(isOpen()).toBe(false);
  });

  it("goes back to the newest messages for today, not to a stretch", async () => {
    past.value = {
      key: "past-3",
      anchor: { from: "2026-11-20" },
      pages: [[{ ...reply, createdAt: "2026-11-20T18:00:00.000Z" }]],
      hasOlder: false,
      hasNewer: true,
      older: "idle",
      newer: "idle",
      loadOlder: vi.fn(),
      loadNewer: vi.fn(),
    };
    open();
    await act(async () => void (await calendar.props?.onGo("2026-12-22")));
    expect(past.open).not.toHaveBeenCalled();
    expect(past.close).toHaveBeenCalled();
    expect(isOpen()).toBe(false);
  });

  it("says it is back at today, and leaves the focus on the menu", async () => {
    const say = vi
      .spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions")
      .mockImplementation(() => {});
    render(<CoachHomeScreen />);
    // Scrolled back; the list says it is at the end only once it gets there.
    act(() => {
      list.props.onAwayFromEndChange(true);
      list.props.onTopDayChange("2026-12-15");
    });
    expect(pill().textContent).not.toContain("Today");
    fireEvent.click(pill());
    const read = await focusedBy(() => calendar.props?.onGo("2026-12-22"));
    expect(read).toEqual(["Menu"]);
    // The chat's AI notice can be read out in the same moment.
    const back = say.mock.calls.filter(([text]) => text === "Back to today");
    expect(back).toEqual([["Back to today", { queue: true }]]);
    say.mockRestore();
  });

  it("gives way to the day log of a day", () => {
    open();
    act(() => calendar.props?.onOpenLog("2026-12-05"));
    expect(isOpen()).toBe(false);
    expect(day.props).toMatchObject({ open: true, date: "2026-12-05" });
  });

  // The day the calendar hung from goes with it at the newest messages.
  it("gives the focus back past that day log", async () => {
    open();
    act(() => calendar.props?.onOpenLog("2026-12-05"));
    expect(await focusedBy(() => day.props.onClosed())).toEqual(["Menu"]);
  });

  it.each([
    ["the message box is used", () => act(() => chat.focusField(true))],
    ["a message is sent", () => act(() => turn.scrollToEnd())],
    ["the menu opens", () => fireEvent.click(screen.getByLabelText("Menu"))],
    ["a sheet opens", () => act(() => left.props.onOpen({ current: null }))],
  ])("closes when %s", (_, happen) => {
    open();
    happen();
    expect(isOpen()).toBe(false);
  });

  it("closes when the screen or the + menu covers it", () => {
    const view = open();
    phone.focused = false;
    view.rerender(<CoachHomeScreen />);
    expect(isOpen()).toBe(false);
    phone.focused = true;
    view.rerender(<CoachHomeScreen />);
    expect(isOpen()).toBe(false);
    pickArea("calendar");
    plus.open = true;
    view.rerender(<CoachHomeScreen />);
    expect(isOpen()).toBe(false);
  });

  // The words being said lie over it, and hide it from a screen reader.
  it("closes when you talk, and neither it nor the step opens then", () => {
    const view = open();
    act(() => list.props.onAwayFromEndChange(true));
    mic.mode = "locked";
    view.rerender(<CoachHomeScreen />);
    expect(isOpen()).toBe(false);
    expect(pill().getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(pill());
    expect(isOpen()).toBe(false);
    mic.mode = "off";
    view.rerender(<CoachHomeScreen />);
    act(() => {
      startChatCook({
        recipeId: 5,
        recipeType: "community",
        title: "Chili",
        servings: 4,
      });
    });
    pickArea("calendar");
    const docked = () => screen.getByText<HTMLButtonElement>("docked");
    expect(docked().disabled).toBe(false);
    mic.mode = "locked";
    view.rerender(<CoachHomeScreen />);
    expect(docked().disabled).toBe(true);
  });

  it("opens over the + menu and a cook step, which step aside", () => {
    plus.open = true;
    const view = open();
    // The calendar takes the focus: the + must not take it back.
    expect(plus.closed).toHaveBeenCalledExactlyOnceWith({ picked: true });
    view.unmount();
    act(() => {
      startChatCook({
        recipeId: 5,
        recipeType: "community",
        title: "Chili",
        servings: 4,
      });
    });
    open();
    expect(screen.queryByText("step")).toBeNull();
    expect(screen.getByText("docked")).toBeTruthy();
    // And the step takes its place back.
    fireEvent.click(screen.getByText("docked"));
    expect(isOpen()).toBe(false);
    // Docked by its own button, it takes the focus; by the calendar, never.
    fireEvent.click(screen.getByText("step"));
    expect(screen.getByText("docked").dataset.focus).toBe("true");
    fireEvent.click(screen.getByText("docked"));
    pickArea("calendar");
    expect(screen.getByText("docked").dataset.focus).toBe("false");
  });

  it("can open while the Coach answers", () => {
    turn.sentText = "and now?";
    open();
  });

  it("opens the past also when today's chat didn't load", async () => {
    timeline.value = { ...loaded, data: undefined, isError: true };
    const view = open();
    past.value = {
      key: "past-2",
      anchor: { from: "2026-11-20" },
      pages: [[{ ...reply, createdAt: "2026-11-20T18:00:00.000Z" }]],
      hasOlder: false,
      hasNewer: true,
      older: "failed",
      newer: "loading",
      loadOlder: vi.fn(),
      loadNewer: vi.fn(),
    };
    view.rerender(<CoachHomeScreen />);
    expect(screen.queryByText("Your chat didn't load")).toBeNull();
    expect(list.props.rows.map((r) => r.key)).toContain("msg-4");
    // Each end says how it stands.
    expect(screen.getByText("Loading later messages…")).toBeTruthy();
    fireEvent.click(
      screen.getByLabelText("Earlier messages didn't load. Try again"),
    );
    expect(
      (past.value as { loadOlder: () => void }).loadOlder,
    ).toHaveBeenCalled();
  });

  it("draws the lines under the days, reading the months on screen", () => {
    days.lines = { "2026-12-21": "2 meals logged" };
    render(<CoachHomeScreen />);
    expect(list.props).toMatchObject({ dayLines: days.lines });
    // Or the rows drawn already would keep their old line.
    expect(list.props.extraData).toMatchObject({ dayLines: days.lines });
    expect(days.asked.away).toBe(false);
    expect(days.asked.newest).toBe(
      (timeline.value as { data: { pages: object[] } }).data.pages[0],
    );
    act(() => left.props.onOpen({ current: null }));
    expect(days.asked.away).toBe(true);
  });
});

describe("CoachHomeScreen: the search", () => {
  const isOpen = () => screen.queryByText("search panel") !== null;
  const bar = () => screen.queryByTestId("coach-search-bar");
  const button = (label: string) => screen.getByLabelText(label);
  const chatHidden = () =>
    screen.getByTestId("chat").parentElement?.getAttribute("aria-hidden");
  const openPanel = () => {
    const view = render(<CoachHomeScreen />);
    pickArea("search");
    expect(isOpen()).toBe(true);
    return view;
  };
  const goTo = async (id: number) => {
    const view = openPanel();
    await act(async () => void (await finding.props?.onOpen(id)));
    return view;
  };
  const step = async (label: string) =>
    act(async () => void fireEvent.click(button(label)));
  const drawn = (id: number) =>
    render(
      <>{list.props.renderMessage({ message: { ...reply, id } })}</>,
    ).container.querySelector('[data-testid="coach-found"]') !== null;

  beforeEach(() => {
    vi.clearAllMocks();
    past.open.mockResolvedValue("opened");
    finding.neighbour.mockResolvedValue(null);
    timeline.value = loaded;
  });
  afterEach(() => {
    turn.unsent = [];
    past.value = null;
    phone.focused = true;
    endChatCook();
  });

  it("opens over the chat, from the header and from the menu", () => {
    openPanel();
    expect(chatHidden()).toBe("true");
    expect(days.asked.away).toBe(true);
    act(() => finding.props?.onClose());
    expect(isOpen()).toBe(false);
    expect(chatHidden()).not.toBe("true");
    expect(finding.ended).toHaveBeenCalled();
    act(() =>
      menu.props.onSelect(DRAWER_AREAS.find((a) => a.key === "search")!),
    );
    expect(isOpen()).toBe(true);
  });

  it("doesn't outline words that weren't sent above it", async () => {
    const question = { ...reply, id: 7, role: "user" as const, content: "Hi" };
    timeline.value = {
      ...loaded,
      data: { pages: [{ messages: [question, reply] }] },
    } as typeof loaded;
    turn.unsent = [
      {
        id: "send-1",
        text: "a soup",
        reason: "No.",
        canRetry: true,
        after: reply.id,
        loaded: true,
        sentAt: 0,
      },
    ];
    await goTo(7);
    const row = render(<>{list.props.renderMessage({ message: question })}</>);
    const outlined = row.getByTestId("coach-found").parentElement!;
    expect(outlined.textContent).toBe("Hi");
    expect(row.getByText("a soup")).toBeTruthy();
  });

  it("leaves Android's Back alone while another screen is in front", () => {
    const { rerender } = openPanel();
    expect(finding.props?.active).toBe(true);
    phone.focused = false;
    rerender(<CoachHomeScreen />);
    expect(finding.props?.active).toBe(false);
  });

  it("takes the chat to a result and outlines it", async () => {
    await goTo(4);
    expect(past.open).toHaveBeenCalledWith({ around: 4 });
    expect(isOpen()).toBe(false);
    expect(bar()?.textContent).toContain("2 of 3");
    expect(drawn(4)).toBe(true);
    expect(drawn(9)).toBe(false);
  });

  describe("opened on a message from another screen", () => {
    const around4 = {
      key: "past-1",
      anchor: { around: 4 },
      pages: [[{ ...reply, id: 4 }]],
      hasOlder: false,
      hasNewer: true,
      older: "idle",
      newer: "idle",
      loadOlder: vi.fn(),
      loadNewer: vi.fn(),
    };
    const askFor = (messageId: unknown) => {
      route.params = { messageId };
      route.setParams.mockImplementation(() => {
        route.params = undefined;
      });
    };
    const openOn = async (messageId: unknown) => {
      askFor(messageId);
      return act(async () => render(<CoachHomeScreen />));
    };
    afterEach(() => {
      route.params = undefined;
      past.value = null;
    });

    it("goes there once and outlines it, without the search's bar", async () => {
      past.value = around4;
      await openOn(4);
      expect(past.open).toHaveBeenCalledTimes(1);
      expect(past.open).toHaveBeenCalledWith({ around: 4 });
      expect(route.setParams).toHaveBeenCalledWith({ messageId: undefined });
      expect(drawn(4)).toBe(true);
      expect(drawn(9)).toBe(false);
      expect(bar()).toBeNull();
      expect(toastError).not.toHaveBeenCalled();
    });

    it("drops the outline once the chat is back at today", async () => {
      past.value = around4;
      const { rerender } = await openOn(4);
      expect(drawn(4)).toBe(true);
      past.value = null;
      rerender(<CoachHomeScreen />);
      expect(drawn(4)).toBe(false);
    });

    it("leaves no outline when a later search for it ends", async () => {
      past.value = around4;
      await openOn(4);
      pickArea("search");
      await act(async () => void (await finding.props?.onOpen(4)));
      expect(bar()).not.toBeNull();
      act(() => turn.scrollToEnd());
      expect(bar()).toBeNull();
      expect(drawn(4)).toBe(false);
    });

    it("closes what is over the chat, and ends a search", async () => {
      const { rerender } = render(<CoachHomeScreen />);
      const arrive = async () => {
        askFor(4);
        await act(async () => rerender(<CoachHomeScreen />));
      };
      pickArea("calendar");
      expect(screen.queryByText("calendar")).not.toBeNull();
      await arrive();
      expect(screen.queryByText("calendar")).toBeNull();

      fireEvent.click(button("Menu"));
      expect(menu.props.open).toBe(true);
      finding.ended.mockClear();
      await arrive();
      expect(menu.props.open).toBe(false);
      expect(finding.ended).toHaveBeenCalled();
    });

    it.each([
      ["failed", /didn't open/],
      ["nothing", /isn't there any more/],
    ] as const)("says it when that ends %s", async (how, words) => {
      past.open.mockResolvedValueOnce(how);
      await openOn(4);
      expect(toastError).toHaveBeenCalledWith(expect.stringMatching(words));
    });

    it("ignores what is no message id", async () => {
      await openOn("4");
      expect(past.open).not.toHaveBeenCalled();
      expect(route.setParams).toHaveBeenCalledWith({ messageId: undefined });
    });
  });

  // The weekly report's "Ask Coach about this week".
  describe("opened with a question to ask", () => {
    const QUESTION = "Can we talk about my week?";
    const openWith = async (initialMessage: unknown) => {
      route.params = { initialMessage };
      route.setParams.mockImplementation(() => {
        route.params = undefined;
      });
      return act(async () => render(<CoachHomeScreen />));
    };
    beforeEach(() => {
      mic.send.mockReset().mockResolvedValue(true);
      turn.setInputText.mockClear();
    });
    afterEach(() => {
      route.params = undefined;
      turn.sentText = null;
    });

    it("asks it once", async () => {
      const { rerender } = await openWith(QUESTION);
      expect(route.setParams).toHaveBeenCalledWith({
        initialMessage: undefined,
      });
      await act(async () => rerender(<CoachHomeScreen />));
      expect(mic.send).toHaveBeenCalledExactlyOnceWith(QUESTION);
      expect(turn.setInputText).not.toHaveBeenCalled();
    });

    it("waits for a reply under way", async () => {
      turn.sentText = "Hi";
      const { rerender } = await openWith(QUESTION);
      expect(mic.send).not.toHaveBeenCalled();
      turn.sentText = null;
      await act(async () => rerender(<CoachHomeScreen />));
      expect(mic.send).toHaveBeenCalledExactlyOnceWith(QUESTION);
    });

    it("leaves it in the message box when it can't be sent, never over a draft", async () => {
      mic.send.mockResolvedValue(false);
      await openWith(QUESTION);
      const put = turn.setInputText.mock.calls[0][0] as (p: string) => string;
      expect(put("")).toBe(QUESTION);
      expect(put("my own words")).toBe("my own words");
    });

    it("waits for a voice call to end", async () => {
      voice.active = true;
      const { rerender } = await openWith(QUESTION);
      expect(mic.send).not.toHaveBeenCalled();
      voice.active = false;
      await act(async () => rerender(<CoachHomeScreen />));
      expect(mic.send).toHaveBeenCalledExactlyOnceWith(QUESTION);
    });

    // Only typed as a string: nothing checks it on the way here.
    it.each([[["a", "b"]], ["  "]])("ignores %o", async (bad) => {
      await openWith(bad);
      expect(mic.send).not.toHaveBeenCalled();
      expect(route.setParams).toHaveBeenCalledWith({
        initialMessage: undefined,
      });
    });
  });

  describe("Saved to your notebook", () => {
    afterEach(() => {
      saved.saves = [];
      phone.focused = true;
      turn.sentText = null;
      pro.value = true;
    });

    it("shows what was saved over the chat, with Undo", () => {
      saved.saves = [
        { id: 4, type: "preference", content: "You avoid dairy", label: null },
      ];
      render(<CoachHomeScreen />);
      const area = within(screen.getByTestId("coach-chat-area"));
      expect(area.getByText("You avoid dairy")).toBeTruthy();
      fireEvent.click(area.getByRole("button", { name: "Undo" }));
      expect(saved.undo).toHaveBeenCalledTimes(1);
    });

    it("counts the open calendar as covering it", () => {
      render(<CoachHomeScreen />);
      pickArea("calendar");
      expect(saved.asked.covered).toBe(true);
    });

    it("knows the plan and when a message is on its way", () => {
      const { rerender } = render(<CoachHomeScreen />);
      expect(saved.asked).toEqual({
        notebook: true,
        focused: true,
        sending: false,
        covered: false,
      });
      turn.sentText = "Hi";
      pro.value = false;
      phone.focused = false;
      rerender(<CoachHomeScreen />);
      expect(saved.asked).toEqual({
        notebook: false,
        focused: false,
        sending: true,
        covered: false,
      });
    });
  });

  // "See the full reply in Coach": every Coach chat is in this one, by date,
  // and the reply was made elsewhere since this chat was last read.
  it("reads the chat again when opened for another conversation", async () => {
    turn.readChat.mockClear();
    past.close.mockClear();
    route.params = { selectedConversationId: 12 };
    route.setParams.mockImplementation(() => {
      route.params = undefined;
    });
    await act(async () => render(<CoachHomeScreen />));
    expect(turn.readChat).toHaveBeenCalledTimes(1);
    // On the newest messages, from wherever the chat was.
    expect(past.close).toHaveBeenCalledTimes(1);
    expect(route.setParams).toHaveBeenCalledWith({
      selectedConversationId: undefined,
    });
  });

  // A tap on a cooking timer's ring. After a cold start the recipe is still
  // only on the phone when the tap arrives.
  describe("opened from a timer that rang", () => {
    const tapped = async () => {
      route.params = { selectedConversationId: 0 };
      route.setParams.mockImplementation(() => {
        route.params = undefined;
      });
      await act(async () => render(<CoachHomeScreen />));
    };

    it("opens the step being cooked", async () => {
      act(() => {
        startChatCook({
          recipeId: 7,
          recipeType: "community",
          title: "Bean chili",
          servings: null,
        });
        setCookStepOpen(false);
      });
      turn.readChat.mockClear();
      await tapped();
      expect(isCookStepOpen()).toBe(true);
      expect(turn.readChat).not.toHaveBeenCalled();
    });

    // As after a cold start: saved on the phone, not here yet.
    it("opens a step that has still to be read from the phone", async () => {
      await act(() => clearChatCook());
      const at = Date.now();
      await AsyncStorage.setItem(
        "@ocrecipes/chat_cook",
        JSON.stringify({
          owner: "41",
          session: {
            recipeId: 7,
            recipeType: "community",
            title: "Bean chili",
            servings: null,
            card: 1,
            timers: [],
            at,
          },
        }),
      );
      act(() => setCookStepOpen(false));
      await tapped();
      expect(getChatCook()?.title).toBe("Bean chili");
      expect(isCookStepOpen()).toBe(true);
    });

    it("closes a search left open over the chat", async () => {
      act(() => endChatCook());
      act(() => {
        startChatCook({
          recipeId: 7,
          recipeType: "community",
          title: "Bean chili",
          servings: null,
        });
      });
      act(() => setCookStepOpen(false));
      const view = openPanel();
      route.params = { selectedConversationId: 0 };
      route.setParams.mockImplementation(() => {
        route.params = undefined;
      });
      await act(async () => view.rerender(<CoachHomeScreen />));
      expect(screen.queryByText("search panel")).toBeNull();
      expect(isCookStepOpen()).toBe(true);
    });

    // Killed mid-change, refused once, or allowed in the phone's settings.
    it("checks the phone's rings on opening and on coming back", async () => {
      let back = (_state: string) => {};
      const heard: ((state: string) => void)[] = [];
      vi.spyOn(AppState, "addEventListener").mockImplementation(
        (_event, listener) => {
          heard.push(listener as (state: string) => void);
          return { remove: vi.fn() } as ReturnType<
            typeof AppState.addEventListener
          >;
        },
      );
      back = (state) => heard.forEach((listener) => listener(state));
      syncRings.mockClear();
      await act(async () => void render(<CoachHomeScreen />));
      expect(syncRings).toHaveBeenCalledTimes(1);
      vi.useFakeTimers({ now: Date.now() + 5_000, toFake: ["Date"] });
      await act(async () => back("active"));
      vi.useRealTimers();
      expect(syncRings).toHaveBeenCalledTimes(2);
      vi.mocked(AppState.addEventListener).mockRestore();
    });

    it("shows the newest messages when nothing is being cooked", async () => {
      act(() => endChatCook());
      turn.readChat.mockClear();
      await tapped();
      expect(turn.readChat).toHaveBeenCalledTimes(1);
    });
  });

  it("redraws the rows when the outline moves", async () => {
    openPanel();
    const before = list.props.extraData;
    await act(async () => void (await finding.props?.onOpen(4)));
    expect(list.props.extraData).not.toBe(before);
  });

  it("stays open when a result doesn't", async () => {
    past.open.mockResolvedValue("failed");
    openPanel();
    let outcome: string | undefined;
    await act(async () => {
      outcome = await finding.props?.onOpen(4);
    });
    expect(outcome).toBe("failed");
    expect(isOpen()).toBe(true);
    expect(bar()).toBeNull();
  });

  it("puts a cooking step aside for the result", async () => {
    act(() => {
      startChatCook({
        recipeId: 5,
        recipeType: "community",
        title: "Chili",
        servings: 4,
      });
    });
    await goTo(4);
    expect(screen.getByText("docked").getAttribute("data-focus")).toBe("false");
  });

  it("steps to the next result", async () => {
    await goTo(4);
    finding.neighbour.mockResolvedValue(2);
    await step("Older result");
    expect(finding.neighbour).toHaveBeenCalledWith("older");
    expect(past.open).toHaveBeenLastCalledWith({ around: 2 });
    expect(bar()?.textContent).toContain("3 of 3");
  });

  it.each(["failed", "nothing"])("says a step that ends %s", async (how) => {
    await goTo(4);
    finding.neighbour.mockResolvedValue(how === "failed" ? "failed" : 2);
    past.open.mockResolvedValue(how);
    await step("Older result");
    expect(toastError).toHaveBeenCalledTimes(1);
    expect(bar()?.textContent).toContain("2 of 3");
  });

  it("ends for good, also while a step loads", async () => {
    await goTo(4);
    let found: (id: number) => void = () => {};
    finding.neighbour.mockReturnValue(new Promise((r) => (found = r)));
    await step("Older result");
    past.open.mockClear();
    fireEvent.click(button("End the search"));
    await act(async () => found(2));
    expect(past.open).not.toHaveBeenCalled();
    expect(past.cancel).toHaveBeenCalled();
    expect(bar()).toBeNull();
    // Where the chat is, it stays.
    expect(past.close).not.toHaveBeenCalled();
  });

  it.each(["search", "calendar"])(
    "drops a step still opening when %s opens",
    async (what) => {
      await goTo(4);
      finding.neighbour.mockResolvedValue(2);
      let opened: (how: string) => void = () => {};
      past.open.mockReturnValue(new Promise((r) => (opened = r)));
      await step("Older result");
      past.cancel.mockClear();
      pickArea(what);
      expect(past.cancel).toHaveBeenCalledTimes(1);
      await act(async () => opened("left"));
      expect(isOpen()).toBe(what === "search");
      expect(toastError).not.toHaveBeenCalled();
    },
  );

  it("drops a step whose next page is loading when the calendar opens", async () => {
    await goTo(4);
    let found: (id: number) => void = () => {};
    finding.neighbour.mockReturnValue(new Promise((r) => (found = r)));
    await step("Older result");
    past.open.mockClear();
    pickArea("calendar");
    await act(async () => found(2));
    expect(past.open).not.toHaveBeenCalled();
  });

  it("puts the chat's keyboard away as it opens", () => {
    const dismiss = vi.spyOn(Keyboard, "dismiss");
    openPanel();
    expect(dismiss).toHaveBeenCalled();
  });

  it("keeps the message's cards as they are when the outline goes", async () => {
    await goTo(4);
    const row = () => (
      <>{list.props.renderMessage({ message: { ...reply, id: 4 } })}</>
    );
    const { container, rerender } = render(row());
    const outline = () =>
      container.querySelector('[data-testid="coach-found"]');
    const body = outline()?.parentElement?.lastElementChild;
    expect(body).toBeTruthy();
    fireEvent.click(button("End the search"));
    rerender(row());
    expect(outline()).toBeNull();
    expect(container.contains(body ?? null)).toBe(true);
  });

  it("takes the focus from the menu, once that is gone", () => {
    render(<CoachHomeScreen />);
    act(() =>
      menu.props.onSelect(DRAWER_AREAS.find((a) => a.key === "search")!),
    );
    expect(finding.props?.fieldRef).toBeTruthy();
    expect(menu.props.returnFocusRef).toBe(finding.props?.fieldRef);
  });

  it("ends when the chat goes elsewhere", async () => {
    await goTo(4);
    act(() => turn.scrollToEnd());
    expect(bar()).toBeNull();
  });

  it("ends when a day is picked", async () => {
    await goTo(4);
    pickArea("calendar");
    await act(async () => void (await calendar.props?.onGo("2026-11-20")));
    expect(bar()).toBeNull();
  });

  it("ends with Back to today, not by scrolling down to it", async () => {
    past.value = {
      key: "past-1",
      anchor: { around: 4 },
      pages: [[reply]],
      hasOlder: false,
      hasNewer: false,
      older: "idle",
      newer: "idle",
      loadOlder: vi.fn(),
      loadNewer: vi.fn(),
    };
    await goTo(4);
    act(() => list.props.past?.onEnd());
    expect(past.close).toHaveBeenCalledTimes(1);
    expect(bar()).not.toBeNull();
    fireEvent.click(button("Back to today"));
    expect(bar()).toBeNull();
  });

  it("is not thrown out by a voice call's answer while typing", () => {
    openPanel();
    act(() => turn.scrollToEnd());
    expect(isOpen()).toBe(true);
    expect(finding.ended).not.toHaveBeenCalled();
  });
});

describe("CoachHomeScreen: the AI notice", () => {
  const NOTICE = "Your Coach is AI, not a person.";
  const keys = () => list.props.rows.map((r) => r.key);
  /** Opens the chat, the last notice shown this long ago. */
  const open = async (minutesAgo: number | null) => {
    const shown =
      minutesAgo === null
        ? []
        : [{ after: null, at: Date.now() - minutesAgo * 60_000 }];
    notices.read = async () => shown;
    const view = render(<CoachHomeScreen />);
    // The log is read, then the notice is due.
    for (let i = 0; i < 2; i++) {
      await act(async () => {
        await new Promise((done) => setTimeout(done, 5));
      });
    }
    return view;
  };
  afterEach(() => {
    person.under18 = false;
    voice.noticeOpen = false;
    turn.sentText = null;
    notices.read = () => new Promise(() => {});
  });

  it("is in the list on opening, unless shown within three hours", async () => {
    (await open(179)).unmount();
    expect(keys()).not.toContain("ai-after-4");
    await open(181);
    expect(keys().at(-1)).toBe("ai-after-4");
  });

  it("comes back after an hour for a person under 18", async () => {
    person.under18 = true;
    await open(61);
    expect(keys().at(-1)).toBe("ai-after-4");
  });

  it("waits while something covers the chat", async () => {
    voice.noticeOpen = true;
    const { rerender } = await open(null);
    expect(keys()).not.toContain("ai-after-4");
    voice.noticeOpen = false;
    // The day's sheet takes over from the voice notice.
    pickArea("today");
    rerender(<CoachHomeScreen />);
    await act(async () => {
      await new Promise((done) => setTimeout(done, 5));
    });
    expect(keys()).not.toContain("ai-after-4");
    act(() => day.props.onClosed());
    await act(async () => {
      await new Promise((done) => setTimeout(done, 5));
    });
    expect(keys().at(-1)).toBe("ai-after-4");
  });

  it("waits for a question on its way", async () => {
    turn.sentText = "Hi";
    const { rerender } = await open(null);
    expect(keys()).not.toContain("ai-after-4");
    turn.sentText = null;
    rerender(<CoachHomeScreen />);
    await act(async () => {
      await new Promise((done) => setTimeout(done, 5));
    });
    expect(keys().at(-1)).toBe("ai-after-4");
  });

  it("joins the greeting on an empty chat, and stays above the first question", async () => {
    timeline.value = { ...loaded, data: { pages: [{ messages: [] }] } };
    const { rerender } = await open(null);
    expect(screen.getByText("What are we cooking today?")).toBeTruthy();
    expect(screen.getByText(NOTICE)).toBeTruthy();
    turn.sentText = "Hi";
    rerender(<CoachHomeScreen />);
    expect(screen.queryByText("What are we cooking today?")).toBeNull();
    expect(keys().at(-1)).toBe("ai-after-start");
    // The first question of all didn't go: it is there, and so is the notice.
    turn.sentText = null;
    turn.unsent = [
      {
        id: "s",
        text: "Hi",
        reason: "No.",
        canRetry: true,
        after: null,
        loaded: true,
        sentAt: 0,
      },
    ];
    rerender(<CoachHomeScreen />);
    expect(screen.queryByText("What are we cooking today?")).toBeNull();
    expect(keys().at(-1)).toBe("ai-after-start");
    expect(render(<>{list.props.footer}</>).getByText("Hi")).toBeTruthy();
    turn.unsent = [];
  });
});

describe("CoachHomeScreen: the menu", () => {
  const pick = pickArea;
  beforeEach(() => {
    navigate.mockClear();
    lists.value = { data: [{ id: 12 }, { id: 9 }] };
  });

  it("moves the page by the values the menu has", () => {
    render(<CoachHomeScreen />);
    expect(menu.props.progress).toBe(menuPage.progress);
    expect(menu.props.drag).toBe(menuPage.drag);
    expect(screen.getByTestId("coach-page").style.left).toBe("41px");
  });

  it("never takes the page apart when the menu opens", () => {
    render(<CoachHomeScreen />);
    const page = screen.getByTestId("coach-page");
    const chat = screen.getByTestId("chat");
    fireEvent.click(screen.getByLabelText("Menu"));
    expect(screen.getByTestId("coach-page")).toBe(page);
    expect(screen.getByTestId("chat")).toBe(chat);
  });

  it("can't be read or tapped through while the menu is open: a tap closes it", () => {
    render(<CoachHomeScreen />);
    const page = screen.getByTestId("coach-page");
    expect(screen.queryByLabelText("Close the menu")).toBeNull();
    fireEvent.click(screen.getByLabelText("Menu"));
    const close = screen.getByLabelText("Close the menu");
    // On the page, so it goes where the page goes, but not in what is hidden.
    expect(page.contains(close)).toBe(true);
    expect(close.closest('[aria-hidden="true"]')).toBeNull();
    expect(
      screen.getByTestId("chat").closest('[aria-hidden="true"]'),
    ).not.toBeNull();
    // Last, so it lies over everything on the page.
    expect(page.lastElementChild).toBe(close);
    fireEvent.click(close);
    expect(menu.props.open).toBe(false);
    expect(screen.queryByLabelText("Close the menu")).toBeNull();
  });

  it("opens the day and the week over the chat", () => {
    render(<CoachHomeScreen />);
    expect(menu.props.returnFocusRef).toBeTruthy();
    pick("today");
    expect(day.props.open).toBe(true);
    // The menu slides away after this: the focus stays on what it opened.
    expect(menu.props.returnFocusRef).toBeUndefined();
    act(() => day.props.onClosed());
    pick("plan");
    expect(week.props.open).toBe(true);
    expect(navigate).not.toHaveBeenCalled();
  });

  it("opens the newest grocery list, from which all can be reached", () => {
    render(<CoachHomeScreen />);
    pick("grocery");
    expect(grocery.props).toMatchObject({ open: true, listId: 12 });
    expect(navigate).not.toHaveBeenCalled();
    act(() => grocery.props.onAllLists());
    expect(grocery.props.open).toBe(false);
    expect(navigate).toHaveBeenCalledExactlyOnceWith("GroceryLists");
  });

  it.each([[[]], [undefined]])(
    "goes to the lists when there is none to open: %s",
    (data) => {
      lists.value = { data };
      render(<CoachHomeScreen />);
      pick("grocery");
      expect(grocery.props.open).toBe(false);
      expect(navigate).toHaveBeenCalledExactlyOnceWith("GroceryLists");
    },
  );

  it("still leads to the other areas", () => {
    render(<CoachHomeScreen />);
    pick("pantry");
    expect(navigate).toHaveBeenLastCalledWith("Pantry");
    pick("sideChats");
    expect(navigate).toHaveBeenLastCalledWith("AllConversations");
    pick("scan");
    expect(navigate).toHaveBeenLastCalledWith("HomeTab");
  });

  // `initial: false` puts the tab's first page underneath, so there is a way
  // back; `pop` returns to a page already open instead of a second copy.
  it.each([
    ["family", "MealPlanTab", "FamilyProfiles"],
    ["progress", "ProfileTab", "WeeklyReports"],
    ["you", "ProfileTab", "Profile"],
    ["settings", "ProfileTab", "Settings"],
  ])("opens %s in its tab with a way back", (key, tab, target) => {
    render(<CoachHomeScreen />);
    pick(key);
    expect(navigate).toHaveBeenCalledExactlyOnceWith(tab, {
      screen: target,
      initial: false,
      pop: true,
    });
  });
});

/** For tests that name something else `chat`. */
const lineBar = () => chat.bar;

describe("CoachHomeScreen: the message line", () => {
  const scan = () => screen.getByText("scan icon");
  afterEach(() => {
    pro.value = true;
    mic.mode = "off";
    turn.sentText = null;
    turn.inputText = "";
    phone.screenReader = false;
    lift.now = null;
    lift.flying = false;
    lift.begin.mockClear();
    lift.end.mockClear();
    plus.toggle.mockClear();
    navigate.mockClear();
  });

  it("the scan icon opens Coach Pro's menu", () => {
    pro.value = true;
    render(<CoachHomeScreen />);
    expect(scan().dataset.menu).toBe("true");
    fireEvent.click(scan());
    expect(plus.toggle).toHaveBeenCalledTimes(1);
    expect(navigate).not.toHaveBeenCalled();
  });

  it("opens the ordinary scanner on the free plan, also during a reply", () => {
    pro.value = false;
    turn.sentText = "a soup";
    render(<CoachHomeScreen />);
    expect(scan().dataset.menu).toBe("false");
    fireEvent.click(scan());
    expect(navigate).toHaveBeenCalledExactlyOnceWith("Scan", {
      returnAfterLog: true,
    });
    expect(plus.toggle).not.toHaveBeenCalled();
  });

  it("is the mic at rest, and stays it while talking", () => {
    const { rerender } = render(<CoachHomeScreen />);
    expect(chat.bar).toMatchObject({ button: "mic", busy: false });
    mic.mode = "locked";
    rerender(<CoachHomeScreen />);
    expect(chat.bar?.button).toBe("stop");
  });

  it("swells the mic and shows the words while talking", () => {
    const { rerender } = render(<CoachHomeScreen />);
    const parts = () => [
      screen.getByTestId("bloom").dataset.on,
      screen.getByTestId("talk-words").dataset.mode,
    ];
    expect(parts()).toEqual(["false", "off"]);
    mic.mode = "locked";
    rerender(<CoachHomeScreen />);
    expect(parts()).toEqual(["true", "locked"]);
  });

  // The words being said cover the end of the chat, "Try again" and all.
  it("hides the chat from a screen reader while talking", () => {
    const { rerender } = render(<CoachHomeScreen />);
    const hidden = () =>
      screen.getByTestId("coach-body").getAttribute("aria-hidden");
    expect(hidden()).toBeNull();
    mic.mode = "locked";
    rerender(<CoachHomeScreen />);
    expect(hidden()).toBe("true");
    mic.mode = "off";
    rerender(<CoachHomeScreen />);
    expect(hidden()).toBeNull();
  });

  it("lifts typed words into the chat, and lands them if they weren't sent", async () => {
    turn.inputText = "a soup";
    mic.send.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    render(<CoachHomeScreen />);
    await act(async () => chat.bar?.onSend());
    expect(lift.begin).toHaveBeenCalledExactlyOnceWith("a soup");
    expect(lift.begin.mock.invocationCallOrder[0]).toBeLessThan(
      mic.send.mock.invocationCallOrder.at(-1)!,
    );
    expect(lift.end).not.toHaveBeenCalled();
    await act(async () => chat.bar?.onSend());
    expect(lift.end).toHaveBeenCalledTimes(1);
  });

  it("doesn't lift what was said aloud", async () => {
    render(<CoachHomeScreen />);
    await act(async () => void mic.props.onSend("a soup"));
    expect(lift.begin).not.toHaveBeenCalled();
  });

  it("goes to the end at once under words on their way", () => {
    render(<CoachHomeScreen />);
    act(() => turn.scrollToEnd());
    expect(listEnd).toHaveBeenLastCalledWith(true);
    lift.flying = true;
    act(() => turn.scrollToEnd());
    expect(listEnd).toHaveBeenLastCalledWith(false);
  });

  it("tells the line that its words are leaving", () => {
    lift.now = { id: 1 };
    const { rerender } = render(<CoachHomeScreen />);
    expect(chat.bar?.leaving).toBe(true);
    lift.now = null;
    rerender(<CoachHomeScreen />);
    expect(chat.bar?.leaving).toBe(false);
  });

  it("hides the message its words are on their way to, and shows it after", () => {
    const sent = () => {
      const { container } = render(<>{list.props.footer}</>);
      return container.querySelector("p")!.dataset;
    };
    turn.sentText = "a soup";
    lift.now = { id: 1 };
    const { rerender } = render(<CoachHomeScreen />);
    expect(sent()).toMatchObject({ lifting: "true", place: "true" });
    lift.now = null;
    rerender(<CoachHomeScreen />);
    expect(sent().lifting).toBe("false");
  });

  it.each([
    ["is there at the usual text size", false, 1, false],
    ["is there at double size", false, 2, false],
    ["is off with Reduce Motion", true, 1, true],
    ["is off with text above double size", false, 2.2, true],
  ])("the lift %s", (_name, reducedMotion, fontScale, off) => {
    phone.reducedMotion = reducedMotion;
    const size = { width: 402, height: 874, scale: 3, fontScale };
    const sized = vi
      .spyOn(ReactNative, "useWindowDimensions")
      .mockReturnValue(size);
    render(<CoachHomeScreen />);
    expect(lift.off).toBe(off);
    sized.mockRestore();
    phone.reducedMotion = false;
  });

  it("has no lift with a screen reader", () => {
    phone.screenReader = true;
    render(<CoachHomeScreen />);
    expect(lift.off).toBe(true);
  });

  it("sends nothing while a reply is on its way", () => {
    turn.sentText = "a soup";
    render(<CoachHomeScreen />);
    expect(chat.bar?.busy).toBe(true);
  });
});

describe("CoachHomeScreen: cooking", () => {
  const tapCard = (action: Record<string, unknown>) => {
    cards.action = action;
    const view = render(<CoachHomeScreen />);
    render(<>{list.props.renderMessage({ message: reply })}</>);
    fireEvent.click(screen.getByTestId("cards"));
    return view;
  };
  const start = {
    type: "navigate",
    screen: "CookMode",
    params: { recipeId: 7, recipeType: "community", title: "Bean chili" },
  };
  const chat = () => screen.getByTestId("chat");
  const chatHidden = () =>
    screen.getByTestId("coach-chat-area").getAttribute("aria-hidden");
  beforeEach(() => {
    vi.mocked(runCoachBlockAction).mockClear();
  });
  afterEach(() => {
    cards.action = null;
    act(() => endChatCook());
  });

  it("opens the recipe in the chat, not on its own screen", () => {
    tapCard(start);
    expect(getChatCook()).toMatchObject({ recipeId: 7, title: "Bean chili" });
    expect(screen.getByText("step")).toBeTruthy();
    expect(screen.getByText("alarm")).toBeTruthy();
    expect(screen.queryByText("docked")).toBeNull();
    expect(runCoachBlockAction).not.toHaveBeenCalled();
    expect(turn.screenContext).toBe(
      "User is cooking this recipe right now: Bean chili\nOn step 1 of 1: Chop the onion.",
    );
    expect(cooked.asked).toEqual([7, "community", null]);
    // The chat stays mounted under it, out of a screen reader's way.
    expect(chatHidden()).toBe("true");
    expect(chat().dataset.placeholder).toBe("Ask about this step");
    // The step covers the top of the chat, where the day would lie.
    act(() => list.props.onAwayFromEndChange(true));
    expect(screen.queryByTestId("coach-day")).toBeNull();
  });

  it("docks the step when opened for a reply, which it would cover", async () => {
    const view = tapCard(start);
    expect(chatHidden()).toBe("true");
    route.params = { selectedConversationId: 12 };
    route.setParams.mockImplementation(() => {
      route.params = undefined;
    });
    await act(async () => view.rerender(<CoachHomeScreen />));
    expect(chatHidden()).not.toBe("true");
    expect(screen.getByText("docked")).toBeTruthy();
    expect(getChatCook()).not.toBeNull();
  });

  it("leaves the call bar its own room, and hides behind the + menu", () => {
    const view = tapCard(start);
    const area = screen.getByTestId("coach-body");
    expect(area.contains(screen.getByText("step"))).toBe(true);
    expect(area.contains(screen.getByText("call bar"))).toBe(false);
    expect(area.getAttribute("aria-hidden")).toBeNull();
    plus.open = true;
    view.rerender(<CoachHomeScreen />);
    plus.open = false;
    expect(area.getAttribute("aria-hidden")).toBe("true");
  });

  // The popup is under the step, so the message must not keep its saves.
  it("counts as covering the notebook popup until it docks", () => {
    const view = tapCard(start);
    expect(saved.asked.covered).toBe(true);
    turn.sentText = "What can I use instead?";
    view.rerender(<CoachHomeScreen />);
    expect(saved.asked).toMatchObject({ covered: false, sending: true });
  });

  it("docks and opens again, also after a question was sent", () => {
    const view = tapCard(start);
    fireEvent.click(screen.getByText("step"));
    expect(chatHidden()).toBeNull();
    expect(chat().dataset.placeholder).toBe("Say or type anything");
    expect(screen.getByText("docked").dataset.focus).toBe("true");
    fireEvent.click(screen.getByText("docked"));
    expect(screen.getByText("step")).toBeTruthy();
    turn.sentText = "What can I use instead?";
    view.rerender(<CoachHomeScreen />);
    expect(screen.queryByText("step")).toBeNull();
    // Whoever sent a message stays at the message box.
    expect(screen.getByText("docked").dataset.focus).toBe("false");
    // The step can be looked at while the answer is on its way.
    fireEvent.click(screen.getByText("docked"));
    expect(screen.getByText("step")).toBeTruthy();
  });

  it("opens at the step for a recipe started on another screen", () => {
    render(<CoachHomeScreen />);
    act(() =>
      startChatCook({
        recipeId: 9,
        recipeType: "mealPlan",
        title: "Soup",
        servings: null,
      }),
    );
    expect(screen.getByText("step")).toBeTruthy();
    expect(chatHidden()).toBe("true");
  });

  it("keeps a cooking word said at the step from the Coach", () => {
    mic.send.mockClear();
    tapCard(start);
    let used: boolean | void;
    act(() => {
      used = mic.props.onSend("Next.");
    });
    expect(used!).toBe(false);
    expect(screen.getByText("step").dataset.heard).toBe("next");
    // The same word again is a new one.
    const first = screen.getByText("step").dataset.count;
    act(() => void mic.props.onSend("Next."));
    expect(screen.getByText("step").dataset.count).not.toBe(first);
    expect(mic.send).not.toHaveBeenCalled();
    // A question still goes.
    act(() => void mic.props.onSend("What's next?"));
    expect(mic.send).toHaveBeenCalledExactlyOnceWith("What's next?");
    // In the chat, with the recipe docked, so does the word.
    fireEvent.click(screen.getByText("step"));
    act(() => void mic.props.onSend("next"));
    expect(mic.send).toHaveBeenLastCalledWith("next");
  });

  describe("listening for the words", () => {
    afterEach(() => {
      Object.assign(words.state, { available: true, on: false });
      Object.assign(phone, {
        speaking: false,
        screenReader: false,
        focused: true,
        picking: false,
      });
      Object.assign(voice, { active: false, noticeOpen: false });
      mic.mode = "off";
      plus.open = false;
    });
    const button = () => screen.queryByText("listen");

    it("is offered at the step only, and waits while it is docked", () => {
      const view = tapCard(start);
      expect(words.args).toMatchObject({ allowed: true, paused: false });
      fireEvent.click(button()!);
      expect(words.state.start).toHaveBeenCalledOnce();
      words.state.on = true;
      view.rerender(<CoachHomeScreen />);
      expect(chat().dataset.placeholder).toBe("Say “next” or “repeat”");
      expect(button()!.dataset.on).toBe("true");
      fireEvent.click(button()!);
      expect(words.state.stop).toHaveBeenCalledOnce();
      fireEvent.click(screen.getByText("step"));
      // As when a question is sent: it goes on once the step is back.
      expect(words.args).toMatchObject({ allowed: true, paused: true });
      expect(button()).toBeNull();
      expect(chat().dataset.placeholder).toBe("Say or type anything");
      fireEvent.click(screen.getByText("docked"));
      expect(words.args).toMatchObject({ allowed: true, paused: false });
      expect(button()!.dataset.on).toBe("true");
      act(() => endChatCook());
      expect(words.args.allowed).toBe(false);
    });

    it("lets a typed question go while it listens", () => {
      const view = tapCard(start);
      words.state.on = true;
      view.rerender(<CoachHomeScreen />);
      expect(lineBar()?.button).toBe("stop");
      turn.inputText = "how long?";
      view.rerender(<CoachHomeScreen />);
      expect(lineBar()?.button).toBe("send");
      // The mic is out of sight then, so it isn't left on.
      expect(words.args.paused).toBe(true);
      turn.inputText = "";
      view.rerender(<CoachHomeScreen />);
      expect(words.args.paused).toBe(false);
    });

    it("moves the step on a word, and sends nothing it hears", () => {
      mic.send.mockClear();
      tapCard(start);
      act(() => words.args.onPhrase("what's next?"));
      expect(screen.getByText("step").dataset.heard).toBeUndefined();
      act(() => words.args.onPhrase("Repeat."));
      expect(screen.getByText("step").dataset.heard).toBe("repeat");
      expect(mic.send).not.toHaveBeenCalled();
    });

    it("stops a reply being read aloud when the step opens over it", () => {
      reading.id = 6;
      reading.stop.mockClear();
      tapCard(start);
      expect(reading.stop).toHaveBeenCalled();
      reading.id = null;
    });

    it("lets go of the microphone when another screen opens", () => {
      const view = tapCard(start);
      phone.focused = false;
      view.rerender(<CoachHomeScreen />);
      expect(words.args.allowed).toBe(false);
    });

    it("waits behind the upgrade screen", () => {
      pro.value = false;
      try {
        tapCard(start);
        expect(words.args.paused).toBe(false);
        act(() => finderOptions.current.onUpgrade());
        expect(screen.getByText("upgrade")).toBeTruthy();
        expect(words.args).toMatchObject({ allowed: true, paused: true });
      } finally {
        pro.value = true;
      }
    });

    it("waits while the phone speaks, the mic is held or a menu is open", () => {
      const view = tapCard(start);
      const again = () => {
        view.rerender(<CoachHomeScreen />);
        return words.args;
      };
      phone.speaking = true;
      expect(again()).toMatchObject({ allowed: true, paused: true });
      phone.speaking = false;
      expect(again().paused).toBe(false);
      mic.mode = "hold";
      expect(again()).toMatchObject({ allowed: true, paused: true });
      mic.mode = "off";
      expect(again().paused).toBe(false);
      plus.open = true;
      expect(again()).toMatchObject({ allowed: true, paused: true });
      plus.open = false;
      expect(again().paused).toBe(false);
      // The camera and the photo library, after the menu has closed.
      phone.picking = true;
      expect(again()).toMatchObject({ allowed: true, paused: true });
      phone.picking = false;
      expect(again().paused).toBe(false);
      // The first call's notice, before the call is under way.
      voice.noticeOpen = true;
      expect(again()).toMatchObject({ allowed: true, paused: true });
      voice.noticeOpen = false;
      expect(again().paused).toBe(false);
      voice.active = true;
      expect(again()).toMatchObject({ allowed: true, paused: true });
    });

    it("is not offered with a screen reader, or where the phone can't", () => {
      phone.screenReader = true;
      const view = tapCard(start);
      expect(button()).toBeNull();
      expect(words.args.allowed).toBe(false);
      phone.screenReader = false;
      words.state.available = false;
      view.rerender(<CoachHomeScreen />);
      expect(button()).toBeNull();
    });

    it("offers the speech files when the phone has none", () => {
      const alert = vi.spyOn(Alert, "alert");
      toastError.mockClear();
      tapCard(start);
      words.args.onStopped("not-downloaded");
      expect(alert).toHaveBeenCalledExactlyOnceWith(
        "Get English speech files?",
        expect.any(String),
        expect.any(Array),
      );
      expect(toastError).not.toHaveBeenCalled();
    });

    it("says why it ended", () => {
      tapCard(start);
      words.args.onStopped("failed");
      words.args.onStopped("not-allowed");
      expect(toastError.mock.calls.flat()).toEqual([
        "Listening stopped. You can hold the mic and say “next”.",
        "Allow the microphone in Settings to say “next” and “repeat”.",
      ]);
    });
  });

  it("leaves the chat as it was once cooking ends", () => {
    tapCard(start);
    act(() => endChatCook());
    expect(screen.queryByText("step")).toBeNull();
    expect(screen.queryByText("docked")).toBeNull();
    expect(screen.queryByText("alarm")).toBeNull();
    expect(turn.screenContext).toBeUndefined();
    expect(chatHidden()).toBeNull();
    expect(chat().dataset.placeholder).toBe("Say or type anything");
  });

  it("drops yesterday's recipe when the app comes back", async () => {
    const heard = vi.spyOn(AppState, "addEventListener");
    vi.spyOn(AsyncStorage, "getItem").mockResolvedValue(null);
    tapCard(start);
    const comeBack = () =>
      act(async () => heard.mock.calls.forEach(([, hear]) => hear("active")));
    await comeBack();
    expect(screen.getByText("step")).toBeTruthy();
    const day = 24 * 60 * 60 * 1000;
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + day });
    try {
      await comeBack();
    } finally {
      vi.useRealTimers();
      heard.mockRestore();
    }
    expect(screen.queryByText("step")).toBeNull();
    expect(getChatCook()).toBeNull();
  });

  it("brings back what this person was cooking, docked, after a restart", async () => {
    await clearChatCook();
    const saved = (owner: string) =>
      JSON.stringify({
        owner,
        session: {
          recipeId: 7,
          recipeType: "community",
          title: "Bean chili",
          servings: null,
          card: 2,
          timers: [],
          at: Date.now(),
        },
      });
    const read = vi.spyOn(AsyncStorage, "getItem");
    read.mockResolvedValue(saved("40"));
    const other = render(<CoachHomeScreen />);
    await act(async () => {});
    expect(read).toHaveBeenCalledWith("@ocrecipes/chat_cook");
    expect(screen.queryByText("docked")).toBeNull();
    other.unmount();
    read.mockResolvedValue(saved("41"));
    render(<CoachHomeScreen />);
    expect(await screen.findByText("docked")).toBeTruthy();
    expect(screen.queryByText("step")).toBeNull();
    // It must not pull a screen reader to it on opening the app.
    expect(screen.getByText("docked").dataset.focus).toBe("false");
    read.mockRestore();
  });

  it("sends every other card action on as before", () => {
    const open = { type: "navigate", screen: "FeaturedRecipeDetail" };
    tapCard(open);
    expect(getChatCook()).toBeNull();
    expect(runCoachBlockAction).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledWith(open.screen, undefined);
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

  // The camera opening would end the mic, and the words with it.
  it("keeps the words being spoken", () => {
    mic.mode = "locked";
    tap();
    mic.mode = "off";
    expect(sendFrom).not.toHaveBeenCalled();
    expect(toastInfo).toHaveBeenCalledWith("Stop the mic first, then scan");
  });

  it("closes the + menu to the mic for the same reason", () => {
    mic.mode = "locked";
    render(<CoachHomeScreen />);
    mic.mode = "off";
    expect(plus.disabled).toBe(true);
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

  it("tells the reply that its recipe is saved, or being saved", () => {
    const kept = () => replies.get(8)?.recipeKept;
    recipes.state = fresh;
    show(written(8));
    expect(kept()).toBe(false);
    recipes.state = { ...fresh, savingIds: new Set([8]) };
    show(written(8));
    expect(kept()).toBe(true);
    recipes.state = { ...fresh, savedIds: new Map([[8, 90]]) };
    show(written(8));
    expect(kept()).toBe(true);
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

describe("a composed card's buttons", () => {
  const press = (name: string) => fireEvent.click(screen.getByText(name));
  beforeEach(() => navigate.mockClear());

  it("open the week, today, a past day and the newest list over the chat", () => {
    lists.value = { data: [{ id: 12 }] };
    render(<CoachHomeScreen />);
    press("card: week");
    expect(week.props.open).toBe(true);
    act(() => week.props.onClosed());
    press("card: groceries");
    expect([grocery.props.open, grocery.props.listId]).toEqual([true, 12]);
    act(() => grocery.props.onClosed());
    press("card: a day");
    expect([day.props.open, day.props.date]).toEqual([true, "2026-12-20"]);
    act(() => day.props.onClosed());
    press("card: today");
    expect([day.props.open, day.props.date]).toEqual([true, null]);
    act(() => day.props.onClosed());
    expect(navigate).not.toHaveBeenCalled();
  });

  it("open the pantry, and the lists' screen when there is none yet", () => {
    lists.value = { data: [] };
    render(<CoachHomeScreen />);
    press("card: pantry");
    expect(navigate).toHaveBeenLastCalledWith("Pantry");
    press("card: groceries");
    expect(navigate).toHaveBeenLastCalledWith("GroceryLists");
  });

  it("know their card's place past one this app can't read", () => {
    const places = (blocks: object[]) => {
      const message = { ...reply, metadata: { blocks } };
      timeline.value = {
        ...loaded,
        data: { pages: [{ messages: [message] }] },
      };
      render(<CoachHomeScreen />);
      render(<>{list.props.renderMessage({ message })}</>);
      return screen.getByTestId("cards").dataset.places;
    };
    expect(
      places([{ type: "from_the_future" }, ...reply.metadata.blocks]),
    ).toBe("1");
  });

  it("know the day of their reply, on this phone's clock", () => {
    // Where noon in UTC is already the next day.
    clock.zone = "Pacific/Kiritimati";
    render(<CoachHomeScreen />);
    render(<>{list.props.renderMessage({ message: reply })}</>);
    expect(screen.getByTestId("cards").dataset.said).toBe("2026-12-23");
    clock.zone = null;
  });
});

describe("a composed card's Undo", () => {
  it("is told of each message once, as it goes out", () => {
    turn.sentText = null;
    vi.mocked(messageSent).mockClear();
    const { rerender } = render(<CoachHomeScreen />);
    expect(messageSent).not.toHaveBeenCalled();
    turn.sentText = "and now?";
    rerender(<CoachHomeScreen />);
    rerender(<CoachHomeScreen />);
    expect(messageSent).toHaveBeenCalledTimes(1);
    turn.sentText = null;
    rerender(<CoachHomeScreen />);
    expect(messageSent).toHaveBeenCalledTimes(1);
  });
});

// The new-recipe dot is on the menu's You row; the shut menu points at it.
describe("CoachHomeScreen, a finished recipe nobody opened", () => {
  afterEach(() => {
    mockUnread.recipe = false;
  });

  it("marks the menu button, and says so", () => {
    const view = render(<CoachHomeScreen />);
    expect(screen.queryByTestId("menu-dot")).toBeNull();
    mockUnread.recipe = true;
    view.rerender(<CoachHomeScreen />);
    expect(screen.getByTestId("menu-dot")).toBeTruthy();
    expect(screen.getByLabelText("Menu, new recipe")).toBeTruthy();
  });
});
