/**
 * The Coach home (Coach v2): the chat as the app, on the CoachPro route.
 * Spec: docs/superpowers/specs/2026-12-16-coach-v2-phase2-home-design.md
 */
import React, {
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  AccessibilityInfo,
  AppState,
  Keyboard,
  Pressable,
  StyleSheet,
  View,
  useWindowDimensions,
  type TextInputInstance,
  type ViewInstance,
} from "react-native";
import { Feather } from "@expo/vector-icons";
import Animated from "react-native-reanimated";
import {
  type RouteProp,
  useIsFocused,
  useNavigation,
  useRoute,
} from "@react-navigation/native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { CoachChatBase } from "@/components/coach/CoachChatBase";
import MemoryRefsTag from "@/components/coach/MemoryRefsTag";
import { HoldToTalkMic, useHoldToTalk } from "@/components/coach/HoldToTalk";
import { CoachDrawer } from "@/components/coach/CoachDrawer";
import { useMenuPage } from "@/components/coach/useMenuPage";
import { NewDot } from "@/components/NewDot";
import { useHasUnreadGeneratedRecipe } from "@/hooks/useGeneratedRecipeNotices";
import { CoachCardHost } from "@/components/coach/CoachCardHost";
import { CoachHomeReply } from "@/components/coach/CoachHomeReply";
import {
  type Replaced,
  retryQuestion,
  withoutReplaced,
} from "@/components/coach/reply-retry-utils";
import {
  askAgainTexts,
  replyText,
  closingReplyId,
  latestAssistantId,
  liveCard,
  rememberedNotes,
  pastCards,
  timelineCards,
} from "@/components/coach/card-host-utils";
import {
  filterValidBlocks,
  storedPlaces,
} from "@/components/coach/coach-chat-utils";
import type { CoachBlock } from "@shared/schemas/coach-blocks";
import type { COMPOSED_VIEWS } from "@shared/schemas/composed-card";
import type { WriteCardEdits } from "@shared/schemas/coach-write-cards";
import CoachCookPanel from "@/components/coach/chat-cook/CoachCookPanel";
import { CoachCookAlarm } from "@/components/coach/chat-cook/CoachCookAlarm";
import { CoachCookDock } from "@/components/coach/chat-cook/CoachCookDock";
import {
  cookQuestionContext,
  cookRequest,
  cookWord,
  type CookWord,
} from "@/components/coach/chat-cook/cook-panel-utils";
import {
  runCoachBlockAction,
  SCAN_BUSY_MESSAGE,
  SCAN_MIC_MESSAGE,
} from "@/components/coach/coach-block-actions";
import type { DrawerArea } from "@/components/coach/coach-drawer-utils";
import { ThemedText } from "@/components/ThemedText";
import { Button, KitText } from "@/components/kit";
import { dropTransitions } from "@/components/kit/motion";
import { UpgradeModal } from "@/components/UpgradeModal";
import { EmptyState } from "@/components/EmptyState";
import { useAccessibility } from "@/hooks/useAccessibility";
import { TalkBloom, TalkWords } from "@/components/coach/TalkBloom";
import { useSpokenWords } from "@/hooks/useSpokenWords";
import { messageSent } from "@/lib/composed-uses";
import { useSpeaking } from "@/lib/speaking";
import { useTTS } from "@/hooks/useTTS";
import { offerSpeechFiles } from "@/lib/speech-files";
import { useTheme } from "@/hooks/useTheme";
import { usePremiumFeature } from "@/hooks/usePremiumFeatures";
import { useToast } from "@/context/ToastContext";
import { useCoachHomeSheets } from "@/hooks/useCoachHomeSheets";
import { useGroceryLists } from "@/hooks/useGroceryList";
import { useGroceryRemovals } from "@/hooks/useGroceryRemoval";
import { useShopForWeek } from "@/hooks/useShopForWeek";
import { useCoachHomeFinder } from "@/hooks/useCoachHomeFinder";
import { useCoachHomeTurn } from "@/hooks/useCoachHomeTurn";
import { useAuthContext } from "@/context/AuthContext";
import { useCookRecipe } from "@/hooks/useCookRecipe";
import { startCooking } from "@/navigation/openCooking";
import { useCoachHomeVoice } from "@/hooks/useCoachHomeVoice";
import CoachVoiceCallBar from "@/components/coach/CoachVoiceCallBar";
import type { HandoffSend } from "@/components/coach/coach-voice-utils";
import CoachSearch from "@/components/coach/CoachSearch";
import CoachSearchBar from "@/components/coach/CoachSearchBar";
import { FoundMark } from "@/components/coach/FoundMark";
import {
  placeWords,
  resultView,
  spokenLine,
} from "@/components/coach/chat-search-utils";
import CoachCalendar from "@/components/coach/CoachCalendar";
import { PastPageStatus } from "@/components/coach/PastPageStatus";
import { rowMonths } from "@/components/coach/calendar-utils";
import CaloriesLeft from "@/components/coach/CaloriesLeft";
import CoachDaySheet from "@/components/coach/CoachDaySheet";
import { CoachGroceryContext } from "@/components/coach/coach-grocery-context";
import CoachGrocerySheet from "@/components/coach/CoachGrocerySheet";
import CoachWeekSheet from "@/components/coach/CoachWeekSheet";
import { ComposedOpenContext } from "@/components/coach/composed-open-context";
import { OpenWeekContext } from "@/components/coach/open-week-context";
import { ShopWeekContext } from "@/components/coach/shop-week-context";
import { CoachGeneratedRecipe } from "@/components/coach/CoachGeneratedRecipe";
import {
  type GeneratedRecipe,
  generatedRecipe,
} from "@/components/coach/generated-recipe-utils";
import { useCoachHomeRecipes } from "@/hooks/useCoachHomeRecipes";
import { CoachLiveExchange } from "@/components/coach/CoachLiveExchange";
import { useDayLines } from "@/hooks/useCoachDays";
import { type PastOutcome, useCoachPast } from "@/hooks/useCoachPast";
import { useCoachSearch } from "@/hooks/useCoachSearch";
import { useCoachHomeSaves } from "@/hooks/useCoachHomeSaves";
import { useStaleReminders } from "@/hooks/useStaleReminders";
import { useCoachTimeline } from "@/hooks/useCoachTimeline";
import SavedToNotebookPopup from "@/components/coach/SavedToNotebookPopup";
import { useLocalToday } from "@/hooks/useLocalToday";
import { placeUnsent } from "@/components/coach/unsent-utils";
import { UnsentWords, YourWords } from "@/components/coach/Messages";
import CoachPlusMenu, {
  CoachScanButton,
  usePlusMenu,
} from "@/components/coach/CoachPlusMenu";
import { plusMenuItems } from "@/components/coach/coach-composer-utils";
import { lineButton } from "@/components/coach/message-line-utils";
import { LINE_MAX_SCALE, MessageLine } from "@/components/coach/MessageLine";
import { SendLift, useSendLift } from "@/components/coach/SendLift";
import { CardPressContext } from "@/components/coach/card-press-context";
import {
  AiNotice,
  TimelineList,
  type TimelineListHandle,
} from "@/components/coach/TimelineList";
import {
  AI_NOTICE_TEXT,
  aiNoticeEveryMs,
} from "@/components/coach/ai-notice-utils";
import { useAiNoticeRows } from "@/hooks/useAiNoticeRows";
import {
  dayKey,
  buildTimelineRows,
  dayLabel,
  pastStartIndex,
  timelineBody,
  type TimelineMessage,
  type TimelineRow,
} from "@/components/coach/timeline-utils";
import {
  getChatCook,
  initChatCook,
  setCookStepOpen,
  useChatCook,
  useCookStepOpen,
} from "@/lib/chat-cook-session";
import { syncCookTimerRings } from "@/lib/cook-timer-rings";
import { focusForScreenReader } from "@/lib/a11y-focus";
import { getDeviceTimezone } from "@/lib/timezone";
import { keepUnsent } from "@/screens/coach-home-utils";
import type { ChatStackParamList } from "@/navigation/ChatStackNavigator";
import type { CoachChatNavigationProp } from "@/types/navigation";
import {
  MAX_FONT_SCALE_CONSTRAINED,
  BorderRadius,
  FontFamily,
  Shadows,
  Spacing,
} from "@/constants/theme";

function HeaderButton({
  icon,
  label,
  expanded,
  dot,
  onPress,
  ref,
}: {
  icon: "menu";
  label: string;
  expanded?: boolean;
  /** Draws the "something new" dot, with this testID. */
  dot?: string;
  onPress: () => void;
  ref?: React.Ref<ViewInstance>;
}) {
  const { theme } = useTheme();
  return (
    <Pressable
      ref={ref}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={expanded === undefined ? undefined : { expanded }}
      style={styles.headerButton}
    >
      <View>
        <Feather
          name={icon}
          size={22}
          color={theme.text}
          accessible={false}
          importantForAccessibility="no-hide-descendants"
        />
        {dot ? <NewDot testID={dot} /> : null}
      </View>
    </Pressable>
  );
}

type ComposedView = (typeof COMPOSED_VIEWS)[number];

/** What the day takes at the top of the chat, for what opens under it. */
const DAY_ROOM = 44 + Spacing.xs;

/** Long enough for a saved reply's row to be drawn. */
const LANDED_MS = 500;
const NO_BLOCKS: readonly CoachBlock[] = [];
const NO_TEXTS: ReadonlyMap<number, string> = new Map();
const NO_ROWS: TimelineRow[] = [];

/** The cards as the message was stored, readable here or not. */
function rawBlocks(message: TimelineMessage): unknown[] | null {
  const raw = (message.metadata as { blocks?: unknown } | null | undefined)
    ?.blocks;
  return Array.isArray(raw) ? raw : null;
}

/** The cards saved with each Coach reply, oldest first. */
function savedBlocks(rows: readonly TimelineRow[]): Map<number, CoachBlock[]> {
  const map = new Map<number, CoachBlock[]>();
  for (const row of rows) {
    if (row.kind !== "message") continue;
    const raw = rawBlocks(row.message);
    if (!raw) continue;
    const valid = filterValidBlocks(raw);
    if (valid.length > 0) map.set(row.message.id, valid);
  }
  return map;
}

/** The recipes the Coach wrote: saved on the reply itself, not as a block. */
function savedRecipes(
  rows: readonly TimelineRow[],
): Map<number, GeneratedRecipe> {
  const map = new Map<number, GeneratedRecipe>();
  for (const row of rows) {
    if (row.kind !== "message" || row.message.role !== "assistant") continue;
    const made = generatedRecipe(row.message.metadata);
    if (made) map.set(row.message.id, made);
  }
  return map;
}

export default function CoachHomeScreen() {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const navigation = useNavigation<CoachChatNavigationProp>();
  const route = useRoute<RouteProp<ChatStackParamList, "CoachPro">>();
  const [menuOpen, setMenuOpen] = useState(false);
  const closeMenu = useCallback(() => setMenuOpen(false), []);
  const menuPage = useMenuPage();
  const menuButtonRef = useRef<ViewInstance>(null);
  const newRecipe = useHasUnreadGeneratedRecipe();
  const [showUpgrade, setShowUpgrade] = useState(false);
  // The user's edits to write cards (counts, ticks), by card id. Kept here:
  // the list unmounts rows it scrolls past.
  const [cardEdits, setCardEdits] = useState<
    Readonly<Record<string, WriteCardEdits>>
  >({});
  const onWriteCardEdit = useCallback(
    (cardId: string, edits: WriteCardEdits) =>
      setCardEdits((prev) => ({ ...prev, [cardId]: edits })),
    [],
  );

  const timeline = useCoachTimeline();
  const tz = getDeviceTimezone();
  // Noon today, for the day labels: Today and Yesterday stay right across
  // midnight, also in a chat left open.
  const today = useLocalToday();
  const labelDay = useMemo(() => new Date(`${today}T12:00:00`), [today]);
  // When the app last came to the front.
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const sub = AppState.addEventListener("change", (next) => {
      if (next === "active") setNow(new Date());
    });
    return () => sub.remove();
  }, []);
  const pages = useMemo(
    () => timeline.data?.pages.map((p) => p.messages) ?? [],
    [timeline.data],
  );
  // "Try again": the old question and reply are out of sight while it runs.
  const [replaced, setReplaced] = useState<Replaced | null>(null);
  const rows = useMemo(
    () => buildTimelineRows(withoutReplaced(pages, replaced), labelDay, tz),
    [pages, replaced, labelDay, tz],
  );
  const listRef = useRef<TimelineListHandle>(null);
  const [awayFromEnd, setAwayFromEnd] = useState(false);
  const [topDay, setTopDay] = useState<string | null>(null);
  // The past, in place of the newest messages while it is open. What is live
  // (the turn, the open card, the AI notice) keeps to the newest ones.
  const {
    past,
    open: openPast,
    close: closePast,
    cancel: cancelJump,
  } = useCoachPast();
  // The calendar over the chat, from the day at the top.
  const [calendarOpen, setCalendarOpen] = useState(false);
  const dayPillRef = useRef<ViewInstance>(null);
  const calendarTitleRef = useRef<ViewInstance>(null);
  const calendarOpener = useRef<React.RefObject<ViewInstance | null>>(null);
  const calendarClosed = useRef<"back" | "day" | null>(null);
  const pastPages = past?.pages;
  const pastRows = useMemo(
    () => (pastPages ? buildTimelineRows(pastPages, labelDay, tz) : NO_ROWS),
    [pastPages, labelDay, tz],
  );
  const { hasNextPage, isFetchingNextPage, fetchNextPage, isError } = timeline;
  const loadOlder = useCallback(() => {
    // Not after a failed page: the list would ask again on every scroll.
    if (hasNextPage && !isFetchingNextPage && !isError) void fetchNextPage();
  }, [hasNextPage, isFetchingNextPage, isError, fetchNextPage]);
  // A write card stays live until a newer one replaces it; without Coach Pro
  // all are read-only (card-host-utils, as today's Coach).
  const isCoachPro = usePremiumFeature("coachPro");
  const blocksByMessage = useMemo(
    () => timelineCards(savedBlocks(rows), isCoachPro),
    [rows, isCoachPro],
  );
  // Those drawn: the past's too, but the newest messages know best how a
  // card both hold stands.
  const drawnBlocks = useMemo(
    () =>
      new Map([
        ...pastCards(savedBlocks(pastRows), isCoachPro),
        ...blocksByMessage,
      ]),
    [pastRows, blocksByMessage, isCoachPro],
  );

  // What "Ask again" on a closed save card sends. Without Coach Pro the
  // reply could not bring a card back.
  const askTexts = useMemo(
    () =>
      isCoachPro
        ? new Map([...askAgainTexts(pastRows), ...askAgainTexts(rows)])
        : NO_TEXTS,
    [pastRows, rows, isCoachPro],
  );

  const recipesByMessage = useMemo(
    () => new Map([...savedRecipes(pastRows), ...savedRecipes(rows)]),
    [pastRows, rows],
  );

  // The newest Coach reply's cards are open and act; so does the live write
  // card wherever it is. Older cards fold to receipts.
  // While one is replaced it is still that one, out of sight: the reply above
  // it does not open its cards for a moment.
  const liveReplyId = useMemo(
    () => (replaced ? replaced.to : latestAssistantId(rows)),
    [replaced, rows],
  );
  // Another list is drawn: what the last one reported is over.
  const listKey = past?.key ?? "now";
  const [reportedBy, setReportedBy] = useState(listKey);
  if (reportedBy !== listKey) {
    setReportedBy(listKey);
    setAwayFromEnd(false);
    setTopDay(null);
  }
  // Scrolled all the way down: that is today again.
  const onPastEnd = useCallback(() => {
    if (!past || past.hasNewer) return;
    closePast();
    // The list is drawn anew: the row under a screen reader's finger is gone.
    AccessibilityInfo.announceForAccessibility("Back to today");
  }, [past, closePast]);
  const sheets = useCoachHomeSheets();
  const { openDay, openWeek, openGrocery } = sheets;
  // Held here: the chat steps through the results once the search has closed.
  const search = useCoachSearch();
  const searchFieldRef = useRef<TextInputInstance>(null);
  // Counts the steps dropped, so one still loading isn't taken after.
  const stepsDropped = useRef(0);
  const [stepping, setStepping] = useState(false);
  /** Drops a step or a jump still loading. */
  const dropStep = () => {
    stepsDropped.current += 1;
    cancelJump();
  };
  const endSearch = () => {
    dropStep();
    search.end();
  };
  // The message another screen opened the chat on, outlined like a result.
  const [openedId, setOpenedId] = useState<number | null>(null);
  const jumped = useRef(false);
  const claimFocus = useCallback(() => {
    const first = jumped.current;
    jumped.current = false;
    return first;
  }, []);
  const shopping = useShopForWeek(openGrocery);
  const removal = useGroceryRemovals();
  const groceries = useMemo(
    () => ({ open: openGrocery, removal }),
    [openGrocery, removal],
  );
  const openCard = useMemo(
    () => liveCard(blocksByMessage, cardEdits),
    [blocksByMessage, cardEdits],
  );
  const liveCardId = openCard?.cardId ?? null;

  // A voice call's refused Regenerate, sent again plain (set below, once the
  // call's queue exists).
  const handoffResendRef = useRef<(send: HandoffSend) => void>(() => {});
  // A question asked while cooking tells the Coach the recipe and the step.
  const cook = useChatCook();
  const cookedRecipe = useCookRecipe(
    cook?.recipeId ?? 0,
    cook?.recipeType ?? "community",
    cook?.servings,
  );
  const { screenReaderEnabled, reducedMotion } = useAccessibility();
  // Past this the line's words are smaller than the message's.
  const { fontScale } = useWindowDimensions();
  const {
    lift,
    wordsRef,
    messageRef,
    screenRef,
    chatRef,
    begin: beginLift,
    end: endLift,
    isFlying,
  } = useSendLift(
    reducedMotion || screenReaderEnabled || fontScale > LINE_MAX_SCALE,
  );
  /** Back to the newest messages, from a past day, the calendar or a search. */
  const showNewest = () => {
    closePast();
    setCalendarOpen(false);
    // A voice call's answer comes in here too, also while one is typing.
    if (!sheets.searchOpen) endSearch();
    // At once under words on their way: where they land must hold still.
    listRef.current?.scrollToEnd(!isFlying());
  };
  const isFocused = useIsFocused();
  const {
    inputText,
    setInputText,
    readChat,
    error,
    atDailyLimit,
    clearDailyLimit,
    sentText,
    unsent,
    retryUnsent,
    editUnsent,
    checkingChat,
    unsureQuestion,
    questionSaved,
    pendingReply,
    photoKind,
    isStreaming,
    textStore,
    send,
    sendAgain,
    sendHandoff,
    sendFinderAction,
    sendFrom,
    isSendingPhoto,
    photoUnderWay,
    conversationId,
  } = useCoachHomeTurn({
    focused: isFocused,
    covered: sheets.anyOpen,
    pages,
    openCard,
    scrollToEnd: showNewest,
    openScanner: () => navigation.navigate("CoachBarcodeScan"),
    onPickFailure: (message) => toast.error(message),
    onHandoffResend: (resend) => handoffResendRef.current(resend),
    screenContext: cook ? cookQuestionContext(cook, cookedRecipe) : undefined,
  });

  const months = useMemo(
    () => rowMonths([...pastRows, ...rows]),
    [pastRows, rows],
  );
  const dayLines = useDayLines({
    months,
    tz,
    today,
    newest: timeline.data?.pages[0],
    away: !isFocused || sheets.anyOpen,
  });
  const { user } = useAuthContext();
  const body = timelineBody({
    // The past is there also when today's messages didn't load.
    rowCount: rows.length + pastRows.length,
    sending: sentText !== null || unsent.length > 0,
    isPending: timeline.isPending,
    isError,
  });
  // The error view appears on a mounted screen, so say it out loud too.
  const lastBody = useRef(body);
  useEffect(() => {
    if (body === "error" && lastBody.current !== "error") {
      AccessibilityInfo.announceForAccessibility(
        "Your chat didn't load. Try again.",
      );
    }
    lastBody.current = body;
  }, [body]);

  // The recipe cooked in the chat has its step over the timeline, or is docked
  // above the message box. Sending anything docks it, so the answer can be read.
  const userId = user?.id != null ? String(user.id) : null;
  useEffect(() => {
    // Docked where it was, if the app was closed while cooking. Again when the
    // app comes back: yesterday's recipe goes.
    // The phone's rings may have parted from the timers while it was away.
    if (userId)
      void initChatCook(userId, now.getTime()).then(() => syncCookTimerRings());
  }, [userId, now]);
  const cookOpen = useCookStepOpen();
  const [dockFocus, setDockFocus] = useState(false);
  const [wasSending, setWasSending] = useState(false);
  /** The reply that just took over from the one on its way. */
  const [landedId, setLandedId] = useState<number | null>(null);
  const [replyAtSend, setReplyAtSend] = useState<number | null>(null);
  const sending = sentText !== null;
  // Over: the new answer is in the chat, or the old one is still there.
  if (replaced && !sending) setReplaced(null);
  // At the end only once that is so: until then the newest is the old one.
  if (sending !== wasSending && (sending || !replaced)) {
    setWasSending(sending);
    if (sending) {
      setDockFocus(false);
      setReplyAtSend(liveReplyId);
    }
    // No new reply (it failed, or was stopped): nothing takes over.
    setLandedId(sending || liveReplyId === replyAtSend ? null : liveReplyId);
  }
  useEffect(() => {
    if (landedId === null) return;
    // Its row can be drawn anew later, scrolled away and back.
    const timer = setTimeout(() => setLandedId(null), LANDED_MS);
    return () => clearTimeout(timer);
  }, [landedId]);
  useEffect(() => {
    if (!sending) return;
    setCookStepOpen(false);
    messageSent();
  }, [sending]);
  const atStep = cook !== null && cookOpen;

  const turnBusy =
    isStreaming || sentText !== null || isSendingPhoto || checkingChat;
  useStaleReminders(isCoachPro);
  const { saves, undo: undoSaves } = useCoachHomeSaves({
    notebook: isCoachPro,
    focused: isFocused,
    sending,
    covered: atStep || calendarOpen,
  });

  // The realtime voice call (V3), as today's Coach has it: in the scan menu,
  // with the bar and Stop above the message box while it runs.
  const voice = useCoachHomeVoice({
    conversationId,
    isCoachPro,
    focused: isFocused,
    turnBusy,
    sendHandoff,
    onEndLine: (text) => toast.info(text),
  });
  useEffect(() => {
    handoffResendRef.current = voice.resend;
  });
  const VoiceNoticeModal = voice.VoiceNoticeModal;

  // The scan icon of the message line: camera, photo library, barcode scanner, and
  // the voice call. Coach Pro's, as in today's Coach: its reply is a write
  // card. One voice at a time: nothing else while a call runs.
  const composerBusy = turnBusy || voice.active;
  const plusItems = useMemo(
    () => plusMenuItems({ canScan: true, showVoiceCall: voice.canCall }),
    [voice.canCall],
  );
  const micDisabled = composerBusy || menuOpen || !isFocused;
  // While a step is open, "next", "back" and "repeat" are for it (step 11).
  const [cookHeard, setCookHeard] = useState<{
    word: CookWord;
    n: number;
  } | null>(null);
  const obeyCookWord = (word: CookWord) =>
    setCookHeard((prev) => ({ word, n: (prev?.n ?? 0) + 1 }));
  const talk = useHoldToTalk({
    onSend: (text) => {
      const word = atStep ? cookWord(text) : null;
      if (word) {
        obeyCookWord(word);
        return false;
      }
      void send(text).then((sent) => {
        // Refused (no chat to send to, another send under way): the mic has
        // already let go of the words, so put them in the message box.
        if (!sent) setInputText((prev) => keepUnsent(prev, text));
      });
    },
    onError: (message) => toast.error(message),
    disabled: micDisabled,
  });
  const talking = talk.mode !== "off";
  // The camera or a call would end the mic, and the words with it.
  const plusOff = micDisabled || talking;
  const plusMenu = usePlusMenu(plusOff || sheets.anyOpen);
  const scanButton = (
    <CoachScanButton
      menu={isCoachPro ? { items: plusItems, open: plusMenu.open } : undefined}
      // The Coach's own scanner is Coach Pro's, and spends a daily message.
      onPress={
        isCoachPro
          ? plusMenu.toggle
          : () => navigation.navigate("Scan", { returnAfterLog: true })
      }
      buttonRef={plusMenu.buttonRef}
      disabled={isCoachPro ? plusOff : talking}
    />
  );

  // Whatever comes over the chat closes the calendar.
  const calendarCovered =
    atStep ||
    !isFocused ||
    menuOpen ||
    plusMenu.open ||
    sheets.anyOpen ||
    talking;
  if (calendarOpen && calendarCovered) setCalendarOpen(false);
  // Drawn over the chat, never in it: only when scrolled back, in an older
  // stretch, or as what the calendar hangs from.
  const scrolledBack = awayFromEnd || past !== null;
  const dayPill = (scrolledBack || calendarOpen) && !atStep;
  const closeCalendar = (how: "back" | "day" = "back") => {
    setCalendarOpen(false);
    calendarClosed.current = how;
  };
  // Once drawn, so it is read with the day the chat went to. At the newest
  // messages that day is gone, and the menu button takes its place.
  useEffect(() => {
    const how = calendarClosed.current;
    if (calendarOpen || !how) return;
    calendarClosed.current = null;
    const to = how === "day" ? dayPillRef : calendarOpener.current;
    focusForScreenReader(to?.current ? to : menuButtonRef);
  }, [calendarOpen]);
  const openCalendar = (button: React.RefObject<ViewInstance | null>) => {
    calendarOpener.current = button;
    // The step waits docked, as when the Coach is asked something.
    if (atStep) setCookStepOpen(false);
    // The calendar takes the focus, not what steps aside for it.
    setDockFocus(false);
    if (plusMenu.open) plusMenu.close({ picked: true });
    dropStep();
    Keyboard.dismiss();
    setCalendarOpen(true);
  };
  const openSearch = (button: React.RefObject<ViewInstance | null>) => {
    // The words stay, to look at the results again.
    dropStep();
    // Else what is typed next goes to the message box behind it.
    Keyboard.dismiss();
    search.setAt(null);
    if (plusMenu.open) plusMenu.close({ picked: true });
    sheets.openSearch(button);
  };
  const goToMessage = async (messageId: number): Promise<PastOutcome> => {
    const outcome = await openPast({ around: messageId });
    if (outcome !== "opened") return outcome;
    jumped.current = true;
    // Else a search that goes to the same message leaves its outline behind.
    setOpenedId(null);
    // As for the calendar: the step waits docked, without the focus.
    if (atStep) setCookStepOpen(false);
    setDockFocus(false);
    sheets.closeSearch({ picked: true });
    return outcome;
  };
  const sayNotOpened = (outcome: PastOutcome) => {
    if (outcome === "failed")
      toast.error("That didn't open. Check your connection and try again.");
    else if (outcome === "nothing")
      toast.error("That message isn't there any more.");
  };
  const goToResult = async (messageId: number): Promise<PastOutcome> => {
    const outcome = await goToMessage(messageId);
    if (outcome === "opened") search.setAt(messageId);
    return outcome;
  };
  // Opened on a message from another screen ("What was sent to AI").
  const askedFor: unknown = route.params?.messageId;
  const openAsked = useEffectEvent(async (messageId: number) => {
    dropStep();
    const outcome = await goToMessage(messageId);
    if (outcome === "opened") {
      search.end();
      setCalendarOpen(false);
      setMenuOpen(false);
      setOpenedId(messageId);
    }
    sayNotOpened(outcome);
  });
  useEffect(() => {
    if (askedFor === undefined) return;
    // Once: coming back to the chat later must not go there again.
    navigation.setParams({ messageId: undefined });
    // A link can put anything here.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- it sets state only once the messages have been read
    if (typeof askedFor === "number" && askedFor > 0) void openAsked(askedFor);
  }, [askedFor, navigation]);

  // Opened with a question to ask (the weekly report's "Ask Coach about this
  // week"). It waits for a reply or a call under way.
  const handedOn: unknown = route.params?.initialMessage;
  const askHandedOn = useEffectEvent(async (text: string) => {
    setMenuOpen(false);
    if (await send(text)) return;
    setInputText((prev) => (prev.trim() ? prev : text));
  });
  useEffect(() => {
    if (handedOn === undefined || composerBusy) return;
    navigation.setParams({ initialMessage: undefined });
    // Only typed as a string: nothing checks it on the way here.
    if (typeof handedOn === "string" && handedOn.trim())
      // eslint-disable-next-line react-hooks/set-state-in-effect -- consumes a one-shot navigation param, cleared above
      void askHandedOn(handedOn);
  }, [handedOn, composerBusy, navigation]);

  // Opened for one of the Coach's conversations ("See the full reply in
  // Coach"). They are all in this chat by date; the reply was made elsewhere,
  // so this phone's copy may not have it yet.
  const wanted = route.params?.selectedConversationId;
  const showChat = useEffectEvent(() => {
    // As for a jump: the step waits docked, without the focus.
    if (atStep) setCookStepOpen(false);
    setDockFocus(false);
    showNewest();
    void readChat();
  });
  const onWanted = useEffectEvent((id: number) => {
    setMenuOpen(false);
    // 0: from a cooking timer that rang (cook-timer-rings.ts). After a cold
    // start its recipe has still to be read from the phone.
    if (id === 0 && userId) {
      // A sheet stays above every screen, so it goes first.
      sheets.closeAny();
      void initChatCook(userId).then(() => {
        if (getChatCook()) setCookStepOpen(true);
        else showChat();
      });
      return;
    }
    showChat();
  });
  useEffect(() => {
    if (wanted === undefined) return;
    navigation.setParams({ selectedConversationId: undefined });
    // eslint-disable-next-line react-hooks/set-state-in-effect -- consumes a one-shot navigation param, cleared above
    onWanted(wanted);
  }, [wanted, navigation]);

  const stepResult = async (way: "older" | "newer") => {
    if (stepping) return;
    const ended = stepsDropped.current;
    setStepping(true);
    const next = await search.neighbour(way);
    const outcome =
      next === null || stepsDropped.current !== ended
        ? "left"
        : next === "failed"
          ? next
          : await goToResult(next);
    setStepping(false);
    sayNotOpened(outcome);
  };
  const goToDay = async (day: string): Promise<PastOutcome> => {
    // Today is the newest messages themselves, with what is live in them.
    if (day === today) {
      if (past) closePast();
      else {
        listRef.current?.scrollToEnd(!reducedMotion);
        // Now, not when the scroll gets there: closing reads the day aloud.
        setAwayFromEnd(false);
      }
      endSearch();
      closeCalendar("day");
      AccessibilityInfo.announceForAccessibilityWithOptions("Back to today", {
        queue: true,
      });
      return "opened";
    }
    const outcome = await openPast({ from: day });
    if (outcome === "opened") {
      endSearch();
      closeCalendar("day");
    }
    return outcome;
  };
  const onFieldFocusChange = useCallback((focused: boolean) => {
    if (focused) setCalendarOpen(false);
  }, []);

  // Hold the mic to talk (Phase 3): the words show live, letting go sends.
  // Nothing is read aloud into it.
  const micOn = talk.mode !== "off" || voice.active;

  // Read aloud under a reply: the phone's own voice, so Free has it too. It
  // stops for the mic, a new question, a cooking step opening over it, and
  // when the chat is left.
  const { speak, stop: stopReading, speakingMessageId } = useTTS();
  const readAloudOff = micOn || !isFocused || atStep;
  // Its own reading only, not a timer being called out: the phone has one voice.
  const stopOwnReading = useEffectEvent(() => {
    if (speakingMessageId !== null) stopReading();
  });
  useEffect(() => {
    if (readAloudOff || sending) stopOwnReading();
  }, [readAloudOff, sending]);
  const onSpeak = useCallback(
    (id: number, words: string) => {
      speak(id, words);
    },
    [speak],
  );

  // Try again, under the newest reply only.
  const question = useMemo(
    () => retryQuestion(rows, conversationId),
    [rows, conversationId],
  );
  const canRetry =
    question !== null &&
    question.messageId !== unsureQuestion &&
    past === null &&
    !composerBusy &&
    !photoUnderWay;
  const retry = () => {
    if (!question) return;
    const { messageId, content, replyId } = question;
    setReplaced({ from: messageId, to: replyId });
    void sendAgain({
      messageId,
      content,
      cardGoes: (blocksByMessage.get(replyId) ?? NO_BLOCKS).some(
        (b) => b.type === "write_card" && b.cardId === liveCardId,
      ),
    }).then((sent) => {
      // The button and its reply just went from under a screen reader.
      if (sent) AccessibilityInfo.announceForAccessibility("Asking again");
    });
  };
  const retryRef = useRef(retry);
  useEffect(() => {
    retryRef.current = retry;
  });
  const onRetry = useCallback(() => retryRef.current(), []);

  // Only the list draws the notices: everything else reads the plain rows.
  const pastStretch = useMemo(
    () =>
      past && {
        rows: pastRows,
        hasOlder: past.hasOlder,
        hasNewer: past.hasNewer,
      },
    [past, pastRows],
  );
  const { rows: listRows, dueInPast } = useAiNoticeRows({
    rows,
    loaded: timeline.data !== undefined,
    hasOlder: hasNextPage,
    sending: sentText !== null,
    visible:
      isFocused &&
      !atStep &&
      !showUpgrade &&
      !voice.noticeOpen &&
      !menuOpen &&
      !plusMenu.open &&
      !calendarOpen &&
      !sheets.anyOpen,
    quiet: micOn,
    everyMs: aiNoticeEveryMs(user?.under18),
    now: labelDay,
    tz,
    past: pastStretch,
  });
  const startIndex = past ? pastStartIndex(listRows, past.anchor) : 0;
  // The day at the top, unless it is today's end that is on screen.
  const pillDay = past ? (topDay ?? listRows[startIndex]?.day) : topDay;

  // A tap at the step keeps listening for the words, on the phone only, until
  // the next tap. A screen reader would talk into it, so there a tap asks the
  // Coach as elsewhere.
  const speaking = useSpeaking();
  const spoken = useSpokenWords({
    allowed: cook !== null && isFocused && !screenReaderEnabled,
    paused:
      // Docked, as after a question: it goes on once the step is back.
      !cookOpen ||
      speaking ||
      micOn ||
      composerBusy ||
      // Typed words turn the mic into Send: nothing would show it is on.
      inputText.trim().length > 0 ||
      photoUnderWay ||
      showUpgrade ||
      voice.noticeOpen ||
      menuOpen ||
      plusMenu.open ||
      sheets.anyOpen,
    words: ["next", "back", "repeat"],
    onPhrase: (said) => {
      const word = cookWord(said);
      if (word) obeyCookWord(word);
    },
    onStopped: (why) => {
      if (why === "not-downloaded") return offerSpeechFiles(toast);
      toast.error(
        why === "not-allowed"
          ? "Allow the microphone in Settings to say “next” and “repeat”."
          : "Listening stopped. You can hold the mic and say “next”.",
      );
    },
  });
  const listening = atStep && spoken.on;
  const canListen = atStep && spoken.available && !screenReaderEnabled;
  const micButton = (
    <HoldToTalkMic
      talk={talk}
      disabled={micDisabled}
      listen={
        canListen
          ? { on: listening, toggle: listening ? spoken.stop : spoken.start }
          : undefined
      }
    />
  );

  const newestList = useGroceryLists().data?.[0]?.id;
  const openView = useCallback(
    (view: ComposedView, opener: React.RefObject<ViewInstance | null>) => {
      if (view === "today") openDay(opener);
      else if (view === "week") openWeek(opener);
      else if (view === "pantry") navigation.navigate("Pantry");
      else if (newestList !== undefined) openGrocery(newestList, opener);
      // None yet, or not read: that screen says so, and makes the first.
      else navigation.navigate("GroceryLists");
    },
    [openDay, openWeek, openGrocery, newestList, navigation],
  );
  const cardOpens = useMemo(
    () => ({
      view: openView,
      day: (date: string, opener: React.RefObject<ViewInstance | null>) =>
        openDay(opener, date),
    }),
    [openView, openDay],
  );
  const openArea = (area: DrawerArea) => {
    setMenuOpen(false);
    const t = area.target;
    if (t.kind === "view") {
      if (t.view === "search") openSearch(menuButtonRef);
      else if (t.view === "calendar") openCalendar(menuButtonRef);
      else if (t.view === "day") openView("today", menuButtonRef);
      else if (t.view === "week") openView("week", menuButtonRef);
      else openView("groceries", menuButtonRef);
    } else if (t.kind === "chat") {
      // Library screens open inside the Coach, so back returns to the chat.
      if (t.screen === "RecipeBrowser")
        navigation.navigate("RecipeBrowser", {});
      else navigation.navigate(t.screen);
    } else if (t.kind === "root") {
      navigation.navigate(t.screen);
    } else if (t.tab === "HomeTab") {
      navigation.navigate("HomeTab");
    } else {
      // The tab's first page underneath, so there is a way back, and a page
      // already open there is returned to, not opened twice.
      const how = { initial: false, pop: true };
      if (t.tab === "MealPlanTab")
        navigation.navigate("MealPlanTab", { screen: t.screen, ...how });
      else navigation.navigate("ProfileTab", { screen: t.screen, ...how });
    }
  };

  // The scan menu, or the words being said, lie over the chat.
  const bodyCovered = plusMenu.open || talking;
  const replyInFlight = sentText !== null;
  // Words that weren't sent stay where they were said: above what was saved
  // since, or at the end.
  const { passed, waiting } = useMemo(
    () => placeUnsent(unsent, rows),
    [unsent, rows],
  );
  const passedBusy = passed.size > 0 && composerBusy;
  const unsentRef = useRef({ retryUnsent, editUnsent });
  useEffect(() => {
    unsentRef.current = { retryUnsent, editUnsent };
  });
  const onRetryUnsent = useCallback(
    (id: string) => void unsentRef.current.retryUnsent(id),
    [],
  );
  const onEditUnsent = useCallback(
    (id: string) => unsentRef.current.editUnsent(id),
    [],
  );
  // An older reply's menu grows down from where it was held. A message sent
  // follows the end again, whether or not the menu is still open.
  const [olderMenuOpen, setOlderMenuOpen] = useState(false);
  if (olderMenuOpen && replyInFlight) setOlderMenuOpen(false);
  // The same for a card, from the press that opens or closes a part of it: a
  // card left open would hold the chat for good. Any new exchange lets go.
  const [held, setHeld] = useState<{
    reply: number | null;
    list: string;
    inCall: boolean;
  } | null>(null);
  const inCall = voice.active;
  if (
    held &&
    (replyInFlight ||
      held.reply !== liveReplyId ||
      // Another day, or back to today.
      held.list !== listKey ||
      (inCall && !held.inCall))
  )
    setHeld(null);
  const letGo = useCallback(() => setHeld(null), []);
  const onCardPress = useCallback(
    (heading: ViewInstance, part: ViewInstance) => {
      if (replyInFlight) return;
      setHeld({ reply: liveReplyId, list: listKey, inCall });
      listRef.current?.keepInView(heading, part);
    },
    [inCall, listKey, liveReplyId, replyInFlight],
  );
  // Drawn big. It shrinks as a message is sent, while the chat moves anyway,
  // and stays small above a question that got no answer.
  const askedSince = replyInFlight || waiting.length > 0;
  const newestReplyId = useMemo(
    () => (askedSince ? null : closingReplyId(rows)),
    [askedSince, rows],
  );
  const openScanner = () => {
    // Coach Pro's, like the scan menu: a card can outlive the plan.
    if (!isCoachPro) setShowUpgrade(true);
    // The call is the turn, as for the scan menu.
    else if (voice.active) toast.info("End the voice call to scan");
    else if (turnBusy) toast.info(SCAN_BUSY_MESSAGE);
    // The camera opening would end the mic, and the words with it.
    else if (talk.mode !== "off") toast.info(SCAN_MIC_MESSAGE);
    else void sendFrom("scan");
  };
  const openScannerRef = useRef(openScanner);
  useEffect(() => {
    openScannerRef.current = openScanner;
  });
  const onCardAction = useCallback(
    (action: Record<string, unknown>) => {
      const recipe = cookRequest(action);
      if (!recipe) {
        return runCoachBlockAction(action, navigation, {
          openScanner: () => openScannerRef.current(),
        });
      }
      startCooking(recipe);
    },
    [navigation],
  );
  const sendRef = useRef(send);
  useEffect(() => {
    sendRef.current = send;
  });
  // Kept here, not in the row: the list unmounts rows it scrolls past.
  const [usedKeys, setUsedKeys] = useState<ReadonlySet<string>>(new Set());
  const onQuickReply = useCallback(
    async (message: string, blockKey: string): Promise<boolean> => {
      // Marked used only once it sent: a tap that could not send stays.
      const sent = await sendRef.current(message);
      if (sent) setUsedKeys((prev) => new Set(prev).add(blockKey));
      return sent;
    },
    [],
  );

  // The recipe search cards. Not during a voice call: the call is the turn.
  const finderPaused = voice.active;
  const { finder, adjustChoices } = useCoachHomeFinder({
    send: async (action, label) =>
      !finderPaused && (await sendFinderAction(action, label)),
    onUpgrade: () => setShowUpgrade(true),
  });

  const newestMade =
    liveReplyId === null ? undefined : recipesByMessage.get(liveReplyId);
  const {
    savedIds,
    savingIds,
    favouriteIds,
    onSave: onSaveRecipe,
    onFavourite: onFavouriteRecipe,
    onOpen: onOpenRecipe,
  } = useCoachHomeRecipes({
    loaded: timeline.data !== undefined,
    newestReplyId: liveReplyId,
    newestRecipe: newestMade
      ? {
          title: newestMade.recipe.title,
          allergenWarning: newestMade.allergenWarning,
        }
      : null,
  });

  const openedHere =
    past && "around" in past.anchor && past.anchor.around === openedId;
  const foundId = search.at ?? (openedHere ? openedId : null);
  const found = search.results.find((r) => r.messageId === foundId);
  const foundCount = search.place
    ? placeWords(search.place.index, search.results.length, search.hasMore)
    : null;
  const foundLine = found ? resultView(found).line : "Found";
  const foundLabel = foundCount ? spokenLine(foundLine, foundCount) : foundLine;
  const drawMessage = useCallback(
    (row: { message: TimelineMessage }) => {
      const m = row.message;
      if (m.role === "user") {
        return <YourWords text={m.content} />;
      }
      if (m.role !== "assistant") return null;
      const blocks = drawnBlocks.get(m.id) ?? NO_BLOCKS;
      const raw = rawBlocks(m);
      const text = replyText(m.content, blocks);
      const made = recipesByMessage.get(m.id);
      const savedId = savedIds.get(m.id) ?? made?.savedRecipeId ?? null;
      const remembered = rememberedNotes(blocks);
      return (
        <CoachHomeReply
          message={m}
          text={text.bubble}
          blocks={blocks}
          live={m.id === liveReplyId}
          newest={m.id === newestReplyId}
          recipeKept={savedId !== null || savingIds.has(m.id)}
          onSpeak={readAloudOff ? undefined : onSpeak}
          isSpeaking={speakingMessageId === m.id}
          onRetry={canRetry ? onRetry : undefined}
          onOlderMenu={setOlderMenuOpen}
        >
          <CoachCardHost
            messageId={m.id}
            blocks={blocks}
            places={
              raw && raw.length !== blocks.length
                ? storedPlaces(raw)
                : undefined
            }
            content={text.card}
            live={m.id === liveReplyId}
            liveCardId={liveCardId}
            replyInFlight={replyInFlight}
            usedKeys={usedKeys}
            onAction={onCardAction}
            onQuickReply={onQuickReply}
            cardEdits={cardEdits}
            onWriteCardEdit={onWriteCardEdit}
            finder={finder}
            finderPaused={finderPaused}
            adjustChoices={adjustChoices}
            askText={askTexts.get(m.id) ?? null}
            saidOn={dayKey(m.createdAt, tz)}
            landing={m.id === landedId}
          />
          {remembered ? <MemoryRefsTag ids={remembered} /> : null}
          {made ? (
            <CoachGeneratedRecipe
              messageId={m.id}
              conversationId={m.conversationId}
              made={made}
              live={m.id === liveReplyId}
              savedId={savedId}
              saving={savingIds.has(m.id)}
              favourited={savedId !== null && favouriteIds.has(savedId)}
              onSave={onSaveRecipe}
              onFavourite={onFavouriteRecipe}
              onOpen={onOpenRecipe}
            />
          ) : null}
        </CoachHomeReply>
      );
    },
    [
      drawnBlocks,
      liveReplyId,
      newestReplyId,
      liveCardId,
      replyInFlight,
      usedKeys,
      onCardAction,
      onQuickReply,
      cardEdits,
      onWriteCardEdit,
      finder,
      finderPaused,
      adjustChoices,
      askTexts,
      recipesByMessage,
      savedIds,
      savingIds,
      favouriteIds,
      onSaveRecipe,
      onFavouriteRecipe,
      onOpenRecipe,
      readAloudOff,
      onSpeak,
      speakingMessageId,
      canRetry,
      onRetry,
      tz,
      landedId,
    ],
  );
  const renderMessage = useCallback(
    (row: { message: TimelineMessage }) => {
      const drawn = drawMessage(row);
      // Around every message: one that came and went with the outline would
      // draw the message's cards anew, and close those the user opened.
      return drawn ? (
        <View>
          {passed.get(row.message.id)?.map((u) => (
            <UnsentWords
              key={u.id}
              id={u.id}
              text={u.text}
              reason={u.reason}
              canRetry={u.canRetry}
              busy={passedBusy}
              onRetry={onRetryUnsent}
              onEdit={onEditUnsent}
            />
          ))}
          <View>
            {row.message.id === foundId ? (
              <FoundMark label={foundLabel} claimFocus={claimFocus} />
            ) : null}
            {drawn}
          </View>
        </View>
      ) : null;
    },
    [
      drawMessage,
      foundId,
      foundLabel,
      claimFocus,
      passed,
      passedBusy,
      onRetryUnsent,
      onEditUnsent,
    ],
  );
  // The list redraws a row only when its data or this changes.
  const rowContext = useMemo(
    () => ({
      foundId,
      foundLabel,
      liveReplyId,
      newestReplyId,
      liveCardId,
      replyInFlight,
      usedKeys,
      drawnBlocks,
      cardEdits,
      finder,
      finderPaused,
      askTexts,
      recipesByMessage,
      savedIds,
      savingIds,
      favouriteIds,
      dayLines,
      readAloudOff,
      speakingMessageId,
      canRetry,
      passed,
      passedBusy,
    }),
    [
      foundId,
      foundLabel,
      liveReplyId,
      newestReplyId,
      liveCardId,
      replyInFlight,
      usedKeys,
      drawnBlocks,
      cardEdits,
      finder,
      finderPaused,
      askTexts,
      recipesByMessage,
      savedIds,
      savingIds,
      favouriteIds,
      dayLines,
      readAloudOff,
      speakingMessageId,
      canRetry,
      passed,
      passedBusy,
    ],
  );

  // The exchange in flight: the question at once, then the streaming reply,
  // held until the saved copy arrives in the timeline.
  // Words that weren't sent before it stay above it.
  const liveFooter =
    sentText === null && waiting.length === 0 ? null : (
      <>
        {waiting.map((u) => (
          <UnsentWords
            key={u.id}
            id={u.id}
            text={u.text}
            reason={u.reason}
            canRetry={u.canRetry}
            busy={composerBusy}
            onRetry={onRetryUnsent}
            onEdit={onEditUnsent}
          />
        ))}
        {sentText === null ? null : (
          <CoachLiveExchange
            sentText={sentText}
            questionSaved={questionSaved}
            photoKind={photoKind}
            isStreaming={isStreaming}
            textStore={textStore}
            pendingReply={pendingReply}
            lifting={lift !== null}
            wordsRef={messageRef}
          />
        )}
      </>
    );

  const limitBanner = atDailyLimit ? (
    <View style={styles.limit} accessibilityLiveRegion="assertive">
      <KitText variant="secondary">
        {"You’ve reached today’s Coach limit."}
      </KitText>
      {isCoachPro ? null : (
        <Button
          variant="secondary"
          size="compact"
          onPress={() => setShowUpgrade(true)}
        >
          Upgrade to Coach Pro
        </Button>
      )}
    </View>
  ) : null;

  // The day the chat is at, or null at its newest messages.
  const shownDate = awayFromEnd || past ? (pillDay ?? null) : null;
  const shownDay = shownDate ? dayLabel(shownDate, labelDay, tz) : "Today";
  const dayMotion = dropTransitions(reducedMotion);
  const header = (
    <View style={[styles.header, { paddingTop: insets.top + Spacing.xs }]}>
      <HeaderButton
        ref={menuButtonRef}
        icon="menu"
        // The menu says where: its You row carries the same dot.
        label={newRecipe ? "Menu, new recipe" : "Menu"}
        dot={newRecipe ? "menu-dot" : undefined}
        expanded={menuOpen}
        onPress={() => setMenuOpen(true)}
      />
      <CaloriesLeft onOpen={sheets.openDay} disabled={talking} />
    </View>
  );

  return (
    <View ref={screenRef} collapsable={false} style={styles.root}>
      {/* Behind the page, which steps aside for it. */}
      <CoachDrawer
        open={menuOpen}
        onClose={closeMenu}
        onSelect={openArea}
        progress={menuPage.progress}
        drag={menuPage.drag}
        // Not behind a view it just opened.
        returnFocusRef={
          sheets.searchOpen
            ? searchFieldRef
            : calendarOpen
              ? calendarTitleRef
              : sheets.anyOpen
                ? undefined
                : menuButtonRef
        }
      />
      <Animated.View
        testID="coach-page"
        style={[
          styles.root,
          styles.page,
          { backgroundColor: theme.backgroundRoot },
          menuPage.pageStyle,
        ]}
      >
        {/* TalkBack has no accessibilityViewIsModal: hide the chat itself
          while the menu, the day or the week is open so focus stays there. */}
        <View
          style={styles.root}
          accessibilityElementsHidden={menuOpen || sheets.anyOpen}
          importantForAccessibility={
            menuOpen || sheets.anyOpen ? "no-hide-descendants" : "auto"
          }
        >
          <CoachChatBase
            containerStyle={{ backgroundColor: theme.backgroundRoot }}
            header={header}
            inputBar={
              <MessageLine
                value={inputText}
                onChangeText={setInputText}
                onSend={() => {
                  beginLift(inputText);
                  void send().then((sent) => {
                    if (!sent) endLift();
                  });
                }}
                wordsRef={wordsRef}
                // The call is the turn while it runs: its answers come in
                // through the same send.
                busy={composerBusy}
                button={lineButton({
                  text: inputText,
                  // Typed words can go while the step listens.
                  talking:
                    talk.mode !== "off" || (listening && !inputText.trim()),
                  micAvailable: true,
                })}
                leaving={lift !== null}
                placeholder={
                  listening
                    ? "Say “next” or “repeat”"
                    : atStep
                      ? "Ask about this step"
                      : "Say or type anything"
                }
                onFocusChange={onFieldFocusChange}
                scan={scanButton}
                mic={micButton}
                bloom={<TalkBloom on={talking} level={talk.level} />}
              />
            }
            streamingError={error}
            inlineBanner={
              <>
                {limitBanner}
                {cook ? (
                  <CoachCookAlarm
                    cook={cook}
                    focused={isFocused}
                    quiet={micOn}
                  />
                ) : null}
                {cook && !cookOpen ? (
                  <CoachCookDock
                    cook={cook}
                    onOpen={() => setCookStepOpen(true)}
                    takeFocus={dockFocus}
                    disabled={talking}
                  />
                ) : null}
              </>
            }
            inputBarStyle={{
              paddingHorizontal: Spacing.lg,
              paddingTop: Spacing.sm,
              paddingBottom: insets.bottom + Spacing.sm,
              backgroundColor: theme.backgroundRoot,
            }}
          >
            <View style={styles.root}>
              {/* The step covers this, not the call bar under it. */}
              <View
                style={styles.root}
                accessibilityElementsHidden={bodyCovered}
                importantForAccessibility={
                  bodyCovered ? "no-hide-descendants" : "auto"
                }
                testID="coach-body"
              >
                {/* Kept mounted under the step, so its place is not lost. */}
                <View
                  ref={chatRef}
                  style={styles.root}
                  accessibilityElementsHidden={atStep || calendarOpen}
                  importantForAccessibility={
                    atStep || calendarOpen ? "no-hide-descendants" : "auto"
                  }
                  testID="coach-chat-area"
                >
                  {body === "error" ? (
                    <View style={styles.empty}>
                      <EmptyState
                        variant="temporary"
                        icon="alert-circle"
                        title="Your chat didn't load"
                        description="Check your connection and try again."
                        actionLabel="Try again"
                        onAction={() => void timeline.refetch()}
                      />
                    </View>
                  ) : body === "empty" ? (
                    <View style={styles.empty}>
                      <KitText variant="title">
                        What are we cooking today?
                      </KitText>
                      <KitText variant="secondary">
                        Snap a meal, ask for a recipe, or plan the week.
                      </KitText>
                      <KitText variant="secondary">{AI_NOTICE_TEXT}</KitText>
                    </View>
                  ) : (
                    <ComposedOpenContext.Provider value={cardOpens}>
                      <OpenWeekContext.Provider value={sheets.openWeek}>
                        <ShopWeekContext.Provider value={shopping}>
                          <CoachGroceryContext.Provider value={groceries}>
                            <CardPressContext.Provider value={onCardPress}>
                              <TimelineList
                                key={listKey}
                                ref={listRef}
                                rows={listRows}
                                renderMessage={renderMessage}
                                extraData={rowContext}
                                dayLines={dayLines}
                                stay={olderMenuOpen || held !== null}
                                footer={past ? null : liveFooter}
                                landedId={past ? null : landedId}
                                onLoadOlder={past ? past.loadOlder : loadOlder}
                                past={
                                  past
                                    ? {
                                        // A day opens at the top, a message with
                                        // what came before it above.
                                        startAt: {
                                          index: startIndex,
                                          // A message taller than the screen opens at its top.
                                          viewPositionFallback: "start",
                                          viewPosition:
                                            "around" in past.anchor ? 0.3 : 0,
                                        },
                                        onLoadNewer: past.loadNewer,
                                        onEnd: onPastEnd,
                                      }
                                    : undefined
                                }
                                onAwayFromEndChange={setAwayFromEnd}
                                onRestAtEnd={letGo}
                                onTopDayChange={setTopDay}
                              />
                            </CardPressContext.Provider>
                          </CoachGroceryContext.Provider>
                        </ShopWeekContext.Provider>
                      </OpenWeekContext.Provider>
                    </ComposedOpenContext.Provider>
                  )}
                  {past ? (
                    <PastPageStatus
                      end={past.older}
                      which="Earlier"
                      onRetry={past.loadOlder}
                      // Under the day, which is always there with these.
                      style={styles.olderStatus}
                    />
                  ) : null}
                  {past ? (
                    // No padding on this one: "100%" leaves it out.
                    <View>
                      {/* Loading, over the list: in the row it would move the
                        list at every page. */}
                      {past.newer === "loading" ? (
                        <PastPageStatus
                          end="loading"
                          which="Later"
                          onRetry={past.loadNewer}
                          style={styles.newerLoading}
                        />
                      ) : null}
                      <View style={styles.backRow}>
                        {past.newer === "failed" ? (
                          <PastPageStatus
                            end="failed"
                            which="Later"
                            onRetry={past.loadNewer}
                          />
                        ) : null}
                        {dueInPast ? <AiNotice /> : null}
                        <Pressable
                          onPress={() => {
                            closePast();
                            endSearch();
                            AccessibilityInfo.announceForAccessibility(
                              "Back to today",
                            );
                          }}
                          accessibilityRole="button"
                          accessibilityLabel="Back to today"
                          style={[
                            styles.back,
                            {
                              backgroundColor: theme.surface,
                              borderColor: theme.border,
                            },
                          ]}
                        >
                          <Feather
                            name="chevron-down"
                            size={16}
                            color={theme.text}
                            accessible={false}
                            importantForAccessibility="no-hide-descendants"
                          />
                          <ThemedText
                            type="small"
                            maxScale={MAX_FONT_SCALE_CONSTRAINED}
                            style={styles.dayText}
                          >
                            Back to today
                          </ThemedText>
                        </Pressable>
                      </View>
                    </View>
                  ) : awayFromEnd ? (
                    <Pressable
                      onPress={() => {
                        letGo();
                        listRef.current?.scrollToEnd();
                      }}
                      accessibilityRole="button"
                      accessibilityLabel="Latest"
                      accessibilityHint="Goes to the newest message"
                      style={[
                        styles.toNow,
                        Shadows.medium,
                        { backgroundColor: theme.surface },
                      ]}
                    >
                      <Feather
                        name="chevron-down"
                        size={16}
                        color={theme.text}
                        accessible={false}
                        importantForAccessibility="no-hide-descendants"
                      />
                      <ThemedText
                        type="small"
                        maxScale={MAX_FONT_SCALE_CONSTRAINED}
                        style={styles.dayText}
                      >
                        Latest
                      </ThemedText>
                    </Pressable>
                  ) : null}
                  {search.at !== null ? (
                    <CoachSearchBar
                      typed={search.typed.trim()}
                      count={foundCount}
                      newer={search.place?.newer ?? false}
                      older={search.place?.older ?? false}
                      busy={stepping}
                      onStep={(way) => void stepResult(way)}
                      onEnd={endSearch}
                    />
                  ) : null}
                  {/* In here, so an open step or calendar covers it. Lower than
                    the calendar by the difference in their corners, or this
                    one's would show past it. */}
                  <SavedToNotebookPopup
                    saves={saves}
                    onUndo={undoSaves}
                    top={
                      (dayPill ? DAY_ROOM : Spacing.xs) +
                      BorderRadius.card -
                      BorderRadius.sm
                    }
                  />
                </View>
                {calendarOpen ? (
                  <CoachCalendar
                    titleRef={calendarTitleRef}
                    top={DAY_ROOM}
                    startDay={shownDate === today ? null : shownDate}
                    today={today}
                    tz={tz}
                    active={!showUpgrade && !voice.noticeOpen}
                    onGo={goToDay}
                    onCancel={cancelJump}
                    onOpenLog={(day) => {
                      setCalendarOpen(false);
                      sheets.openDay(
                        calendarOpener.current ?? menuButtonRef,
                        day,
                      );
                    }}
                    onClose={() => closeCalendar()}
                  />
                ) : null}
                {dayPill ? (
                  <Animated.View
                    entering={dayMotion.entering}
                    exiting={dayMotion.exiting}
                    style={styles.dayRow}
                    pointerEvents="box-none"
                  >
                    <Pressable
                      ref={dayPillRef}
                      onPress={() =>
                        calendarOpen
                          ? closeCalendar()
                          : openCalendar(dayPillRef)
                      }
                      disabled={talking}
                      accessibilityRole="button"
                      accessibilityLabel={shownDay}
                      accessibilityHint={
                        calendarOpen
                          ? "Closes the calendar"
                          : "Opens the calendar"
                      }
                      accessibilityState={{
                        expanded: calendarOpen,
                        disabled: talking,
                      }}
                      style={styles.dayButton}
                      testID="coach-day"
                    >
                      <View
                        style={[
                          styles.dayPill,
                          Shadows.medium,
                          { backgroundColor: theme.surface },
                        ]}
                      >
                        <ThemedText
                          type="small"
                          maxScale={MAX_FONT_SCALE_CONSTRAINED}
                          style={styles.dayText}
                        >
                          {shownDay}
                        </ThemedText>
                        <Feather
                          name={calendarOpen ? "chevron-up" : "chevron-down"}
                          size={14}
                          color={theme.text}
                          accessible={false}
                          importantForAccessibility="no-hide-descendants"
                        />
                      </View>
                    </Pressable>
                  </Animated.View>
                ) : null}
                {cook && cookOpen ? (
                  <CoachCookPanel
                    cook={cook}
                    onDock={() => {
                      setCookStepOpen(false);
                      setDockFocus(true);
                    }}
                    focused={isFocused}
                    active={
                      isFocused &&
                      !menuOpen &&
                      !plusMenu.open &&
                      !sheets.anyOpen
                    }
                    quiet={micOn}
                    heard={cookHeard}
                  />
                ) : null}
              </View>
              {isCoachPro ? (
                <CoachPlusMenu
                  open={plusMenu.open}
                  items={plusItems}
                  onSelect={(item) => {
                    if (item === "voice-call") {
                      if (talk.mode === "off") voice.begin();
                    } else void sendFrom(item);
                  }}
                  onClose={plusMenu.close}
                />
              ) : null}
              <TalkWords talk={talk} />
              <CoachVoiceCallBar
                status={voice.status}
                minutesLeft={voice.minutesLeft}
                onStop={voice.stop}
                importantForAccessibility={
                  plusMenu.open ? "no-hide-descendants" : "auto"
                }
              />
            </View>
          </CoachChatBase>
        </View>
        {/* On the page, but not in what is hidden with it. */}
        {menuOpen ? (
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={closeMenu}
            accessibilityRole="button"
            accessibilityLabel="Close the menu"
          />
        ) : null}
      </Animated.View>
      <CoachDaySheet
        open={sheets.dayOpen}
        date={sheets.logDay}
        onClosed={sheets.onDayClosed}
      />
      <CoachWeekSheet
        open={sheets.weekOpen}
        onClosed={sheets.onWeekClosed}
        onAdd={sheets.addMeal}
        startAt={sheets.weekDay}
      />
      <CoachGroceryContext.Provider value={groceries}>
        <CoachGrocerySheet
          listId={sheets.groceryListId}
          open={sheets.groceryOpen}
          onClosed={sheets.onGroceryClosed}
          onAllLists={sheets.openAllLists}
        />
      </CoachGroceryContext.Provider>
      {sheets.searchOpen ? (
        <CoachSearch
          fieldRef={searchFieldRef}
          search={search}
          active={isFocused}
          today={today}
          tz={tz}
          userId={userId}
          onOpen={goToResult}
          onCancel={cancelJump}
          onClose={() => {
            endSearch();
            sheets.closeSearch();
          }}
        />
      ) : null}
      {/* Always mounted, as every confirmation host: an open sheet that
          unmounted would never report its dismissal. */}
      <VoiceNoticeModal />
      <UpgradeModal
        visible={showUpgrade}
        onClose={() => setShowUpgrade(false)}
        onUpgrade={clearDailyLimit}
      />
      {lift ? <SendLift key={lift.id} lift={lift} onLanded={endLift} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  // It shrinks from the edge the menu is at.
  page: { transformOrigin: "left center" },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: Spacing.sm,
    paddingBottom: Spacing.xs,
  },
  headerButton: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  dayRow: {
    position: "absolute",
    top: 0,
    left: Spacing.lg,
    right: Spacing.lg,
    alignItems: "center",
  },
  dayButton: { maxWidth: "100%", minHeight: 44, justifyContent: "center" },
  dayPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.xs,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.xs,
    borderRadius: BorderRadius.chip,
  },
  dayText: {
    flexShrink: 1,
    fontFamily: FontFamily.semiBold,
    fontWeight: "600",
  },
  empty: {
    flex: 1,
    justifyContent: "flex-end",
    gap: Spacing.xs,
    paddingHorizontal: Spacing.lg,
    paddingBottom: Spacing.xl,
  },
  limit: {
    alignItems: "center",
    gap: Spacing.xs,
    padding: Spacing.md,
  },
  backRow: {
    alignItems: "center",
    gap: Spacing.sm,
    paddingVertical: Spacing.sm,
  },
  newerLoading: {
    position: "absolute",
    bottom: "100%",
    left: Spacing.lg,
    right: Spacing.lg,
  },
  olderStatus: {
    position: "absolute",
    top: DAY_ROOM,
    left: Spacing.lg,
    right: Spacing.lg,
  },
  back: {
    maxWidth: "100%",
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.xs,
    paddingHorizontal: Spacing.lg,
    borderWidth: 1,
    borderRadius: 28,
  },
  toNow: {
    position: "absolute",
    right: Spacing.lg,
    bottom: Spacing.md,
    minHeight: 44,
    borderRadius: 22,
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.xs,
    paddingHorizontal: Spacing.lg,
  },
});
