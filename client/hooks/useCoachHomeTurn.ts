/**
 * Coach v2 home: one turn's life, from the send to its saved copy in the
 * timeline. Typed, spoken and quick-reply sends stream; a photo or barcode
 * goes up whole. The screen draws what this returns and owns nothing of the
 * turn itself (audit 2026-12-19, M2).
 */
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { AccessibilityInfo, Platform } from "react-native";
import * as Haptics from "expo-haptics";
import {
  type QueryClient,
  type QueryKey,
  hashKey,
  useQueryClient,
} from "@tanstack/react-query";

import type { CoachSendKind } from "@/components/coach/coach-photo-utils";
import {
  handoffErrorPlan,
  type HandoffSend,
} from "@/components/coach/coach-voice-utils";
import {
  photoSettleOutcome,
  photoThinkingStep,
} from "@/components/coach/coach-thinking-utils";
import {
  type TimelineMessage,
  type TimelinePage,
  liveExchangeSaved,
  newestMessageId,
  questionSavedAfter,
  replySavedAfter,
} from "@/components/coach/timeline-utils";
import { useCoachPhotoSend } from "@/hooks/useCoachPhotoSend";
import { useHaptics } from "@/hooks/useHaptics";
import { useReplySpeech } from "@/hooks/useReplySpeech";
import { useCoachStream } from "@/hooks/useCoachStream";
import { viewCoachConversation } from "@/hooks/useCoachUnreadReplies";
import { takeCardTaps } from "@/lib/coach-card-tap-store";
import {
  COACH_TIMELINE_KEY,
  MAIN_COACH_KEY,
  refreshCoachTimeline,
  useMainCoachConversation,
} from "@/hooks/useCoachTimeline";
import {
  coachStreamFailure,
  keepUnsent,
  mainChatFailureCopy,
  mainChatIsGone,
} from "@/screens/coach-home-utils";
import {
  arrivedSavedRefreshKeys,
  loggedAtOnceReceipt,
  refetchedSavedRefreshKeys,
} from "@/lib/write-card-refresh";
import type { CoachBlock } from "@shared/schemas/coach-blocks";
import type { WriteCardEdits } from "@shared/schemas/coach-write-cards";
import type { FinderAction } from "@shared/schemas/recipe-finder";
import {
  COACH_BARCODE_USER_TEXT,
  COACH_PHOTO_USER_TEXT,
} from "@shared/lib/coach-photo";

// When to look again for an answer the first refetch missed.
const LATE_REFRESH_MS = [3000, 8000, 15000];
// A photo's answer can take the server far longer than the upload.
const LATE_PHOTO_MS = [...LATE_REFRESH_MS, 30_000, 45_000, 60_000];
const REPLY_NOT_LOADED = "Couldn't load the reply. Check your connection.";

/** What a fresh read of the chat found of the turn. */
type RefreshOutcome = "saved" | "question" | "nothing" | "unread";

/** A question no older than this one is in the chat as last read. */
function timelineHasQuestion(client: QueryClient, messageId: number): boolean {
  const read = client.getQueryData<{ pages: TimelinePage[] }>(
    COACH_TIMELINE_KEY,
  );
  return !!read?.pages.some((p) =>
    p.messages.some((m) => m.role === "user" && m.id >= messageId),
  );
}

export function useCoachHomeTurn({
  focused,
  pages,
  openCard,
  scrollToEnd,
  openScanner,
  onPickFailure,
  onHandoffResend,
  screenContext,
}: {
  /** The chat is the page in front: a reply that ends there needs no notice. */
  focused: boolean;
  /** The loaded timeline, newest page and newest message first. */
  pages: readonly (readonly TimelineMessage[])[];
  /** The live write card, sent along so the Coach knows how it stands. */
  openCard: { cardId: string; edits?: WriteCardEdits } | null;
  scrollToEnd: () => void;
  openScanner: () => void;
  onPickFailure: (message: string) => void;
  /**
   * A voice call's hand-off refused as a Regenerate, to send again as a
   * plain message (handoffErrorPlan): the user's question is never lost.
   */
  onHandoffResend?: (send: HandoffSend) => void;
  /** What a question is about when it isn't in the chat: the step cooked. */
  screenContext?: string;
}) {
  const queryClient = useQueryClient();
  const { data: main, refetch: refetchMain } = useMainCoachConversation();
  const conversationId = main?.id ?? null;
  useEffect(
    () =>
      focused ? viewCoachConversation(queryClient, conversationId) : undefined,
    [focused, queryClient, conversationId],
  );
  const haptics = useHaptics();
  const [inputText, setInputText] = useState("");
  const [sentText, setSentText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // At today's limit a retry cannot work: a banner with the way to more
  // messages replaces the error line.
  const [atDailyLimit, setAtDailyLimit] = useState(false);
  const reachedDailyLimit = () => {
    setAtDailyLimit(true);
    setError(null);
    // The banner is a live region on Android only.
    if (Platform.OS === "ios") {
      AccessibilityInfo.announceForAccessibility("Daily Coach limit reached");
    }
  };
  // The voice hand-off the turn in flight carries (null for a typed turn).
  const handoffRef = useRef<HandoffSend | null>(null);
  // The turn in flight is a tap on a recipe search card, not typed words.
  const finderTapRef = useRef(false);
  // "Try again": the saved question the turn in flight replaces.
  const retryRef = useRef<number | null>(null);
  // It failed, and whether the server still has that question isn't known
  // until the chat is read again.
  const [unsureRetry, setUnsureRetry] = useState<{
    messageId: number;
    text: string | null;
  } | null>(null);
  // The streamed reply, held on screen until the saved copy is fetched.
  const [pendingReply, setPendingReply] = useState<string | null>(null);
  // The photo or barcode on its way: its named steps stand in for the stream.
  const [photoKind, setPhotoKind] = useState<CoachSendKind | null>(null);
  // The newest saved message when the question went out; the live exchange
  // is drawn by the screen until something newer reaches the timeline.
  const [idAtSend, setIdAtSend] = useState<number | null>(null);
  // Without the chat at send time, an old question can't be told from the new
  // one: the live copy then stays.
  const [loadedAtSend, setLoadedAtSend] = useState(false);
  const newestId = newestMessageId(pages);

  const invalidateAll = (keys: readonly QueryKey[]) => {
    for (const queryKey of keys) {
      void queryClient.invalidateQueries({ queryKey });
    }
  };

  // Re-reads the timeline after a turn. A stream that died, or ended early on
  // a dead socket, brings no cards, though the server may have logged a food:
  // only the saved reply says so. "unread": the chat could not be fetched, so
  // whether the server kept the question is not known.
  // "question": it was kept, its answer was not.
  const refreshTurn = async (): Promise<RefreshOutcome> => {
    const read = await refreshCoachTimeline(queryClient);
    const fresh = queryClient.getQueryData<{ pages: TimelinePage[] }>(
      COACH_TIMELINE_KEY,
    );
    // Newest first; the helper reads the newest from the end.
    const rows = [...(fresh?.pages[0]?.messages ?? [])].reverse();
    invalidateAll(
      refetchedSavedRefreshKeys(
        rows.map((m) => ({ ...m, metadata: m.metadata ?? null })),
        idAtSend,
      ),
    );
    const messages = fresh?.pages.map((p) => p.messages) ?? [];
    if (replySavedAfter(messages, idAtSend)) return "saved";
    if (!read) return "unread";
    return questionSavedAfter(messages, idAtSend) ? "question" : "nothing";
  };

  const finishReply = (fullText: string, blocks?: CoachBlock[]) => {
    const typed = handoffRef.current === null && !finderTapRef.current;
    handoffRef.current = null;
    setPendingReply(fullText);
    // A small food the Coach logged at once: no Save tap refreshed the day.
    // With no cards at hand, the saved reply is asked instead.
    invalidateAll(arrivedSavedRefreshKeys(blocks ?? []));
    const wordless = fullText.trim().length === 0;
    const letGo = () => {
      setSentText(null);
      setPendingReply(null);
    };
    void refreshTurn().then((outcome) => {
      if (outcome === "saved") return;
      if (outcome === "question") {
        letGo();
        // A stream that broke off can beat the server's save of what it sent.
        setLateAfter(idAtSend);
        refreshSoon();
        return;
      }
      // No words and no cards: the server had nothing to answer and took the
      // question back out (a tap on a search card another device already
      // used). Nothing will arrive to end the turn.
      if (wordless && !blocks) {
        if (typed) setInputText((prev) => keepUnsent(prev, sentText));
        if (outcome === "unread") setError(REPLY_NOT_LOADED);
        letGo();
        return;
      }
      // It was answered, but its saved copy did not come: look again soon.
      // A written answer stays on screen until then. A card on its own has
      // nothing to show, so let the chat go; the question is not given back,
      // as sending it again would spend another message.
      setLateAfter(idAtSend);
      if (wordless) {
        setError(REPLY_NOT_LOADED);
        letGo();
        refreshSoon();
        return;
      }
      refreshSoon((last) => {
        if (last === "question") letGo();
        // The chat was read and the turn is not in it: a reply cut short,
        // which the server did not keep. Unread, the words stay.
        if (last !== "nothing") return;
        if (typed) setInputText((prev) => keepUnsent(prev, sentText));
        setError(REPLY_NOT_LOADED);
        letGo();
      });
    });
    // Not a live region, which would re-read the text as it streams.
    // A food logged at once has no Save tap to say so, and its card here is
    // not a live region either.
    speech.finish(fullText, {
      logged: blocks ? loggedAtOnceReceipt(blocks) : null,
      cards: blocks !== undefined && blocks.length > 0,
    });
  };

  // A question asked again is still in the chat, the old one or the new,
  // unless the server let go of both.
  const settleRetry = (unsure: { messageId: number; text: string | null }) => {
    setUnsureRetry(null);
    if (!timelineHasQuestion(queryClient, unsure.messageId))
      setInputText((prev) => keepUnsent(prev, unsure.text));
  };
  const onTimelineRead = useEffectEvent(() => {
    if (unsureRetry) settleRetry(unsureRetry);
  });
  useEffect(() => {
    // The retry itself, not whether there is one: a second that fails before
    // the first is settled gets its own looks.
    if (!unsureRetry) return;
    // Nothing else reads the chat again while the phone stays online. A look
    // says itself whether it worked: its merge looks like a change made here.
    const looks = LATE_REFRESH_MS.map((ms) =>
      setTimeout(
        () =>
          void refreshCoachTimeline(queryClient).then((read) => {
            if (read) onTimelineRead();
          }),
        ms,
      ),
    );
    const stopListening = queryClient.getQueryCache().subscribe((event) => {
      if (
        event.type === "updated" &&
        event.action.type === "success" &&
        // Not a change this phone made to its own copy.
        !event.action.manual &&
        hashKey(event.query.queryKey) === hashKey(COACH_TIMELINE_KEY)
      ) {
        onTimelineRead();
      }
    });
    return () => {
      looks.forEach(clearTimeout);
      stopListening();
    };
  }, [unsureRetry, queryClient]);

  const { startStream, isStreaming, textStore } = useCoachStream({
    // The footer subscribes to the text itself, so a token redraws only
    // the bubble, not the screen and its list (audit M10).
    trackText: false,
    // "Coach replied, tap to open", for someone who went to another page.
    notifyWhenAway: true,
    onDone: finishReply,
    onError: (_message, code) => {
      speech.stop();
      const plan = handoffErrorPlan(handoffRef.current, code);
      handoffRef.current = null;
      // Give the question back so the user can retry without retyping. A
      // voice hand-off never goes into the message box, nor do a search
      // card's button words: the button is still there to tap.
      const retryOf = retryRef.current;
      retryRef.current = null;
      if (plan.restoreDraft && !finderTapRef.current && retryOf === null)
        setInputText((prev) => keepUnsent(prev, sentText));
      setSentText(null);
      if (plan.resend) onHandoffResend?.(plan.resend);
      // The remembered main chat was deleted: find a live one for the
      // retry.
      if (mainChatIsGone(code)) {
        void queryClient.invalidateQueries({ queryKey: MAIN_COACH_KEY });
      }
      const unsure =
        retryOf === null ? null : { messageId: retryOf, text: sentText };
      if (unsure) setUnsureRetry(unsure);
      const failure = coachStreamFailure(code);
      void refreshTurn().then((outcome) => {
        // Unread: the effect above looks again.
        if (unsure && outcome !== "unread") settleRetry(unsure);
        // Answered after all: sent again, it would spend another message.
        // The question alone is no proof, as the server may yet drop it.
        if (outcome === "saved") {
          setInputText((prev) => (prev === sentText ? "" : prev));
          // Its own error only: a newer send may have one by now.
          setError((prev) => (prev === failure.message ? null : prev));
        }
      });
      if (failure.atDailyLimit) reachedDailyLimit();
      else if (plan.showError) setError(failure.message);
    },
  });

  const speech = useReplySpeech(textStore, focused);

  // Saved: hand the exchange to the timeline (set during render, so the
  // same frame never draws it twice). An answer on screen or a photo on its
  // way waits for the saved answer: the question can be saved well before.
  const awaitsReply =
    (pendingReply !== null || photoKind !== null) &&
    !replySavedAfter(pages, idAtSend);
  if (
    sentText !== null &&
    liveExchangeSaved({
      newestId,
      idAtSend,
      streaming: isStreaming || awaitsReply,
    })
  ) {
    setSentText(null);
    setPendingReply(null);
  }

  // An answer that the first refetch missed: the message id the
  // late answer must be newer than (undefined: not waiting for one).
  const [lateAfter, setLateAfter] = useState<number | null | undefined>(
    undefined,
  );
  // It has landed: "the answer will show here shortly" is no longer true.
  if (lateAfter !== undefined && replySavedAfter(pages, lateAfter)) {
    setLateAfter(undefined);
    setError(null);
  }

  // Set while a send waits for the main conversation, so a photo or a
  // second send cannot start under it.
  const startingTurn = useRef(false);

  // A photo or a scanned barcode: the same live exchange as a typed
  // message (the user's turn at once, handed to the timeline once saved),
  // with the photo's named steps in place of the stream.
  const photoAnnounce = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelPhotoAnnounce = () => {
    if (photoAnnounce.current) clearTimeout(photoAnnounce.current);
    photoAnnounce.current = null;
  };
  // Later refreshes for an answer that was not in the first refetch (an
  // upload with no reply, a refetch that failed).
  const refreshTimers = useRef<ReturnType<typeof setTimeout>[]>([]);
  // An answer can arrive after the screen is gone: no new timers then.
  const mountedRef = useRef(false);
  useEffect(() => {
    mountedRef.current = true;
    const timers = refreshTimers.current;
    return () => {
      mountedRef.current = false;
      if (photoAnnounce.current) clearTimeout(photoAnnounce.current);
      timers.forEach(clearTimeout);
    };
  }, []);
  // Stop looking once the late answer is in, or a new send has started: a
  // refresh from the last send must not end the next one's live exchange.
  useEffect(() => {
    if (lateAfter !== undefined) return;
    refreshTimers.current.forEach(clearTimeout);
    // Emptied in place: the unmount cleanup holds this same array.
    refreshTimers.current.length = 0;
  }, [lateAfter]);
  /** `onLast` hears how the last look went, if the answer never came. */
  const refreshSoon = (
    onLast?: (outcome: RefreshOutcome) => void,
    looks: readonly number[] = LATE_REFRESH_MS,
  ) => {
    if (!mountedRef.current) return;
    looks.forEach((ms, i) => {
      const last = i === looks.length - 1;
      refreshTimers.current.push(
        setTimeout(() => {
          if (last && onLast) void refreshTurn().then(onLast);
          else void refreshCoachTimeline(queryClient);
        }, ms),
      );
    });
  };
  const { sendFrom, isSendingPhoto, isPhotoBusy, photoUnderWay } =
    useCoachPhotoSend({
      disabled: isStreaming || sentText !== null,
      canStart: () => !startingTurn.current,
      onPickFailure,
      openScanner,
      ensureConversation: async () => {
        if (conversationId !== null) return conversationId;
        const found = await refetchMain();
        const id = found.data?.id ?? null;
        if (id === null) {
          setSentText(null);
          setPhotoKind(null);
          cancelPhotoAnnounce();
          setError(mainChatFailureCopy(found.error));
        }
        return id;
      },
      onStart: (kind) => {
        setError(null);
        setAtDailyLimit(false);
        setLateAfter(undefined);
        setPhotoKind(kind);
        setIdAtSend(newestId);
        setLoadedAtSend(pages.length > 0);
        setSentText(
          kind === "barcode" ? COACH_BARCODE_USER_TEXT : COACH_PHOTO_USER_TEXT,
        );
        scrollToEnd();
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
        // As a typed send does: find a live main chat for the retry.
        if (failure?.chatGone) {
          void queryClient.invalidateQueries({ queryKey: MAIN_COACH_KEY });
        }
        // Refetch on failure too: the server may have stored the turn.
        await refreshCoachTimeline(queryClient);
        setPhotoKind(null);
        const fresh = queryClient.getQueryData<{ pages: TimelinePage[] }>(
          COACH_TIMELINE_KEY,
        );
        // The answer itself: the question is saved before it.
        const arrived = replySavedAfter(
          fresh?.pages.map((p) => p.messages) ?? [],
          idAtSend,
        );
        const outcome = photoSettleOutcome({ arrived, failure, replyText });
        // Not in the timeline yet, or failed: let go of the turn so the
        // composer works (and look again shortly if it may still arrive).
        if (outcome.releaseTurn) {
          setSentText(null);
          if (failure?.atDailyLimit) reachedDailyLimit();
          else setError(outcome.error);
        }
        if (outcome.refreshSoon) {
          setLateAfter(idAtSend);
          refreshSoon(undefined, LATE_PHOTO_MS);
        }
        if (outcome.announce) {
          AccessibilityInfo.announceForAccessibility(outcome.announce);
        }
      },
    });

  const startTurn = async (
    typed: string | undefined,
    handoff: HandoffSend | null,
    finderAction?: FinderAction,
    retryOf?: { messageId: number; cardGoes: boolean },
  ): Promise<boolean> => {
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
    setAtDailyLimit(false);
    setLateAfter(undefined);
    let id = conversationId;
    if (id === null) {
      startingTurn.current = true;
      // No try/finally: React Compiler 1.0 can't compile it.
      const found = await refetchMain().catch(() => null);
      startingTurn.current = false;
      id = found?.data?.id ?? null;
      if (id === null) {
        setError(mainChatFailureCopy(found?.error));
        return false;
      }
    }
    if (fromComposer) {
      setInputText("");
      // The return key and the button alike; a chip or a card has its own.
      haptics.impact(Haptics.ImpactFeedbackStyle.Light);
    }
    handoffRef.current = handoff;
    finderTapRef.current = finderAction !== undefined;
    retryRef.current = retryOf?.messageId ?? null;
    setIdAtSend(newestId);
    setLoadedAtSend(pages.length > 0);
    setSentText(text);
    // Offer write cards, and tell the Coach how the live card stands now.
    const liveCardEdits = openCard?.edits &&
      !retryOf?.cardGoes && {
        cardId: openCard.cardId,
        edits: openCard.edits,
      };
    // Taps on cards since the last message, told to the Coach once. The server
    // leaves out any on a message that is not in this chat.
    const cardTaps = takeCardTaps(() => true);
    // The screen says "Asking again" for a second try.
    speech.begin({ quiet: retryOf !== undefined });
    startStream(id, text, {
      writeCards: true,
      homeCards: true,
      ...(finderAction && { finderAction }),
      // A recipe search card's button is about its card.
      ...(screenContext && !finderAction && { screenContext }),
      ...(liveCardEdits && { liveCard: liveCardEdits }),
      ...(cardTaps.length > 0 && { cardTaps }),
      ...(handoff?.regenerateOf !== undefined && {
        regenerateOf: handoff.regenerateOf,
      }),
      ...(retryOf && { regenerateOf: retryOf.messageId }),
    });
    scrollToEnd();
    return true;
  };

  const send = (typed?: string): Promise<boolean> => startTurn(typed, null);
  /** A voice call's written turn (V3), through the same send as a typed one. */
  const sendHandoff = (handoff: HandoffSend): Promise<boolean> =>
    startTurn(handoff.content, handoff);
  /**
   * Try again: the newest question asked anew. The server takes the old one
   * and its reply out of the chat once the new answer is saved.
   */
  const sendAgain = (question: {
    messageId: number;
    content: string;
    /** The open save card is on the reply being replaced. */
    cardGoes?: boolean;
  }): Promise<boolean> =>
    startTurn(question.content, null, undefined, {
      messageId: question.messageId,
      cardGoes: question.cardGoes ?? false,
    });
  /** A tap on a recipe search card: its visible words, with the action. */
  const sendFinderAction = (
    action: FinderAction,
    label: string,
  ): Promise<boolean> => startTurn(label, null, action);

  return {
    inputText,
    setInputText,
    /** Reads the newest messages again. */
    readChat: () => refreshCoachTimeline(queryClient),
    error,
    atDailyLimit,
    clearDailyLimit: () => setAtDailyLimit(false),
    /** The question in flight; null when no turn is. */
    sentText,
    /** A question "Try again" failed on, which may be gone from the chat. */
    unsureQuestion: unsureRetry?.messageId ?? null,
    /** The timeline already draws that question. */
    questionSaved:
      sentText !== null && loadedAtSend && questionSavedAfter(pages, idAtSend),
    pendingReply,
    photoKind,
    isStreaming,
    /** The live reply's text, for a component that subscribes to it. */
    textStore,
    send,
    sendAgain,
    sendHandoff,
    sendFinderAction,
    sendFrom,
    isSendingPhoto,
    /** From the camera or library opening until the send settles. */
    photoUnderWay,
    /** The main Coach conversation, once known. */
    conversationId,
  };
}
