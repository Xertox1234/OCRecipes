/**
 * Coach v2 home (Phase 2, PR 1): the chat as the app. Shown in place of
 * CoachPro when the `coachV2` switch is on. This first slice is the shell:
 * the header (menu, day pill, search), the stage with the latest exchange,
 * and today's composer. The side menu, timeline and cards follow.
 * Spec: docs/superpowers/specs/2026-12-16-coach-v2-phase2-home-design.md
 */
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  AccessibilityInfo,
  AppState,
  Pressable,
  StyleSheet,
  View,
} from "react-native";
import { Feather } from "@expo/vector-icons";
import { useQueryClient } from "@tanstack/react-query";
import { useIsFocused, useNavigation } from "@react-navigation/native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { CoachChatBase } from "@/components/coach/CoachChatBase";
import {
  HoldToTalkMic,
  VoicePanel,
  useHoldToTalk,
} from "@/components/coach/HoldToTalk";
import { CoachDrawer } from "@/components/coach/CoachDrawer";
import { CoachCardHost } from "@/components/coach/CoachCardHost";
import {
  latestAssistantId,
  liveCard,
  timelineCards,
} from "@/components/coach/card-host-utils";
import { filterValidBlocks } from "@/components/coach/coach-chat-utils";
import type { CoachBlock } from "@shared/schemas/coach-blocks";
import type { WriteCardEdits } from "@shared/schemas/coach-write-cards";
import { runCoachBlockAction } from "@/components/coach/coach-block-actions";
import type { DrawerArea } from "@/components/coach/coach-drawer-utils";
import { ThemedText } from "@/components/ThemedText";
import { KitText, SkeletonCard } from "@/components/kit";
import { EmptyState } from "@/components/EmptyState";
import { useTheme } from "@/hooks/useTheme";
import { usePremiumFeature } from "@/hooks/usePremiumFeatures";
import { useToast } from "@/context/ToastContext";
import { useCoachStream } from "@/hooks/useCoachStream";
import {
  COACH_TIMELINE_KEY,
  useCoachTimeline,
  useMainCoachConversation,
} from "@/hooks/useCoachTimeline";
import { ChatBubble } from "@/components/ChatBubble";
import CoachPlusMenu, {
  CoachPlusButton,
  usePlusMenu,
} from "@/components/coach/CoachPlusMenu";
import { PhotoThinking } from "@/components/coach/PhotoThinking";
import { plusMenuItems } from "@/components/coach/coach-composer-utils";
import type { CoachSendKind } from "@/components/coach/coach-photo-utils";
import { photoThinkingStep } from "@/components/coach/coach-thinking-utils";
import { useCoachPhotoSend } from "@/hooks/useCoachPhotoSend";
import {
  COACH_BARCODE_USER_TEXT,
  COACH_PHOTO_USER_TEXT,
} from "@shared/lib/coach-photo";
import {
  TimelineList,
  type TimelineListHandle,
} from "@/components/coach/TimelineList";
import {
  buildTimelineRows,
  dayLabel,
  liveExchangeSaved,
  newestMessageId,
  timelineBody,
  type TimelinePage,
} from "@/components/coach/timeline-utils";
import { getDeviceTimezone } from "@/lib/timezone";
import type { CoachChatNavigationProp } from "@/types/navigation";
import { BorderRadius, FontFamily, Shadows, Spacing } from "@/constants/theme";

function HeaderButton({
  icon,
  label,
  expanded,
  onPress,
}: {
  icon: "menu" | "search";
  label: string;
  expanded?: boolean;
  onPress: () => void;
}) {
  const { theme } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={expanded === undefined ? undefined : { expanded }}
      style={styles.headerButton}
    >
      <Feather
        name={icon}
        size={22}
        color={theme.text}
        accessible={false}
        importantForAccessibility="no-hide-descendants"
      />
    </Pressable>
  );
}

const NO_BLOCKS: readonly CoachBlock[] = [];
// When to look again for a photo's answer the first refetch missed.
const LATE_REFRESH_MS = [3000, 8000, 15000];

export default function CoachHomeScreen() {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const queryClient = useQueryClient();
  const navigation = useNavigation<CoachChatNavigationProp>();
  const [menuOpen, setMenuOpen] = useState(false);
  const closeMenu = useCallback(() => setMenuOpen(false), []);
  const [inputText, setInputText] = useState("");
  const [sentText, setSentText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The streamed reply, held on screen until the saved copy is fetched.
  const [pendingReply, setPendingReply] = useState<string | null>(null);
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

  const { data: main, refetch: refetchMain } = useMainCoachConversation();
  const conversationId = main?.id ?? null;
  const timeline = useCoachTimeline();
  const tz = getDeviceTimezone();
  // "Now" for the day labels, refreshed when the app comes back, so Today
  // and Yesterday stay right across midnight.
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
  const rows = useMemo(
    () => buildTimelineRows(pages, now, tz),
    [pages, now, tz],
  );
  const listRef = useRef<TimelineListHandle>(null);
  const [awayFromEnd, setAwayFromEnd] = useState(false);
  const [topDay, setTopDay] = useState<string | null>(null);
  const { hasNextPage, isFetchingNextPage, fetchNextPage, isError } = timeline;
  const loadOlder = useCallback(() => {
    // Not after a failed page: the list would ask again on every scroll.
    if (hasNextPage && !isFetchingNextPage && !isError) void fetchNextPage();
  }, [hasNextPage, isFetchingNextPage, isError, fetchNextPage]);
  const body = timelineBody({
    rowCount: rows.length,
    sending: sentText !== null,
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

  // The newest saved message when the question went out; the live exchange
  // is drawn by the screen until something newer reaches the timeline.
  const [idAtSend, setIdAtSend] = useState<number | null>(null);
  const newestId = newestMessageId(pages);

  // The cards saved with each Coach reply, oldest first. A write card stays
  // live until a newer one replaces it; without Coach Pro all are read-only
  // (card-host-utils, as today's Coach).
  const isCoachPro = usePremiumFeature("coachPro");
  const blocksByMessage = useMemo(() => {
    const map = new Map<number, CoachBlock[]>();
    for (const row of rows) {
      if (row.kind !== "message") continue;
      const raw = (
        row.message.metadata as { blocks?: unknown } | null | undefined
      )?.blocks;
      if (!Array.isArray(raw)) continue;
      const valid = filterValidBlocks(raw);
      if (valid.length > 0) map.set(row.message.id, valid);
    }
    return timelineCards(map, isCoachPro);
  }, [rows, isCoachPro]);

  // The newest Coach reply's cards are open and act; so does the live write
  // card wherever it is. Older cards fold to receipts.
  const liveReplyId = useMemo(() => latestAssistantId(rows), [rows]);
  const openCard = useMemo(
    () => liveCard(blocksByMessage, cardEdits),
    [blocksByMessage, cardEdits],
  );
  const liveCardId = openCard?.cardId ?? null;

  const finishReply = (fullText: string) => {
    setPendingReply(fullText);
    void queryClient.invalidateQueries({ queryKey: COACH_TIMELINE_KEY });
    // One announcement for the finished reply instead of a live region
    // that would re-read the text as it streams.
    if (fullText.trim().length > 0) {
      AccessibilityInfo.announceForAccessibility(fullText);
    }
  };

  const { startStream, isStreaming, streamingContent, statusText } =
    useCoachStream({
      onDone: finishReply,
      onError: () => {
        // Give the question back so the user can retry without retyping.
        const lost = sentText;
        if (lost !== null) setInputText((prev) => (prev.trim() ? prev : lost));
        setSentText(null);
        setError("The Coach couldn't answer just now. Try again.");
      },
    });

  // Saved: hand the exchange to the timeline (set during render, so the
  // same frame never draws it twice).
  if (
    sentText !== null &&
    liveExchangeSaved({ newestId, idAtSend, streaming: isStreaming })
  ) {
    setSentText(null);
    setPendingReply(null);
  }

  // Set while a send waits for the main conversation, so a photo or a
  // second send cannot start under it.
  const startingTurn = useRef(false);

  // A photo or a scanned barcode: the same live exchange as a typed
  // message (the user's turn at once, handed to the timeline once saved),
  // with the photo's named steps in place of the stream.
  const [photoKind, setPhotoKind] = useState<CoachSendKind | null>(null);
  const photoAnnounce = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelPhotoAnnounce = () => {
    if (photoAnnounce.current) clearTimeout(photoAnnounce.current);
    photoAnnounce.current = null;
  };
  // Later refreshes for an answer that was not in the first refetch (an
  // upload with no reply, a refetch that failed).
  const refreshTimers = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => {
    const timers = refreshTimers.current;
    return () => {
      if (photoAnnounce.current) clearTimeout(photoAnnounce.current);
      timers.forEach(clearTimeout);
    };
  }, []);
  const refreshSoon = () => {
    for (const ms of LATE_REFRESH_MS) {
      refreshTimers.current.push(
        setTimeout(
          () =>
            void queryClient.invalidateQueries({
              queryKey: COACH_TIMELINE_KEY,
            }),
          ms,
        ),
      );
    }
  };
  const { sendFrom, isSendingPhoto, isPhotoBusy } = useCoachPhotoSend({
    disabled: isStreaming || sentText !== null,
    canStart: () => !startingTurn.current,
    onPickFailure: (message) => toast.error(message),
    openScanner: () => navigation.navigate("CoachBarcodeScan"),
    ensureConversation: async () => {
      const id = conversationId ?? (await refetchMain()).data?.id ?? null;
      if (id === null) {
        setSentText(null);
        setPhotoKind(null);
        cancelPhotoAnnounce();
        setError("Couldn't start the chat. Check your connection.");
      }
      return id;
    },
    onStart: (kind) => {
      setError(null);
      setPhotoKind(kind);
      setIdAtSend(newestId);
      setSentText(
        kind === "barcode" ? COACH_BARCODE_USER_TEXT : COACH_PHOTO_USER_TEXT,
      );
      listRef.current?.scrollToEnd();
      // Delayed so it is not lost under the camera or picker closing.
      cancelPhotoAnnounce();
      photoAnnounce.current = setTimeout(
        () =>
          AccessibilityInfo.announceForAccessibility(
            photoThinkingStep(kind, 0),
          ),
        500,
      );
    },
    onSettled: async (_id, failure, _sentBrief, replyText) => {
      cancelPhotoAnnounce();
      // Refetch on failure too: the server may have stored the turn.
      await queryClient
        .invalidateQueries({ queryKey: COACH_TIMELINE_KEY })
        .catch(() => undefined);
      setPhotoKind(null);
      const fresh = queryClient.getQueryData<{ pages: TimelinePage[] }>(
        COACH_TIMELINE_KEY,
      );
      const arrived = liveExchangeSaved({
        newestId: newestMessageId(fresh?.pages.map((p) => p.messages) ?? []),
        idAtSend,
        streaming: false,
      });
      if (!arrived) {
        // Not in the timeline yet: let go of the turn so the composer
        // works, and look again shortly.
        setSentText(null);
        refreshSoon();
      }
      if (failure) {
        setSentText(null);
        setError(
          failure.atDailyLimit
            ? "You've reached today's Coach limit."
            : failure.message,
        );
      } else if (!arrived) {
        setError("Your photo went through. The answer will show here shortly.");
      } else if (replyText) {
        AccessibilityInfo.announceForAccessibility(replyText);
      }
    },
  });

  const send = async (typed?: string): Promise<boolean> => {
    const fromComposer = typed === undefined;
    const text = (typed ?? inputText).trim();
    // Not while a photo is being picked or sent, or another send is
    // still finding the conversation.
    if (
      !text ||
      isStreaming ||
      sentText !== null ||
      isSendingPhoto ||
      isPhotoBusy() ||
      startingTurn.current
    ) {
      return false;
    }
    setError(null);
    let id = conversationId;
    if (id === null) {
      startingTurn.current = true;
      // No try/finally: React Compiler 1.0 can't compile it.
      const found = await refetchMain().catch(() => null);
      startingTurn.current = false;
      id = found?.data?.id ?? null;
      if (id === null) {
        setError("Couldn't start the chat. Check your connection.");
        return false;
      }
    }
    if (fromComposer) setInputText("");
    setIdAtSend(newestId);
    setSentText(text);
    // Offer write cards, and tell the Coach how the live card stands now.
    const liveCardEdits = openCard?.edits && {
      cardId: openCard.cardId,
      edits: openCard.edits,
    };
    startStream(id, text, {
      writeCards: true,
      ...(liveCardEdits && { liveCard: liveCardEdits }),
    });
    listRef.current?.scrollToEnd();
    return true;
  };

  // The "+" in the message box: camera, photo library, barcode scanner.
  // Coach Pro's, as in today's Coach: its reply is a write card.
  const composerBusy = isStreaming || sentText !== null || isSendingPhoto;
  const plusItems = useMemo(
    () => plusMenuItems({ canScan: true, showVoiceCall: false }),
    [],
  );
  const isFocused = useIsFocused();
  const plusMenu = usePlusMenu(composerBusy || menuOpen || !isFocused);
  const plusButton = isCoachPro ? (
    <CoachPlusButton
      items={plusItems}
      open={plusMenu.open}
      onToggle={plusMenu.toggle}
      buttonRef={plusMenu.buttonRef}
      disabled={composerBusy || menuOpen || !isFocused}
    />
  ) : null;

  // Hold the mic to talk (Phase 3): the words show live, letting go sends.
  const micDisabled = composerBusy || menuOpen || !isFocused;
  const talk = useHoldToTalk({
    onSend: (text) => void send(text),
    onError: (message) => toast.error(message),
    disabled: micDisabled,
  });
  const micButton =
    inputText.trim() && talk.mode === "off" ? null : (
      <HoldToTalkMic talk={talk} disabled={micDisabled} />
    );

  const soon = (what: string) => toast.info(`${what} comes in the next step`);

  const openArea = (area: DrawerArea) => {
    setMenuOpen(false);
    const t = area.target;
    if (t.kind === "chat") {
      // Library screens open inside the Coach, so back returns to the chat.
      if (t.screen === "RecipeBrowser")
        navigation.navigate("RecipeBrowser", {});
      else navigation.navigate(t.screen);
    } else if (t.tab === "HomeTab") {
      navigation.navigate("HomeTab");
    } else if (t.tab === "MealPlanTab") {
      navigation.navigate("MealPlanTab", { screen: t.screen });
    } else {
      navigation.navigate("ProfileTab", { screen: t.screen });
    }
  };

  const replyInFlight = sentText !== null;
  const onCardAction = useCallback(
    (action: Record<string, unknown>) =>
      runCoachBlockAction(action, navigation, {}),
    [navigation],
  );
  const sendRef = useRef(send);
  useEffect(() => {
    sendRef.current = send;
  });
  // Kept here, not in the row: the list unmounts rows it scrolls past.
  const [usedKeys, setUsedKeys] = useState<ReadonlySet<string>>(new Set());
  const onQuickReply = useCallback((message: string, blockKey: string) => {
    void (async () => {
      // Marked used only once it sent: a tap that could not send stays.
      if (await sendRef.current(message)) {
        setUsedKeys((prev) => new Set(prev).add(blockKey));
      }
    })();
  }, []);

  const renderMessage = useCallback(
    (row: { message: { id: number; role: string; content: string } }) => {
      const m = row.message;
      if (m.role === "user") {
        return <ChatBubble role="user" content={m.content} />;
      }
      if (m.role !== "assistant") return null;
      return (
        <View>
          {m.content.trim().length > 0 ? (
            <ChatBubble role="assistant" content={m.content} />
          ) : null}
          <CoachCardHost
            messageId={m.id}
            blocks={blocksByMessage.get(m.id) ?? NO_BLOCKS}
            content={m.content}
            live={m.id === liveReplyId}
            liveCardId={liveCardId}
            replyInFlight={replyInFlight}
            usedKeys={usedKeys}
            onAction={onCardAction}
            onQuickReply={onQuickReply}
            cardEdits={cardEdits}
            onWriteCardEdit={onWriteCardEdit}
          />
        </View>
      );
    },
    [
      blocksByMessage,
      liveReplyId,
      liveCardId,
      replyInFlight,
      usedKeys,
      onCardAction,
      onQuickReply,
      cardEdits,
      onWriteCardEdit,
    ],
  );
  // The list redraws a row only when its data or this changes.
  const rowContext = useMemo(
    () => ({
      liveReplyId,
      liveCardId,
      replyInFlight,
      usedKeys,
      blocksByMessage,
      cardEdits,
    }),
    [
      liveReplyId,
      liveCardId,
      replyInFlight,
      usedKeys,
      blocksByMessage,
      cardEdits,
    ],
  );

  // The exchange in flight: the question at once, then the streaming reply,
  // held until the saved copy arrives in the timeline.
  const liveFooter =
    sentText === null ? null : (
      <View style={styles.live}>
        <ChatBubble role="user" content={sentText} animateEntry />
        {photoKind !== null ? (
          <PhotoThinking kind={photoKind} />
        ) : isStreaming ? (
          streamingContent.trim().length > 0 ? (
            <ChatBubble
              role="assistant"
              content={streamingContent}
              animateEntry
            />
          ) : (
            <SkeletonCard label={statusText || "Your Coach is thinking"} />
          )
        ) : pendingReply !== null ? (
          <ChatBubble role="assistant" content={pendingReply} />
        ) : null}
      </View>
    );

  const header = (
    <View style={[styles.header, { paddingTop: insets.top + Spacing.xs }]}>
      <HeaderButton
        icon="menu"
        label="Menu"
        expanded={menuOpen}
        onPress={() => setMenuOpen(true)}
      />
      <View
        style={[styles.dayPill, { backgroundColor: theme.backgroundSecondary }]}
      >
        <ThemedText type="small" style={styles.dayText}>
          {topDay && awayFromEnd ? dayLabel(topDay, now, tz) : "Today"}
        </ThemedText>
      </View>
      <HeaderButton
        icon="search"
        label="Search the chat"
        onPress={() => soon("Search")}
      />
    </View>
  );

  return (
    <View style={styles.root}>
      {/* TalkBack has no accessibilityViewIsModal: hide the chat itself
          while the menu is open so focus stays in the menu. */}
      <View
        style={styles.root}
        accessibilityElementsHidden={menuOpen}
        importantForAccessibility={menuOpen ? "no-hide-descendants" : "auto"}
      >
        <CoachChatBase
          containerStyle={{ backgroundColor: theme.backgroundRoot }}
          header={header}
          inputText={inputText}
          onChangeText={setInputText}
          onSend={() => void send()}
          isStreaming={isStreaming || isSendingPhoto}
          leadingAdornment={plusButton}
          fieldAdornment={micButton}
          placeholder="Ask your Coach"
          inputAccessibilityLabel="Message your Coach"
          multilineInput
          submitOnReturn
          inputBarAlign="flex-end"
          streamingError={error}
          inputBarStyle={{
            paddingHorizontal: Spacing.lg,
            paddingTop: Spacing.sm,
            paddingBottom: insets.bottom + Spacing.sm,
            backgroundColor: theme.backgroundRoot,
          }}
        >
          <View style={styles.root}>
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
                <KitText variant="title">What are we cooking today?</KitText>
                <KitText variant="secondary">
                  Snap a meal, ask for a recipe, or plan the week.
                </KitText>
              </View>
            ) : (
              <TimelineList
                ref={listRef}
                rows={rows}
                renderMessage={renderMessage}
                extraData={rowContext}
                footer={liveFooter}
                onLoadOlder={loadOlder}
                onAwayFromEndChange={setAwayFromEnd}
                onTopDayChange={setTopDay}
              />
            )}
            {awayFromEnd ? (
              <Pressable
                onPress={() => listRef.current?.scrollToEnd()}
                accessibilityRole="button"
                accessibilityLabel="Back to the newest message"
                style={[
                  styles.toNow,
                  Shadows.medium,
                  { backgroundColor: theme.surface },
                ]}
              >
                <Feather
                  name="chevron-down"
                  size={22}
                  color={theme.text}
                  accessible={false}
                  importantForAccessibility="no-hide-descendants"
                />
              </Pressable>
            ) : null}
            {isCoachPro ? (
              <CoachPlusMenu
                open={plusMenu.open}
                items={plusItems}
                onSelect={(item) => {
                  if (item !== "voice-call") void sendFrom(item);
                }}
                onClose={plusMenu.close}
              />
            ) : null}
            <VoicePanel talk={talk} />
          </View>
        </CoachChatBase>
      </View>
      <CoachDrawer open={menuOpen} onClose={closeMenu} onSelect={openArea} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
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
  dayPill: {
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.xs,
    borderRadius: BorderRadius.chip,
  },
  dayText: { fontFamily: FontFamily.semiBold, fontWeight: "600" },
  empty: {
    flex: 1,
    justifyContent: "flex-end",
    gap: Spacing.xs,
    paddingHorizontal: Spacing.lg,
    paddingBottom: Spacing.xl,
  },
  live: { gap: Spacing.sm },
  toNow: {
    position: "absolute",
    right: Spacing.lg,
    bottom: Spacing.md,
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
});
