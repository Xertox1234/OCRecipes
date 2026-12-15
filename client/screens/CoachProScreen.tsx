import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  View,
  Pressable,
  StyleSheet,
  AppState,
  type ViewInstance,
} from "react-native";
import { GestureDetector } from "react-native-gesture-handler";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withTiming,
} from "react-native-reanimated";
import { useAccessibility } from "@/hooks/useAccessibility";
import { useNotebookSaves } from "@/hooks/useNotebookSaves";
import SavedToNotebookPopup from "@/components/coach/SavedToNotebookPopup";
import {
  useFocusEffect,
  useNavigation,
  useRoute,
  type RouteProp,
} from "@react-navigation/native";
import { useQueryClient } from "@tanstack/react-query";
import { viewCoachConversation } from "@/hooks/useCoachUnreadReplies";
import { useBottomTabBarHeight } from "@react-navigation/bottom-tabs";
import { Feather } from "@expo/vector-icons";
import { useTheme } from "@/hooks/useTheme";
import { useCoachBrief } from "@/hooks/useCoachBrief";
import { usePendingReminders } from "@/hooks/usePendingReminders";
import {
  REFRESH_ON_FOCUS_SETTLE_MS,
  useRefreshOnFocus,
} from "@/hooks/useRefreshOnFocus";
import {
  useChatConversations,
  useCreateConversation,
  useDeleteConversation,
} from "@/hooks/useChat";
import { useNotebookEntries } from "@/hooks/useNotebook";
import { useNotebookNotifications } from "@/hooks/useNotebookNotifications";
import { useCoachWarmUp } from "@/hooks/useCoachWarmUp";
import { usePremiumFeature } from "@/hooks/usePremiumFeatures";
import { ThemedText } from "@/components/ThemedText";
import CoachChat from "@/components/coach/CoachChat";
import { CoachMenu } from "@/components/coach/CoachMenu";
import {
  coachHeaderTitle,
  recentConversations,
} from "@/components/coach/coach-menu-utils";
import { Spacing, FontFamily } from "@/constants/theme";
import { useAcknowledgeReminders } from "@/hooks/useAcknowledgeReminders";
import { useKeyboardVisible } from "@/hooks/useKeyboardVisible";
import { logger } from "@/lib/logger";
import type { CoachChatNavigationProp } from "@/types/navigation";
import type { ChatStackParamList } from "@/navigation/ChatStackNavigator";
import {
  useCoachSheetDrag,
  useCoachSheetTopInset,
} from "@/navigation/CoachSheetFrame";
import {
  getCachedLastBriefSeenDate,
  markBriefSeen,
} from "@/lib/coach-brief-seen";
import {
  briefFormFor,
  localDateString,
  shouldOpenBriefDraft,
} from "@/components/coach/opening-brief-decision";
import type { BriefForm } from "@shared/lib/opening-brief";

export default function CoachProScreen() {
  const { theme } = useTheme();
  // The status bar, plus room for the Coach sheet's grab handle above the
  // header; dragging the header down closes the sheet like the handle does.
  const topInset = useCoachSheetTopInset();
  const headerDrag = useCoachSheetDrag();
  const tabBarHeight = useBottomTabBarHeight();
  // While typing, the input drops the tab-bar padding — the keyboard covers
  // the tab bar then.
  const keyboardVisible = useKeyboardVisible();
  const isCoachPro = usePremiumFeature("coachPro");
  // CoachChat's own catch (handleSend) shows a visible streamingError on a
  // creation failure — opt out so the global net doesn't double it.
  const { mutateAsync: createConversation } = useCreateConversation({
    silentError: true,
  });
  const [conversationId, setConversationId] = useState<number | null>(null);
  // A route named a conversation id that cannot exist (a malformed link:
  // present but not a positive integer — docs/rules/react-native.md). The
  // chat gives way to a not-found notice; the id is never opened.
  const [notFound, setNotFound] = useState(false);
  // A reply (or a photo) is on its way in the open thread. The chat below is
  // one mounted component, so switching threads now would draw that reply in
  // the other thread; the thread controls wait until it is done.
  const [turnBusy, setTurnBusy] = useState(false);
  // The open conversation, once the list has shown it: lets "it left the
  // list" mean "it was deleted", not "the list has not caught up yet".
  const [listedId, setListedId] = useState<number | null>(null);
  // Bottom edge of the header, measured: the save popup hangs just under it
  // (absolute children ignore the container's safe-area padding).
  const [headerBottom, setHeaderBottom] = useState<number | null>(null);
  // The slide-in menu. The Coach stays mounted when the sheet closes, so it
  // also closes whenever this screen loses focus (below).
  const [menuOpen, setMenuOpen] = useState(false);
  const closeMenu = useCallback(() => setMenuOpen(false), []);
  const menuButtonRef = useRef<ViewInstance>(null);
  // Which conversation is on screen, so a reply that finishes while the user
  // is elsewhere is flagged unread (the tab dot and the "Coach replied"
  // toast). FOCUS is the signal: this tab screen stays mounted when its tab
  // loses focus. Re-runs when the open thread changes; the cleanup runs on
  // blur and unmount. Opening a conversation also clears its unread mark.
  const queryClient = useQueryClient();
  const viewedConversationId = notFound ? null : conversationId;
  useFocusEffect(
    useCallback(
      () => viewCoachConversation(queryClient, viewedConversationId),
      [queryClient, viewedConversationId],
    ),
  );
  const {
    data: coachConversations = [],
    isError: conversationsError,
    refetch: refetchConversations,
  } = useChatConversations("coach");
  // This screen is the Coach tab's persistent stack root, so the thread bar
  // below never remounts. Its reachable stale trigger: dismissing the Ask
  // Coach overlay (CoachOverlayContent, hosted by the root-stack
  // `fullScreenModal` CoachChat route — this screen is blurred while it is up)
  // mid-answer invalidates the `["/api/chat/conversations"]` prefix with
  // `refetchType: "none"`, which matches this `{ type: "coach" }` key but only
  // refetches on an observer mount. Pick it up on refocus instead; the hook's
  // settle-margin follow-up covers the refocus landing in the same transition
  // as that dismissal, before the server's post-disconnect write.
  // Visible memory R2: new notebook saves pop up under the Notebook icon.
  // Checked on open, when a reply finishes, and on a later refocus (saves
  // made from the Ask Coach sheet show here).
  // The Notebook is Coach Pro's (owner ruling 2026-11-30): without it there
  // is no Notebook button, no popup, and no look for saves.
  const notebookSaves = useNotebookSaves();
  const { checkForSaves: checkAllSaves, confirm: confirmSaves } = notebookSaves;
  const checkForSaves = useCallback(() => {
    if (isCoachPro) checkAllSaves();
  }, [isCoachPro, checkAllSaves]);
  useEffect(() => {
    checkForSaves();
  }, [checkForSaves]);
  const refetchConversationsOnFocus = useCallback(() => {
    void refetchConversations();
    checkForSaves();
  }, [refetchConversations, checkForSaves]);
  // settleMs: the refocus usually lands in the same transition as the abort
  // that invalidated this list with `refetchType: "none"` — re-read once the
  // server's post-disconnect write has settled (see the constant's comment).
  useRefreshOnFocus(refetchConversationsOnFocus, {
    settleMs: REFRESH_ON_FOCUS_SETTLE_MS,
  });
  const warmUpHook = useCoachWarmUp(conversationId);
  const navigation = useNavigation<CoachChatNavigationProp>();
  const route = useRoute<RouteProp<ChatStackParamList, "CoachPro">>();
  const { acknowledge, acknowledgeType } = useAcknowledgeReminders();
  // Reminders clear when the user actually sends a message, not on mere
  // screen focus — fire at most once per mount.
  const hasAcknowledgedRef = useRef(false);
  const handleMessageSent = useCallback(() => {
    if (hasAcknowledgedRef.current) return;
    hasAcknowledgedRef.current = true;
    acknowledge().catch((err) => {
      hasAcknowledgedRef.current = false;
      logger.warn("[CoachProScreen] acknowledge failed", err);
    });
  }, [acknowledge]);

  // The popup has no timer (WCAG 2.2.1): the user's next action — sending a
  // message or leaving the screen — keeps the saves (Undo is the way out).
  const handleSend = useCallback(() => {
    confirmSaves();
    handleMessageSent();
  }, [confirmSaves, handleMessageSent]);
  // Leaving also closes the menu (the sheet closing, or a screen opening
  // over the Coach): it must not still be open when the Coach comes back.
  useEffect(
    () =>
      navigation.addListener("blur", () => {
        confirmSaves();
        setMenuOpen(false);
      }),
    [navigation, confirmSaves],
  );

  // The menu's Recent list (pinned first): also where the first load picks
  // the thread to open.
  const threadBarConversations = useMemo(
    () => recentConversations(coachConversations),
    [coachConversations],
  );

  // Set by New (the pencil): the user asked for an empty draft, so the first-load
  // auto-select below must not put a thread back (it re-runs whenever the id
  // returns to null, and the thread list can also arrive after New is tapped).
  // Cleared when a thread is picked or the draft's first message creates one.
  //
  // The opening brief (spec 2026-11-08): on the first visit of the day, or
  // when a reminder lit the tab dot, the screen opens on a fresh draft with
  // the coach's brief instead of the last thread. Decided ONCE, here, from
  // values already in memory — never switched after a later fetch lands. A
  // conversation named by the route always wins.
  const { hasPending: hasPendingReminder } = usePendingReminders();
  // An opening message (Weekly Report's "Ask coach") goes out in a new draft
  // with no brief: the brief would be sent ahead of it and answered instead.
  // Kept for that draft until its first send creates the conversation.
  const [draftWithoutBrief, setDraftWithoutBrief] = useState(
    () => typeof route.params?.initialMessage === "string",
  );
  // The opening message, once taken from the route, until CoachChat has sent
  // it (onInitialMessageSent).
  const [pendingInitialMessage, setPendingInitialMessage] = useState<
    string | null
  >(null);
  const [isNewDraft, setIsNewDraft] = useState(
    () =>
      draftWithoutBrief ||
      shouldOpenBriefDraft({
        hasPendingReminder,
        lastSeen: getCachedLastBriefSeenDate(),
        today: localDateString(new Date()),
        hasExplicitConversation: route.params?.selectedConversationId != null,
      }),
  );
  // Frozen per draft: marking today seen must not swap the brief on screen.
  const [draftForm, setDraftForm] = useState<BriefForm>(() =>
    briefFormFor(
      getCachedLastBriefSeenDate(),
      localDateString(new Date()),
      hasPendingReminder,
    ),
  );
  const startDraft = useCallback(() => {
    if (turnBusy) return;
    setDraftForm(
      briefFormFor(
        getCachedLastBriefSeenDate(),
        localDateString(new Date()),
        hasPendingReminder,
      ),
    );
    setDraftWithoutBrief(false);
    setNotFound(false);
    setIsNewDraft(true);
    setConversationId(null);
  }, [hasPendingReminder, turnBusy]);
  const isDraft = conversationId === null;
  const { brief: fetchedBrief } = useCoachBrief(
    draftForm,
    isDraft && !draftWithoutBrief,
  );
  const brief = draftWithoutBrief ? null : fetchedBrief;
  // The conversation the draft's first send created, and the brief it showed:
  // kept on screen until that conversation's saved copy loads (CoachChat
  // hides it once messages arrive), so the brief never blinks out mid-send.
  const [briefThread, setBriefThread] = useState<{
    id: number;
    brief: NonNullable<typeof brief>;
  } | null>(null);
  const shownBrief = isDraft
    ? brief
    : briefThread?.id === conversationId
      ? briefThread.brief
      : null;
  const onBriefShown = useCallback(() => {
    if (draftForm === "full") markBriefSeen(localDateString(new Date()));
  }, [draftForm]);

  // Adjusted during render (guarded: once an id is set it stops), not in an
  // effect.
  if (!conversationId && !isNewDraft && threadBarConversations.length > 0) {
    setConversationId(threadBarConversations[0].id);
  }

  // The open thread was deleted elsewhere (See all): it was in the list and
  // now is not. Move off it, or the next send posts to a conversation that
  // no longer exists. Same render-phase adjustment as above. The list is the
  // newest 50, so a thread pushed past that by 50 newer ones reads the same
  // way; it is still reachable from See all.
  const openIsListed =
    conversationId !== null &&
    coachConversations.some((c) => c.id === conversationId);
  if (openIsListed && listedId !== conversationId) {
    setListedId(conversationId);
  } else if (
    conversationId !== null &&
    !openIsListed &&
    listedId === conversationId &&
    !conversationsError &&
    !turnBusy
  ) {
    setListedId(null);
    setIsNewDraft(false);
    setConversationId(null);
  }

  // One-shot route params, read and cleared together (navigation param
  // pattern: AllConversationsScreen's pick, Weekly Report's opening message).
  // Mid-reply they wait: this effect runs again when the reply is done.
  const routeSelectedId = route.params?.selectedConversationId;
  // Typed as a string, but a deep link's repeated query key arrives as an
  // array: anything else is dropped.
  const routeInitialMessage: unknown = route.params?.initialMessage;
  useEffect(() => {
    if (routeSelectedId === undefined && routeInitialMessage === undefined) {
      return;
    }
    if (turnBusy) return;
    if (
      routeSelectedId !== undefined &&
      !isConversationIdParam(routeSelectedId)
    ) {
      // Malformed: never opened, and a message that came with it is dropped
      // unsent (the handler-level guard, docs/rules/react-native.md).
      // eslint-disable-next-line react-hooks/set-state-in-effect -- consumes a one-shot navigation param; the state must land together with the navigation.setParams clear
      setNotFound(true);
      setPendingInitialMessage(null);
    } else if (
      typeof routeInitialMessage === "string" &&
      routeInitialMessage.trim().length > 0
    ) {
      // A new draft, set in the same update as the message, so the thread
      // bar's render-phase auto-select cannot open a thread under it.
      setNotFound(false);
      setDraftWithoutBrief(true);
      setIsNewDraft(true);
      setConversationId(null);
      setPendingInitialMessage(routeInitialMessage);
    } else if (routeSelectedId !== undefined) {
      setNotFound(false);
      setDraftWithoutBrief(false);
      setIsNewDraft(false);
      setConversationId(routeSelectedId);
    }
    navigation.setParams({
      selectedConversationId: undefined,
      initialMessage: undefined,
    });
  }, [routeSelectedId, routeInitialMessage, navigation, turnBusy]);
  const handleInitialMessageSent = useCallback(
    () => setPendingInitialMessage(null),
    [],
  );

  const { cancelStaleReminders } = useNotebookNotifications();
  const { data: notebookEntries = [], isLoading: isEntriesLoading } =
    useNotebookEntries({
      status: "active",
    });

  useEffect(() => {
    if (isEntriesLoading) return;
    const activeIds = notebookEntries
      .filter((e) => e.type === "commitment")
      .map((e) => e.id);
    cancelStaleReminders(activeIds).catch((err) =>
      logger.error("Failed to cancel stale reminders", err),
    );

    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active")
        cancelStaleReminders(activeIds).catch((err) =>
          logger.error("Failed to cancel stale reminders", err),
        );
    });
    return () => sub.remove();
  }, [notebookEntries, isEntriesLoading, cancelStaleReminders]);

  // The draft a first send turned into a conversation, so a refusal can put
  // that draft back as it was (with or without its brief).
  const createdFromDraftRef = useRef<{
    id: number;
    withoutBrief: boolean;
  } | null>(null);
  const handleCreateConversation = useCallback(async () => {
    const result = await createConversation({ type: "coach" });
    createdFromDraftRef.current = {
      id: result.id,
      withoutBrief: draftWithoutBrief,
    };
    setBriefThread(brief ? { id: result.id, brief } : null);
    setConversationId(result.id);
    setIsNewDraft(false);
    setDraftWithoutBrief(false);
    return result.id;
  }, [createConversation, brief, draftWithoutBrief]);

  // A first send refused at a limit left its new conversation empty
  // (todo 2026-11-30): delete it, and if it is still open go back to the
  // draft it came from. Back to the draft in this same update — waiting for
  // the delete would let the "open thread left the list" check above open
  // the newest thread instead. The delete retries a server error and, made
  // offline, waits for the connection; one that still fails leaves the
  // empty chat in the list (logged; nothing for the user to act on).
  const { mutate: deleteConversation } = useDeleteConversation({
    retryServerErrors: true,
  });
  // Read when the refusal lands, after a re-read: the user may have opened
  // another thread by then.
  const openIdRef = useRef(conversationId);
  useEffect(() => {
    openIdRef.current = conversationId;
  }, [conversationId]);
  const handleRefusedNewConversation = useCallback(
    (id: number) => {
      deleteConversation(id, {
        onError: (err) =>
          logger.warn("[CoachProScreen] empty chat not deleted", err),
      });
      const draft = createdFromDraftRef.current;
      createdFromDraftRef.current = null;
      if (openIdRef.current !== id) return;
      setBriefThread(null);
      setListedId(null);
      setDraftWithoutBrief(draft?.id === id ? draft.withoutBrief : false);
      setIsNewDraft(true);
      setConversationId(null);
    },
    [deleteConversation],
  );

  // One pulse of the menu button (the Notebook is in the menu) per new batch
  // of saves (reduced motion: a colour change on the button instead).
  const { reducedMotion } = useAccessibility();
  const hasSaves = notebookSaves.saves.length > 0;
  const pulse = useSharedValue(1);
  useEffect(() => {
    if (!hasSaves || reducedMotion) return;
    pulse.set(
      withSequence(
        withTiming(1.15, { duration: 150 }),
        withTiming(1, { duration: 150 }),
      ),
    );
  }, [hasSaves, reducedMotion, pulse]);
  const menuPulseStyle = useAnimatedStyle(() => ({
    transform: [{ scale: pulse.get() }],
  }));

  const headerTitle = coachHeaderTitle({
    isDraft,
    title: coachConversations.find((c) => c.id === conversationId)?.title,
  });

  return (
    <View
      style={[
        styles.container,
        { backgroundColor: theme.backgroundDefault, paddingTop: topInset },
      ]}
    >
      <CoachMenu
        open={menuOpen}
        onClose={closeMenu}
        menuButtonRef={menuButtonRef}
        reducedMotion={reducedMotion}
        bottomInset={tabBarHeight}
        conversations={threadBarConversations}
        selectedId={conversationId}
        turnBusy={turnBusy}
        heldHint={HELD_HINT}
        conversationsError={Boolean(conversationsError)}
        hasPendingReminder={hasPendingReminder}
        onSearch={() => {
          closeMenu();
          navigation.navigate("AllConversations", { focusSearch: true });
        }}
        onNewChat={() => {
          if (turnBusy) return;
          closeMenu();
          startDraft();
        }}
        onNotebook={
          isCoachPro
            ? () => {
                closeMenu();
                navigation.navigate("NotebookScreen");
              }
            : null
        }
        onReminders={() => {
          closeMenu();
          navigation.navigate("CoachReminders");
        }}
        onOpenConversation={(id) => {
          // Same hold as startDraft: no switching threads mid-reply.
          if (turnBusy && id !== conversationId) return;
          closeMenu();
          setNotFound(false);
          setIsNewDraft(false);
          setConversationId(id);
        }}
        onAllConversations={() => {
          closeMenu();
          navigation.navigate("AllConversations");
        }}
        onRetry={() => refetchConversations()}
      >
        {/* The header (Coach sheet plan, slice 2): the menu button, the open
          thread's name small in the middle, and the new-chat pencil. Dragging
          it down closes the sheet like the handle does. */}
        <GestureDetector gesture={headerDrag}>
          <View
            testID="coach-header"
            style={[styles.header, { borderBottomColor: theme.border }]}
            onLayout={(e) => {
              const { y, height } = e.nativeEvent.layout;
              setHeaderBottom(y + height);
            }}
          >
            {/* New notebook saves pulse the menu button: the Notebook is
              inside the menu now. */}
            <Animated.View style={menuPulseStyle}>
              <Pressable
                ref={menuButtonRef}
                onPress={() => setMenuOpen(true)}
                style={({ pressed }) => [
                  styles.roundButton,
                  {
                    borderColor: theme.border,
                    backgroundColor:
                      pressed || (hasSaves && reducedMotion)
                        ? theme.backgroundSecondary
                        : theme.surface,
                  },
                ]}
                accessibilityRole="button"
                accessibilityLabel="Open menu"
                accessibilityState={{ expanded: menuOpen }}
              >
                <MenuGlyph color={theme.text} />
              </Pressable>
            </Animated.View>
            <ThemedText
              numberOfLines={1}
              style={styles.headerTitle}
              accessibilityRole="header"
            >
              {headerTitle}
            </ThemedText>
            <Pressable
              onPress={startDraft}
              style={({ pressed }) => [
                styles.roundButton,
                {
                  borderColor: theme.border,
                  backgroundColor: pressed
                    ? theme.backgroundSecondary
                    : theme.surface,
                },
                turnBusy && { opacity: 0.5 },
              ]}
              accessibilityRole="button"
              accessibilityLabel="Start a new coach conversation"
              accessibilityState={{ disabled: turnBusy }}
              accessibilityHint={turnBusy ? HELD_HINT : undefined}
            >
              <Feather name="edit" size={20} color={theme.text} />
            </Pressable>
          </View>
        </GestureDetector>
        {isCoachPro ? (
          <SavedToNotebookPopup
            saves={notebookSaves.saves}
            onUndo={notebookSaves.undo}
            top={(headerBottom ?? HEADER_FALLBACK_HEIGHT) + 4}
          />
        ) : null}
        {notFound ? (
          <View style={styles.notFound}>
            <ThemedText
              style={[styles.notFoundText, { color: theme.textSecondary }]}
            >
              {"This chat couldn't be found."}
            </ThemedText>
            <Pressable
              onPress={startDraft}
              hitSlop={12}
              style={styles.notFoundButton}
              accessibilityRole="button"
              accessibilityLabel="Start a new chat"
            >
              <ThemedText style={{ color: theme.link }}>
                Start a new chat
              </ThemedText>
            </Pressable>
          </View>
        ) : (
          <CoachChat
            conversationId={conversationId}
            initialMessage={pendingInitialMessage}
            onInitialMessageSent={handleInitialMessageSent}
            onCreateConversation={handleCreateConversation}
            onRefusedNewConversation={handleRefusedNewConversation}
            isCoachPro={isCoachPro}
            warmUpHook={warmUpHook}
            onMessageSent={handleSend}
            // The keyboard wrapper is measured from its parent, which starts
            // below this screen's top space. Same on Android: 15+ draws edge
            // to edge and no longer resizes the window.
            keyboardVerticalOffset={topInset}
            inputBarStyle={{
              // Same side margin as the thread, and a gap above the tab bar
              // so the field never sits on its top edge.
              paddingHorizontal: Spacing.md,
              paddingBottom: keyboardVisible
                ? Spacing.sm
                : tabBarHeight + Spacing.sm,
            }}
            onReminderHandled={handleMessageSent}
            onReplyDone={checkForSaves}
            onTurnBusyChange={setTurnBusy}
            onDismissReminder={(type) => {
              acknowledgeType(type).catch((err) =>
                logger.warn("[CoachProScreen] acknowledgeType failed", err),
              );
            }}
            openingBrief={
              shownBrief
                ? { brief: shownBrief, form: draftForm, onShown: onBriefShown }
                : null
            }
          />
        )}
      </CoachMenu>
    </View>
  );
}

/** The menu button's two lines, the lower one shorter (mockup board C). */
function MenuGlyph({ color }: { color: string }) {
  return (
    <View style={styles.glyph} accessible={false}>
      <View style={[styles.glyphLine, { backgroundColor: color, width: 16 }]} />
      <View style={[styles.glyphLine, { backgroundColor: color, width: 10 }]} />
    </View>
  );
}

/** A conversation id from a route: present ids must be positive integers. */
function isConversationIdParam(id: unknown): id is number {
  return typeof id === "number" && Number.isInteger(id) && id > 0;
}

/** Spoken on a thread control that is held while a reply is on its way. */
const HELD_HINT = "Unavailable while Coach is replying";

/** The header's height (its 44pt buttons plus padding) — used until the
 * header is measured. */
const HEADER_FALLBACK_HEIGHT = 44 + Spacing.md;

const styles = StyleSheet.create({
  container: { flex: 1 },
  // The mockup's header row: 44pt round buttons at each end, the thread's
  // name centred between them, and a hairline the messages pass beneath.
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  roundButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  headerTitle: {
    flex: 1,
    minWidth: 0,
    textAlign: "center",
    fontFamily: FontFamily.semiBold,
  },
  glyph: { width: 16, gap: 5 },
  glyphLine: { height: 2, borderRadius: 1 },
  notFound: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: Spacing.xl,
  },
  notFoundText: { textAlign: "center" },
  notFoundButton: {
    minHeight: 44,
    justifyContent: "center",
    marginTop: Spacing.md,
  },
});
