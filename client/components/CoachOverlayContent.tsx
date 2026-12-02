import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  StyleSheet,
  View,
  ScrollView,
  type ScrollViewInstance,
  type ViewInstance,
  Pressable,
  ActivityIndicator,
  AccessibilityInfo,
  Platform,
  findNodeHandle,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Feather } from "@expo/vector-icons";
import { useQueryClient } from "@tanstack/react-query";

import { ThemedText } from "@/components/ThemedText";
import { ChatBubble } from "@/components/ChatBubble";
import ReportReplyButton from "@/components/coach/ReportReplyButton";
import { useTheme } from "@/hooks/useTheme";
import { useAccessibility } from "@/hooks/useAccessibility";
import {
  useCreateConversation,
  useChatMessages,
  useDeleteConversation,
  type ChatMessage,
} from "@/hooks/useChat";
import { useCoachStream } from "@/hooks/useCoachStream";
import { CoachChatBase } from "@/components/coach/CoachChatBase";
import { CoachStatusRow } from "@/components/coach/CoachStatusRow";
import { filterValidBlocks } from "@/components/coach/coach-chat-utils";
import { openCoachConversation } from "@/navigation/openCoachConversation";
import { Spacing, BorderRadius, FontFamily } from "@/constants/theme";
import { chatMessagesKey } from "@/lib/query-keys";
import { markChatTurnStale } from "@/lib/chat-stream";
import { ErrorCode } from "@shared/constants/error-codes";
import { logger } from "@/lib/logger";
import {
  isCoachDisclaimerDismissed,
  setCoachDisclaimerDismissed,
} from "@/lib/coach-disclaimer-storage";

const COACH_DISCLAIMER_TEXT =
  "OCRecipes provides general nutrition information, not medical advice. Always consult a qualified healthcare professional before making changes to your diet or medication.";

/** Whether a saved reply carries cards — the same check the Coach tab draws
 *  by. The "Checked:" trail is a line of text, not a card. */
function hasCards(metadata: unknown): boolean {
  const raw = (metadata as { blocks?: unknown } | null | undefined)?.blocks;
  return (
    Array.isArray(raw) &&
    filterValidBlocks(raw).some((b) => b.type !== "checked_trail")
  );
}

export interface CoachQuestion {
  readonly text: string;
  readonly question: string;
}

/** Within this many points of the end counts as "at the bottom". */
const AT_BOTTOM_SLOP = 48;

interface CoachOverlayContentProps {
  question: CoachQuestion;
  screenContext: string;
  onDismiss: () => void;
}

export function CoachOverlayContent({
  question,
  screenContext,
  onDismiss,
}: CoachOverlayContentProps) {
  const { theme } = useTheme();
  const { reducedMotion } = useAccessibility();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();

  const [conversationId, setConversationId] = useState<number | null>(null);
  const [inputText, setInputText] = useState("");
  const [createError, setCreateError] = useState(false);
  const [streamError, setStreamError] = useState(false);
  // `null` while loading from AsyncStorage to avoid a flicker of the banner
  // before the persisted dismissal has been read.
  const [disclaimerVisible, setDisclaimerVisible] = useState<boolean | null>(
    null,
  );

  const scrollRef = useRef<ScrollViewInstance>(null);
  // Whether the list is scrolled to (near) the bottom: a streamed tick only
  // follows the reply while it is.
  const atBottomRef = useRef(true);
  const titleRef = useRef<ViewInstance>(null);

  // Load disclaimer dismissal state from AsyncStorage on mount.
  // `isCoachDisclaimerDismissed()` already swallows read failures and returns
  // `false` (show disclaimer) on error, but we add an explicit `.catch()`
  // here as defense-in-depth so a thrown promise can never leave
  // `disclaimerVisible` stuck at `null` and silently hide the medical notice.
  useEffect(() => {
    let cancelled = false;
    isCoachDisclaimerDismissed()
      .then((dismissed) => {
        if (cancelled) return;
        setDisclaimerVisible(!dismissed);
      })
      .catch(() => {
        if (cancelled) return;
        // Safe default — show the medical disclaimer on any unexpected error.
        setDisclaimerVisible(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Announce disclaimer to screen readers on iOS when it first becomes visible
  // (Android picks it up via accessibilityLiveRegion on the banner).
  const didAnnounceDisclaimerRef = useRef(false);
  useEffect(() => {
    if (
      disclaimerVisible === true &&
      !didAnnounceDisclaimerRef.current &&
      Platform.OS === "ios"
    ) {
      didAnnounceDisclaimerRef.current = true;
      AccessibilityInfo.announceForAccessibility(COACH_DISCLAIMER_TEXT);
    }
  }, [disclaimerVisible]);

  const handleDismissDisclaimer = useCallback(() => {
    setDisclaimerVisible(false);
    // Fire-and-forget — UI state already reflects dismissal.
    void setCoachDisclaimerDismissed();
  }, []);

  // The create-on-mount effect below already shows a visible createError
  // state (with retry) on failure — opt out so the global net doesn't
  // double it.
  const createConversation = useCreateConversation({ silentError: true });
  const { mutate: deleteConversation } = useDeleteConversation({
    retryServerErrors: true,
  });
  // The conversation this sheet created, set when its first question was
  // refused at the daily limit and the re-read shows nothing saved. The
  // limit stores nothing, so it would stay behind as an empty "New Chat":
  // deleted when the sheet closes (todo 2026-11-30). A later send clears it.
  const refusedEmptyRef = useRef<number | null>(null);
  const { data: messages } = useChatMessages(conversationId);
  // The saved messages as of the last render, for the stream callbacks.
  const messagesRef = useRef(messages);
  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);
  // The turn on its way: what was sent, and the newest saved id at that
  // moment, so a failure can tell whether the server saved the question.
  const sentTurnRef = useRef<{
    text: string;
    lastSavedId: number | null;
  } | null>(null);
  const noteSent = (text: string) => {
    const ids = (messagesRef.current ?? []).map((m) => m.id);
    sentTurnRef.current = {
      text,
      lastSavedId: ids.length > 0 ? Math.max(...ids) : null,
    };
  };
  // The reply that just finished, shown until its saved copy arrives: the
  // streamed bubble goes away with the stream, and the saved copy needs a
  // round trip, so the answer used to blink out in between (audit L58).
  const [finishedReply, setFinishedReply] = useState<{
    text: string;
    savedAssistantCount: number;
  } | null>(null);
  // Set by onDone; read by the stream-finish announcement so a failed
  // stream isn't announced as a received reply.
  const replyArrivedRef = useRef(false);

  const {
    startStream,
    abortStream,
    streamingContent,
    statusText,
    isStreaming,
  } = useCoachStream({
    onDone: (fullText, blocks) => {
      // useCoachStream clears isStreaming in the same tick, so the finish
      // effect below sees this before it decides what to announce. A
      // dead-socket abort also lands here, possibly with nothing received.
      replyArrivedRef.current =
        fullText.trim().length > 0 || (blocks?.length ?? 0) > 0;
      if (fullText.trim().length > 0) {
        setFinishedReply({
          text: fullText,
          savedAssistantCount: (messagesRef.current ?? []).filter(
            (m) => m.role === "assistant",
          ).length,
        });
      }
      if (conversationId !== null) {
        void queryClient.invalidateQueries({
          queryKey: chatMessagesKey(conversationId),
        });
        void queryClient.invalidateQueries({
          queryKey: ["/api/chat/conversations"],
        });
      }
    },
    onError: (_message, code) => {
      setStreamError(true);
      // Re-read the thread, then give the question back if the server never
      // saved it (offline, refused, handed back). "Try sending again" used
      // to point at an input that only sends follow-ups, so a failed first
      // question had to be retyped (audit L58).
      const sent = sentTurnRef.current;
      const reread =
        conversationId !== null
          ? queryClient
              .invalidateQueries({ queryKey: chatMessagesKey(conversationId) })
              .catch(() => undefined)
          : Promise.resolve();
      void reread.then(() => {
        if (!sent || sentTurnRef.current !== sent) return;
        const floor = sent.lastSavedId ?? Number.NEGATIVE_INFINITY;
        // The cache, not the rendered list: the re-read has landed there,
        // but React may not have drawn it yet when this runs.
        const fresh =
          (conversationId !== null
            ? queryClient.getQueryData<ChatMessage[]>(
                chatMessagesKey(conversationId),
              )
            : undefined) ?? messagesRef.current;
        const saved = (fresh ?? []).some(
          (m) => m.role === "user" && m.id > floor,
        );
        if (
          code === ErrorCode.DAILY_LIMIT_REACHED &&
          sent.lastSavedId === null &&
          (fresh ?? []).length === 0
        ) {
          refusedEmptyRef.current = conversationId;
        }
        if (!saved) {
          setInputText((current) =>
            current.trim() === "" ? sent.text : current,
          );
        }
      });
      // The banner's assertive live region speaks this on Android; announce
      // only for iOS VoiceOver so TalkBack doesn't read it twice.
      if (Platform.OS === "ios") {
        AccessibilityInfo.announceForAccessibility(
          "Response interrupted. Try sending again.",
        );
      }
    },
  });

  // The failure view replaces the loading text with no live region, and the
  // input bar is hidden, so a screen reader hears nothing unless told (both
  // platforms; announced where the failure happens, once per failure).
  const failCreate = useCallback(() => {
    setCreateError(true);
    AccessibilityInfo.announceForAccessibility(CREATE_FAILED_TEXT);
  }, []);

  // Create conversation on mount
  const didCreateRef = useRef(false);
  useEffect(() => {
    if (didCreateRef.current) return;
    didCreateRef.current = true;

    createConversation
      .mutateAsync({ title: question.text.slice(0, 50) })
      .then((conv) => {
        setConversationId(conv.id);
      })
      .catch(() => {
        failCreate();
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Send initial question once conversation is created
  // The ref is the effect guard (StrictMode re-runs the effect with the same
  // closure, so state alone would start the stream twice); `didSend` is its
  // render-side mirror for the optimistic bubble below.
  const didSendRef = useRef(false);
  const [didSend, setDidSend] = useState(false);
  useEffect(() => {
    if (!conversationId || didSendRef.current) return;
    didSendRef.current = true;
    setDidSend(true);

    noteSent(question.question);
    startStream(conversationId, question.question, { screenContext });

    return () => {
      abortStream();
      // Dismissing mid-answer makes the server settle the turn after we're
      // gone — refund the message or save the partial reply (H6). Only
      // `onDone` invalidates otherwise, so mark this conversation stale or
      // history would serve the cached pre-settle view for the 5-min
      // staleTime.
      markChatTurnStale(queryClient, conversationId);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversationId]);

  // Build display messages — show optimistic user bubble before server messages load
  const serverMessages = (messages ?? []).filter((m) => m.role !== "system");
  const showOptimisticUser = serverMessages.length === 0 && didSend;
  // Until the saved copy of the finished reply is in the thread.
  const showFinishedReply =
    !isStreaming &&
    finishedReply !== null &&
    serverMessages.filter((m) => m.role === "assistant").length <=
      finishedReply.savedAssistantCount;

  const displayMessages = [
    ...(showOptimisticUser
      ? [
          {
            id: -2,
            conversationId: conversationId ?? 0,
            role: "user" as const,
            content: question.question,
            metadata: null,
            createdAt: new Date().toISOString(),
          },
        ]
      : []),
    ...serverMessages,
    ...(isStreaming && streamingContent
      ? [
          {
            id: -1,
            conversationId: conversationId ?? 0,
            role: "assistant" as const,
            content: streamingContent,
            metadata: null,
            createdAt: new Date().toISOString(),
          },
        ]
      : []),
    ...(showFinishedReply
      ? [
          {
            id: -1,
            conversationId: conversationId ?? 0,
            role: "assistant" as const,
            content: finishedReply.text,
            metadata: null,
            createdAt: new Date().toISOString(),
          },
        ]
      : []),
  ];

  // A new message scrolls into view (animated unless motion is reduced).
  // A streamed tick only keeps the growing reply in view, with no animation,
  // and only while the user is at the bottom: an animated scroll per tick
  // fought the user's own scrolling (coach chat audit 2026-11-24, L37).
  const messageCount = displayMessages.length;
  useEffect(() => {
    atBottomRef.current = true;
    scrollRef.current?.scrollToEnd({ animated: !reducedMotion });
  }, [messageCount, reducedMotion]);
  useEffect(() => {
    if (streamingContent && atBottomRef.current) {
      scrollRef.current?.scrollToEnd({ animated: false });
    }
  }, [streamingContent]);

  // Closing the sheet after a refused first question deletes the empty
  // conversation it left (see refusedEmptyRef). Unmount only: the delete
  // function is read from a ref, so a new identity never re-runs this.
  const deleteRef = useRef(deleteConversation);
  useEffect(() => {
    deleteRef.current = deleteConversation;
  }, [deleteConversation]);
  useEffect(
    () => () => {
      const id = refusedEmptyRef.current;
      if (id === null) return;
      refusedEmptyRef.current = null;
      deleteRef.current(id, {
        onError: (err) =>
          logger.warn("[CoachOverlayContent] empty chat not deleted", err),
      });
    },
    [],
  );

  // Accessibility: move focus to title on mount
  useEffect(() => {
    const timer = setTimeout(() => {
      if (titleRef.current) {
        const handle = findNodeHandle(titleRef.current);
        if (handle) AccessibilityInfo.setAccessibilityFocus(handle);
      }
    }, 300);
    return () => clearTimeout(timer);
  }, []);

  // Accessibility: announce streaming status
  const prevStreamingRef = useRef(false);
  useEffect(() => {
    if (isStreaming && !prevStreamingRef.current) {
      replyArrivedRef.current = false;
      AccessibilityInfo.announceForAccessibility("Coach is typing a response");
    }
    // Only a reply that arrived is "received" — a failed stream also ends
    // here, and on iOS this later announcement would cut off the error.
    if (!isStreaming && prevStreamingRef.current && replyArrivedRef.current) {
      replyArrivedRef.current = false;
      AccessibilityInfo.announceForAccessibility("Coach response received");
    }
    prevStreamingRef.current = isStreaming;
  }, [isStreaming]);

  const handleSend = useCallback(() => {
    if (!inputText.trim() || isStreaming || !conversationId) return;
    const text = inputText.trim();
    setInputText("");
    setStreamError(false);
    setFinishedReply(null);
    refusedEmptyRef.current = null;
    noteSent(text);
    // No reminder clear here: this sheet never shows why the Coach tab dot is
    // lit, so a send must not erase that reason (opening-brief spec).
    startStream(conversationId, text);
  }, [inputText, isStreaming, conversationId, startStream]);

  const handleRetry = useCallback(() => {
    setCreateError(false);
    didSendRef.current = false;
    setDidSend(false);
    createConversation
      .mutateAsync({ title: question.text.slice(0, 50) })
      .then((conv) => {
        setConversationId(conv.id);
      })
      .catch(() => failCreate());
  }, [createConversation, question]);

  const canSend =
    inputText.trim().length > 0 && !isStreaming && !!conversationId;

  const header = (
    <View
      style={[
        styles.header,
        {
          paddingTop: insets.top + Spacing.sm,
          borderBottomColor: theme.border,
        },
      ]}
    >
      <Pressable
        onPress={onDismiss}
        style={styles.closeButton}
        accessibilityLabel="Close coach"
        accessibilityRole="button"
        hitSlop={12}
      >
        <Feather name="x" size={24} color={theme.text} />
      </Pressable>
      <View ref={titleRef} accessible accessibilityRole="header">
        <ThemedText type="h4" style={styles.headerTitle}>
          Coach
        </ThemedText>
      </View>
      <View style={styles.headerSpacer} />
    </View>
  );

  return (
    <CoachChatBase
      containerStyle={{ backgroundColor: theme.backgroundRoot }}
      header={header}
      inputText={inputText}
      onChangeText={setInputText}
      onSend={handleSend}
      isStreaming={isStreaming}
      canSend={canSend}
      placeholder="Ask a follow-up..."
      inputAccessibilityLabel="Type a follow-up question"
      multilineInput
      // Return sends, as on the Coach tab — never a line break (spec §5.6).
      submitOnReturn
      inputBarAlign="flex-end"
      showInputBar={!!conversationId && !createError}
      inputBarStyle={{
        padding: 0,
        paddingHorizontal: Spacing.lg,
        paddingTop: Spacing.sm,
        paddingBottom: insets.bottom + Spacing.sm,
        backgroundColor: theme.backgroundRoot,
      }}
      keyboardVerticalOffset={0}
      accessibilityViewIsModal
    >
      {/* Messages */}
      {!conversationId && !createError ? (
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color={theme.link} />
          <ThemedText
            style={[styles.loadingText, { color: theme.textSecondary }]}
          >
            Starting conversation...
          </ThemedText>
        </View>
      ) : createError ? (
        <View style={styles.loadingContainer}>
          <Feather name="alert-circle" size={32} color={theme.error} />
          <ThemedText
            style={[styles.loadingText, { color: theme.textSecondary }]}
          >
            {CREATE_FAILED_TEXT}
          </ThemedText>
          <Pressable
            onPress={handleRetry}
            style={[styles.retryButton, { borderColor: theme.link }]}
            accessibilityRole="button"
            accessibilityLabel="Retry starting conversation"
          >
            <ThemedText style={{ color: theme.link }}>Retry</ThemedText>
          </Pressable>
        </View>
      ) : (
        <ScrollView
          ref={scrollRef}
          style={styles.messageList}
          contentContainerStyle={[
            styles.messageListContent,
            { paddingBottom: Spacing.xl },
          ]}
          keyboardShouldPersistTaps="handled"
          scrollEventThrottle={100}
          onScroll={({ nativeEvent: e }) => {
            atBottomRef.current =
              e.contentOffset.y + e.layoutMeasurement.height >=
              e.contentSize.height - AT_BOTTOM_SLOP;
          }}
        >
          {disclaimerVisible === true && (
            // The wrapper is intentionally NOT `accessible` — collapsing
            // children into a single node would hide the dismiss button from
            // VoiceOver/TalkBack. The disclaimer text and dismiss button are
            // independent accessibility nodes; the text node carries the
            // live-region announcement and full label.
            <View
              style={[
                styles.disclaimerBanner,
                {
                  backgroundColor: theme.backgroundSecondary,
                  borderColor: theme.border,
                },
              ]}
              accessibilityLiveRegion="polite"
            >
              <Feather
                name="info"
                size={14}
                color={theme.textSecondary}
                importantForAccessibility="no"
              />
              <ThemedText
                type="small"
                accessibilityRole="text"
                style={[styles.disclaimerText, { color: theme.textSecondary }]}
              >
                {COACH_DISCLAIMER_TEXT}
              </ThemedText>
              <Pressable
                onPress={handleDismissDisclaimer}
                accessibilityLabel="Dismiss disclaimer"
                accessibilityRole="button"
                style={styles.disclaimerDismiss}
              >
                <Feather
                  name="x"
                  size={16}
                  color={theme.textSecondary}
                  importantForAccessibility="no"
                />
              </Pressable>
            </View>
          )}
          {displayMessages.map((msg) => (
            <View key={msg.id}>
              <ChatBubble
                role={msg.role}
                content={msg.content}
                isStreaming={msg.id === -1}
                animateEntry={msg.id < 0}
              />
              {/* Saved AI replies only (privacy audit G7): live rows have
                  negative ids. */}
              {msg.role === "assistant" && msg.id > 0 ? (
                <ReportReplyButton messageId={msg.id} />
              ) : null}
              {/* The sheet draws text only; a reply's cards work in the
                  Coach tab, so offer the whole reply there. */}
              {msg.role === "assistant" &&
              conversationId !== null &&
              hasCards(msg.metadata) ? (
                <Pressable
                  onPress={() => {
                    onDismiss();
                    openCoachConversation(conversationId);
                  }}
                  style={({ pressed }) => [
                    styles.fullReplyLink,
                    pressed && { opacity: 0.7 },
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel="See the full reply in Coach"
                >
                  <ThemedText type="small" style={{ color: theme.link }}>
                    See the full reply in Coach
                  </ThemedText>
                  <Feather
                    name="arrow-right"
                    size={14}
                    color={theme.link}
                    accessible={false}
                  />
                </Pressable>
              ) : null}
            </View>
          ))}
          {isStreaming && statusText ? (
            <CoachStatusRow
              statusText={statusText}
              announceOnMount={!!streamingContent}
            />
          ) : null}
          {/* Error banner is intentionally placed inside the scroll area (adjacent
              to the failed message) rather than using CoachChatBase's streamingError
              prop, which anchors InlineError below the input bar. */}
          {streamError && (
            <View
              style={styles.errorBanner}
              accessibilityLiveRegion="assertive"
              accessibilityRole="alert"
            >
              <Feather
                name="alert-circle"
                size={14}
                color={theme.error}
                importantForAccessibility="no"
              />
              <ThemedText style={[styles.errorText, { color: theme.error }]}>
                Response interrupted. Try sending again.
              </ThemedText>
            </View>
          )}
        </ScrollView>
      )}
    </CoachChatBase>
  );
}

const CREATE_FAILED_TEXT = "Could not start conversation";

const styles = StyleSheet.create({
  fullReplyLink: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.xs,
    minHeight: 44,
    alignSelf: "flex-start",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: Spacing.lg,
    paddingBottom: Spacing.sm,
    borderBottomWidth: 1,
  },
  closeButton: {
    width: 32,
    alignItems: "flex-start",
  },
  headerTitle: {
    flex: 1,
    textAlign: "center",
  },
  headerSpacer: {
    width: 32,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    gap: Spacing.md,
  },
  loadingText: {
    fontSize: 14,
    fontFamily: FontFamily.regular,
  },
  retryButton: {
    minHeight: 44,
    justifyContent: "center",
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.sm,
    borderWidth: 1,
    borderRadius: BorderRadius.md,
  },
  messageList: {
    flex: 1,
  },
  messageListContent: {
    padding: Spacing.lg,
    gap: Spacing.md,
  },
  errorBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.xs,
    paddingVertical: Spacing.sm,
  },
  errorText: {
    fontSize: 13,
    fontFamily: FontFamily.regular,
  },
  disclaimerBanner: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: Spacing.sm,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    borderWidth: 1,
    borderRadius: BorderRadius.md,
  },
  disclaimerText: {
    flex: 1,
    fontFamily: FontFamily.regular,
    lineHeight: 18,
  },
  // A real 44pt box: Android clips hitSlop to the banner. The negative
  // margins keep it inside the banner's own padding, so the banner does not
  // grow.
  disclaimerDismiss: {
    minWidth: 44,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
    marginVertical: -Spacing.sm,
    marginRight: -Spacing.sm,
  },
});
