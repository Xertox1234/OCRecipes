import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  StyleSheet,
  View,
  FlatList,
  Platform,
  Pressable,
  AccessibilityInfo,
  Text,
  type ScrollView,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { useIsFocused, useNavigation } from "@react-navigation/native";
import type { AllergenId } from "@shared/constants/allergens";

import * as Haptics from "expo-haptics";

import { ChatBubble } from "@/components/ChatBubble";
import { InlineError } from "@/components/InlineError";
import { useTTS } from "@/hooks/useTTS";
import CoachMicButton from "@/components/coach/CoachMicButton";
import CoachPlusMenu, {
  CoachPlusButton,
  usePlusMenu,
} from "@/components/coach/CoachPlusMenu";
import {
  behindPlusMenuA11y,
  briefAnswersVisible,
  composerControls,
  plusMenuItems,
  type PlusMenuItem,
} from "@/components/coach/coach-composer-utils";
import { useCoachPhotoSend } from "@/hooks/useCoachPhotoSend";
import {
  COACH_BARCODE_USER_TEXT,
  COACH_PHOTO_USER_TEXT,
} from "@shared/lib/coach-photo";
import { CoachChatBase } from "@/components/coach/CoachChatBase";
import { SuggestedPrompts } from "@/components/coach/SuggestedPrompts";
import { InlineMicButton } from "@/components/InlineMicButton";
import { CHAT_MESSAGE_MAX_LENGTH } from "@/components/FieldCounter";
import { useAppendVoiceInput } from "@/hooks/useAppendVoiceInput";
import OpeningBrief from "@/components/coach/OpeningBrief";
import { QUERY_KEY as PENDING_REMINDERS_KEY } from "@/hooks/usePendingReminders";
import { COACH_BRIEF_KEY } from "@/hooks/useCoachBrief";
import { UpgradeModal } from "@/components/UpgradeModal";
import { useTheme } from "@/hooks/useTheme";
import {
  useChatMessages,
  useSaveRecipeFromChat,
  type ChatMessage,
  type StreamingRecipe,
} from "@/hooks/useChat";
import {
  finderItemNavParams,
  finderActionNeedsPlan,
  lockedFinderButtons,
} from "@/components/recipe-finder/recipe-finder-utils";
import type { AdjustChoicesStore } from "@/components/recipe-finder/recipe-offer-utils";
import { recipeChatMetadataSchema } from "@shared/schemas/recipe-chat";
import {
  isFinderBlockType,
  type FinderAction,
  type FinderItem,
} from "@shared/schemas/recipe-finder";
import { useSpeechToText } from "@/hooks/useSpeechToText";
import { useHandsFree } from "@/hooks/useHandsFree";
import CoachHandsFreeButton from "@/components/coach/CoachHandsFreeButton";
import CoachHandsFreeBar from "@/components/coach/CoachHandsFreeBar";
import CoachVoiceCallBar from "@/components/coach/CoachVoiceCallBar";
import { fetchVoiceStatus, useCoachVoiceCall } from "@/hooks/useCoachVoiceCall";
import {
  COACH_VOICE_STATUS_KEY,
  VOICE_NOTICE,
  VOICE_NOTICE_SEEN_KEY,
  endLineFor,
  endLineNeedsStatus,
  handoffErrorPlan,
  voiceButtonVisible,
  type HandoffSend,
  type VoiceCallStatus,
  type VoiceStatus,
} from "@/components/coach/coach-voice-utils";
import { useConfirmationModal } from "@/components/ConfirmationModal";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  HANDS_FREE_SPEECH_ID,
  handsFreeStopMessage,
} from "@/components/coach/hands-free-utils";
import { usePremiumFeature } from "@/hooks/usePremiumFeatures";
import { usePlanCheck } from "@/hooks/usePlanCheck";
import { useMakeSuggestionFlow } from "@/hooks/useMakeSuggestionFlow";
import { useToast } from "@/context/ToastContext";
import { useHaptics } from "@/hooks/useHaptics";
import { useAccessibility } from "@/hooks/useAccessibility";
import { blockEntranceTotalMs } from "@/components/coach/blocks/block-entrance";
import { SAVED_ITEMS_FULL_MESSAGE } from "@/lib/saved-items-full";
import {
  useAddFavouriteRecipe,
  useFavouriteRecipeIds,
  useToggleFavouriteRecipe,
} from "@/hooks/useFavouriteRecipes";
import {
  arrivedSavedRefreshKeys,
  loggedAtOnceReceipt,
  refetchedSavedRefreshKeys,
} from "@/lib/write-card-refresh";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Spacing, FontFamily } from "@/constants/theme";
import type { CoachBlock } from "@shared/schemas/coach-blocks";
import type { WriteCardEdits } from "@shared/schemas/coach-write-cards";
import type { CardTapControl } from "@shared/schemas/coach-card-taps";
import { recordCardTap, takeCardTaps } from "@/lib/coach-card-tap-store";
import type { BriefForm, RenderedBrief } from "@shared/lib/opening-brief";
import {
  parsePlanDays,
  filterValidBlocks,
  announcedOffset,
  getStreamFinishAnnouncement,
  latestLiveWriteCard,
  lockOlderWriteCards,
  readOnlyWriteCards,
  deriveMessageView,
  isPhotoTurnText,
  turnStartBlocked,
  draftToRestore,
  refusedNewConversation,
  removeExchangeForRetry,
} from "@/components/coach/coach-chat-utils";
import type { FinderContext } from "@/components/coach/blocks";
import { CoachMessageRow } from "@/components/coach/CoachMessageRow";
import { useCoachStream } from "@/hooks/useCoachStream";
import { FLATLIST_DEFAULTS } from "@/constants/performance";
import { LiveStreamingBubble } from "@/components/coach/StreamingBubble";
import { JumpToLatestButton } from "@/components/coach/JumpToLatestButton";
import CoachCardSheet from "@/components/coach/CoachCardSheet";
import PinnedCardStrip from "@/components/coach/PinnedCardStrip";
import { useCoachCardSurfaces } from "@/components/coach/useCoachCardSurfaces";
import { useStickToBottom } from "@/hooks/useStickToBottom";
import { apiRequest } from "@/lib/query-client";
import { chatMessagesKey } from "@/lib/query-keys";
import { ErrorCode } from "@shared/constants/error-codes";
import { chatRequestErrorCopy } from "@/lib/chat-error-copy";
import { pollUntilTurnSettled } from "@/lib/sse-xhr";
import { markChatTurnStale } from "@/lib/chat-stream";
import type { useCoachWarmUp } from "@/hooks/useCoachWarmUp";
import type {
  ChatStackParamList,
  CoachChatNavigationProp,
  RootStackParamList,
} from "@/types/navigation";

interface CoachChatProps {
  conversationId: number | null;
  onCreateConversation: () => Promise<number>;
  isCoachPro: boolean;
  warmUpHook: ReturnType<typeof useCoachWarmUp>;
  initialMessage?: string | null;
  onInitialMessageSent?: () => void;
  /** Called once a message send has actually committed (after startStream). */
  onMessageSent?: () => void;
  inputBarStyle?: StyleProp<ViewStyle>;
  /** Forwarded to the base's KeyboardAvoidingView. */
  keyboardVerticalOffset?: number;
  /**
   * The coach's opening brief for a new chat. Shown above an empty chat; the
   * conversation-creating send tells the server which form was shown, and
   * the server saves its own copy (the client never sends assistant text).
   */
  openingBrief?: {
    brief: RenderedBrief;
    form: BriefForm;
    onShown?: () => void;
  } | null;
  /**
   * The brief's reminder was answered without a message (its Log button
   * opens Quick Log), so the host clears the reminder as a send would.
   */
  onReminderHandled?: () => void;
  /** A reply finished streaming (the host looks for new notebook saves). */
  onReplyDone?: () => void;
  /**
   * True while a turn is on its way: the first send is creating the
   * conversation, a reply is streaming, a photo is uploading, or Regenerate
   * is deleting the last exchange. The host holds its thread controls
   * meanwhile: this component is mounted once for every thread, so a switch
   * would show the live reply in another one.
   */
  onTurnBusyChange?: (busy: boolean) => void;
  /** The brief's "Not today": the host clears just that reminder type. */
  onDismissReminder?: (type: "meal-log") => void;
  /**
   * The send that created `conversationId` was refused at the daily limit
   * and nothing was saved: the host deletes the empty conversation and goes
   * back to the draft. Never called for a conversation the user opened.
   */
  onRefusedNewConversation?: (conversationId: number) => void;
}

type ChatListItem =
  | { type: "message"; id: string; message: ChatMessage }
  | { type: "optimistic"; id: string; content: string };

/** FlatList's native scroll ref is typed as a View or a ScrollView. */
function isScrollView(ref: unknown): ref is ScrollView {
  return (
    typeof ref === "object" &&
    ref !== null &&
    typeof (ref as { scrollToEnd?: unknown }).scrollToEnd === "function"
  );
}

/** A voice call offers the write cards this chat draws (it sends writeCards). */
const VOICE_CARD_CAPABILITY = { writeCards: true } as const;

/** The edits for the write cards among `blocks`, or one shared empty object. */
const NO_CARD_EDITS: Record<string, WriteCardEdits> = {};
function editsForBlocks(
  blocks: readonly CoachBlock[] | undefined,
  all: Record<string, WriteCardEdits>,
): Record<string, WriteCardEdits> {
  let own: Record<string, WriteCardEdits> | null = null;
  for (const block of blocks ?? []) {
    if (block.type !== "write_card") continue;
    const edits = all[block.cardId];
    if (edits) (own ??= {})[block.cardId] = edits;
  }
  return own ?? NO_CARD_EDITS;
}

export default function CoachChat({
  conversationId,
  onCreateConversation,
  isCoachPro,
  warmUpHook,
  initialMessage,
  onInitialMessageSent,
  onMessageSent,
  inputBarStyle,
  keyboardVerticalOffset,
  openingBrief,
  onReminderHandled,
  onReplyDone,
  onTurnBusyChange,
  onDismissReminder,
  onRefusedNewConversation,
}: CoachChatProps) {
  const { theme } = useTheme();
  const navigation = useNavigation<CoachChatNavigationProp>();
  const hasVoice = usePremiumFeature("coachPro");
  // The finder's "Get ideas for you" is premium-gated server-side on the
  // "catalogSave" feature — lock it here too so a free user gets the upgrade
  // path instead of a failed turn.
  const canSearchOnline = usePremiumFeature("catalogSave");
  const queryClient = useQueryClient();
  const toast = useToast();
  const haptics = useHaptics();
  const { reducedMotion, screenReaderEnabled } = useAccessibility();
  const { make: makeFinderItem, makingId: makingFinderItemId } =
    useMakeSuggestionFlow();
  // Flows whose idea cards came back expired (410).
  const [expiredFinderFlowIds, setExpiredFinderFlowIds] = useState<
    ReadonlySet<string>
  >(() => new Set());
  const canGenerateRecipes = usePremiumFeature("recipeGeneration");
  // Unknown plan (loading/failed): no finder locks; a premium finder tap
  // re-checks the plan instead (owner ruling 2026-11-02).
  const { planUnknown, recheckPlan } = usePlanCheck();
  const finderLocks = useMemo(
    () =>
      lockedFinderButtons({
        canSearchOnline,
        canGenerate: canGenerateRecipes,
        planUnknown,
      }),
    [canSearchOnline, canGenerateRecipes, planUnknown],
  );
  const { mutateAsync: saveRecipeFromChat } = useSaveRecipeFromChat();
  // messageId → the community recipe id it was saved as (this session).
  const [savedRecipeIds, setSavedRecipeIds] = useState<
    ReadonlyMap<number, number>
  >(() => new Map());
  const { data: favouriteIds } = useFavouriteRecipeIds();
  const { mutate: toggleFavourite } = useToggleFavouriteRecipe();
  const addFavourite = useAddFavouriteRecipe();
  const [savingRecipeMessageId, setSavingRecipeMessageId] = useState<
    number | null
  >(null);

  const [inputText, setInputTextState] = useState("");
  // Latest-value mirror of `inputText`. handleSend reads this ref instead of
  // `inputText` so its identity doesn't change on every keystroke — see H3
  // (2026-09-23 audit): handleSend depending on inputText cascaded into
  // handleRetry/handleBlockAction/handleQuickReply/renderItem all getting new
  // identities per keystroke, forcing every visible FlatList row to re-render.
  // The ref is written together with the state in this setter, NOT in the
  // render body: a render-phase `ref.current =` write is a React Compiler
  // CompileError ("Cannot access refs during render"), and writing here also
  // keeps the ref current before the re-render. (This file is compiler-exempt
  // anyway — handleSaveGeneratedRecipe's try/`finally` opts the component
  // out — so this avoids adding a second bailout, it doesn't restore
  // coverage.)
  // Every write to inputText must go through setInputText (the raw state
  // setter is not used elsewhere).
  const inputTextRef = useRef(inputText);
  const setInputText = useCallback((text: string) => {
    inputTextRef.current = text;
    setInputTextState(text);
  }, []);
  const [streamBlocks, setStreamBlocks] = useState<CoachBlock[]>([]);
  // Coach write cards (spec 2026-11-09): the user's edits per card, owned
  // here so the next message can carry the live card's edits to Coach.
  const [writeCardEdits, setWriteCardEdits] = useState<
    Record<string, WriteCardEdits>
  >({});
  // Mirrored for handleSend: an edit must not change its identity, or every
  // row's onQuickReply changes and the row memo never holds (audit L35).
  const writeCardEditsRef = useRef<Record<string, WriteCardEdits>>({});
  const handleWriteCardEdit = useCallback(
    (cardId: string, edits: WriteCardEdits) => {
      writeCardEditsRef.current = {
        ...writeCardEditsRef.current,
        [cardId]: edits,
      };
      setWriteCardEdits(writeCardEditsRef.current);
    },
    [],
  );
  // Coach roadmap C2: what the user tapped on cards since their last
  // message. Pointers only (message, card position, control); the next typed
  // message carries them once. Kept outside this screen, which some taps
  // close (coach-card-tap-store).
  const handleCardTap = useCallback(
    (
      messageId: number,
      blockIndex: number,
      control: CardTapControl,
      itemIndex?: number,
    ) => {
      recordCardTap({
        messageId,
        blockIndex,
        control,
        ...(itemIndex !== undefined && { itemIndex }),
      });
    },
    [],
  );
  // The latest assistant message id when the footer took the finished
  // reply's blocks. A newer saved message carrying blocks replaces them.
  const [streamBlocksBaseline, setStreamBlocksBaseline] = useState<
    number | null
  >(null);
  // True while the footer blocks' entrance is still playing.
  const [streamBlocksEntering, setStreamBlocksEntering] = useState(false);
  const lastAssistantIdRef = useRef<number | null>(null);
  // Newest saved row id, read at send time (see `optimisticAfter`).
  const lastSavedIdRef = useRef<number | null>(null);
  // The turn on its way, for onError: the typed text (null for a photo or a
  // finder button), the newest saved id when it started, and for a
  // Regenerate the saved question it replaces.
  const sentTurnRef = useRef<{
    text: string | null;
    lastSavedId: number | null;
    regenerateOf?: number;
    /** A voice call's hand-off (V3): never put back in the message box. */
    handoff?: HandoffSend;
  } | null>(null);
  // Voice hand-offs waiting for the turn to be free (a reply still running,
  // a photo on its way). Flushed one at a time by the effect after
  // handleSend; the tick makes a new arrival re-run it.
  const handoffQueueRef = useRef<HandoffSend[]>([]);
  const [handoffTick, setHandoffTick] = useState(0);
  const enqueueHandoff = useCallback((send: HandoffSend) => {
    handoffQueueRef.current.push(send);
    setHandoffTick((tick) => tick + 1);
  }, []);
  const [streamingError, setStreamingError] = useState<string | null>(null);
  const [isAtDailyLimit, setIsAtDailyLimit] = useState(false);
  const [showUpgrade, setShowUpgrade] = useState(false);
  const [optimisticMessage, setOptimisticMessage] = useState<string | null>(
    null,
  );
  // The newest saved row when the question was sent. A user row newer than
  // it is the question's saved copy (a new conversation's first fetch lands
  // mid-reply), so the optimistic copy steps aside instead of doubling it.
  const [optimisticAfter, setOptimisticAfter] = useState<number | null>(null);
  // A finished turn stays on screen (question + streamed text) until the
  // refetch brings in a reply newer than `after`; dropping both on `done`
  // showed the pre-turn conversation for that round trip.
  const [pendingSave, setPendingSave] = useState<{
    after: number | null;
  } | null>(null);
  // Bumped on every send, so a late refetch cannot clear a newer question.
  const turnEpochRef = useRef(0);
  // The conversation a send created, and that send's epoch: a refusal at the
  // daily limit hands only that one back to be deleted (refusedNewConversation).
  const createdConvRef = useRef<{ convId: number; epoch: number } | null>(null);

  const listRef = useRef<FlatList<ChatListItem>>(null);
  // The native ScrollView, not the FlatList: the FlatList works the end out
  // from cached cell and footer sizes, and a commit that grows the last cell
  // while dropping the footer (a reply's live blocks handing over to the
  // saved copy) lands before they catch up, so its scrollToEnd stopped short
  // with Regenerate hidden under the input bar.
  const stickToBottom = useStickToBottom(
    () => {
      const scrollView = listRef.current?.getNativeScrollRef();
      return isScrollView(scrollView) ? scrollView : null;
    },
    { reducedMotion },
  );
  const { followLatest } = stickToBottom;
  // A different conversation opens at its newest message, whatever the
  // scroll position was in the last one.
  useEffect(() => {
    followLatest();
  }, [conversationId, followLatest]);
  const prevStreamingRef = useRef(false);
  // Set by onDone when the turn produced something to read. An error or a
  // user stop also ends the stream, without a reply: no "Coach responded".
  const replyArrivedRef = useRef(false);
  // The prefix of the streaming reply already read out on iOS (see
  // announcedOffset: a safety override replaces it and restarts at 0).
  const announcedTextRef = useRef("");
  // The finished reply's display text, so the finish announcement can speak
  // the last sentence (the per-sentence announcer never reaches it).
  const finishedTextRef = useRef("");
  // A food log the Coach applied at once (T2): its card mounts saved, so on
  // iOS the reply's finish announcement says it (Android's live region on
  // the receipt already does).
  const finishedReceiptRef = useRef<string | null>(null);
  const activeConvIdRef = useRef<number | null>(null);
  // Plain state, replaced (never mutated) on a tap: the row memo compares it.
  const [usedQuickReplies, setUsedQuickReplies] = useState<ReadonlySet<string>>(
    () => new Set(),
  );

  const {
    isListening,
    transcript,
    isFinal,
    volume,
    startListening,
    cancelListening,
    error: speechError,
    errorKind: speechErrorKind,
  } = useSpeechToText();

  // Hands-free turn-taking (Coach roadmap V2). The ref is how the hooks above
  // it reach the loop: it is created below them, from their own outputs.
  const handsFreeRef = useRef<ReturnType<typeof useHandsFree> | null>(null);

  // Without this a denied mic permission left the tap with no response.
  // The toast brings its own error haptic and announcement. A hands-free
  // listen that hears nothing is not an error: that loop ends with its own
  // quieter line. (This runs before the loop's own effect, so the loop is
  // still "listening" here.)
  // The error stays set until the next listen, so the choice to keep quiet
  // about it is remembered for as long as it does.
  const quietSpeechErrorRef = useRef(false);
  useEffect(() => {
    if (!speechError) {
      quietSpeechErrorRef.current = false;
      return;
    }
    // Outside hands-free the only mic is the dictation mic, which toasts its
    // own errors; the recognizer is shared, so this copy would double it.
    if (!hasVoice || handsFreeRef.current?.phaseRef.current === "off") return;
    if (
      speechErrorKind === "no-speech" &&
      handsFreeRef.current?.phaseRef.current === "listening"
    ) {
      quietSpeechErrorRef.current = true;
    }
    if (quietSpeechErrorRef.current) return;
    toast.error(speechError);
  }, [speechError, speechErrorKind, toast, hasVoice]);

  const {
    isSpeaking,
    speakingMessageId,
    speak: ttsSpeak,
    stop: ttsStop,
  } = useTTS({
    onFinished: (id) => {
      if (id === HANDS_FREE_SPEECH_ID) handsFreeRef.current?.spokenFinished();
    },
  });

  const handsFree = useHandsFree({
    // With a screen reader on, the screen reader reads the replies; a second
    // voice and an open microphone on top cannot be followed.
    available: hasVoice && !screenReaderEnabled,
    isListening,
    isFinal,
    transcript,
    speechErrorKind,
    startListening,
    // Not stopListening: that delivers the words heard so far as a final
    // result, and the auto-send below would send them after a Stop.
    stopListening: cancelListening,
    speak: (text) => ttsSpeak(HANDS_FREE_SPEECH_ID, text),
    stopSpeaking: ttsStop,
    onStopped: (reason) => {
      const message = handsFreeStopMessage(reason);
      if (message) toast.info(message);
    },
  });
  useEffect(() => {
    handsFreeRef.current = handsFree;
  });
  const {
    phase: handsFreePhase,
    phaseRef: handsFreePhaseRef,
    start: startHandsFree,
    stop: stopHandsFree,
    replyDone: handsFreeReplyDone,
    replyFailed: handsFreeReplyFailed,
    speechInterrupted: handsFreeSpeechInterrupted,
  } = handsFree;

  // Coach realtime voice (roadmap V3): a live call in this chat. The Coach's
  // written answers come back through the chat's own send (the hand-off).
  const {
    state: voiceState,
    nativeReady: voiceNativeReady,
    start: startVoice,
    stop: stopVoice,
  } = useCoachVoiceCall({
    conversationId,
    cardCapability: VOICE_CARD_CAPABILITY,
    onHandoff: enqueueHandoff,
  });
  // Asked only where the button could show (Coach Pro, no screen reader, a
  // build with WebRTC, a conversation): the server answers the rest.
  const voiceCouldShow =
    hasVoice &&
    !screenReaderEnabled &&
    voiceNativeReady &&
    conversationId !== null;
  const { data: voiceStatus } = useQuery({
    queryKey: COACH_VOICE_STATUS_KEY,
    queryFn: fetchVoiceStatus,
    enabled: voiceCouldShow,
    meta: { silentError: true },
  });
  const showVoiceButton =
    hasVoice &&
    voiceButtonVisible({
      status: voiceStatus,
      screenReaderEnabled,
      nativeReady: voiceNativeReady,
      conversationId,
    });
  const voiceActive =
    voiceState.status === "connecting" || voiceState.status === "live";

  // The chat stays mounted under a pushed screen (cook mode, the scanner)
  // and under the other tabs: the loop must not listen or speak from there,
  // and a call must not keep running (and metering) from there.
  const isFocused = useIsFocused();
  useEffect(() => {
    if (isFocused) return;
    stopHandsFree("background");
    stopVoice();
  }, [isFocused, stopHandsFree, stopVoice]);
  // The host keeps this chat mounted when it opens another conversation: a
  // call belongs to the conversation it was placed in, and so do its
  // hand-offs still waiting to go out.
  useEffect(
    () => () => {
      stopVoice();
      handoffQueueRef.current = [];
    },
    [conversationId, stopVoice],
  );

  // The one local line a call leaves when it ends (never sent anywhere). It
  // shows in the conversation the call was placed in, until the next call or
  // the next typed send.
  const [voiceEndLine, setVoiceEndLine] = useState<{
    convId: number | null;
    text: string;
  } | null>(null);
  const voiceCallConvIdRef = useRef<number | null>(null);
  const voiceEndEpochRef = useRef(0);
  const prevVoiceStatusRef = useRef<VoiceCallStatus>("idle");
  useEffect(() => {
    const prev = prevVoiceStatusRef.current;
    prevVoiceStatusRef.current = voiceState.status;
    const wasActive = prev === "connecting" || prev === "live";
    if (voiceActive && !wasActive) voiceCallConvIdRef.current = conversationId;
    const reason = voiceState.endReason;
    if (voiceState.status !== "ended" || prev === "ended" || !reason) return;
    voiceEndEpochRef.current += 1;
    const epoch = voiceEndEpochRef.current;
    const convId = voiceCallConvIdRef.current;
    // "cap" is the call's ten minutes or the day's last one: the status
    // read after the end tells which (the hook has just invalidated it, so
    // this joins that refetch). An unread status says only "ended".
    const statusAfter: Promise<VoiceStatus | undefined> = endLineNeedsStatus(
      reason,
    )
      ? queryClient
          .fetchQuery({
            queryKey: COACH_VOICE_STATUS_KEY,
            queryFn: fetchVoiceStatus,
            staleTime: 0,
          })
          .catch(() => undefined)
      : Promise.resolve(undefined);
    void statusAfter.then((status) => {
      if (voiceEndEpochRef.current !== epoch) return;
      const text = endLineFor(reason, { status });
      if (text === null) return;
      setVoiceEndLine({ convId, text });
      // Android reads it from the line's live region.
      if (Platform.OS === "ios") {
        AccessibilityInfo.announceForAccessibility(text);
      }
    });
  }, [
    voiceState.status,
    voiceState.endReason,
    voiceActive,
    conversationId,
    queryClient,
  ]);
  const clearVoiceEndLine = useCallback(() => {
    voiceEndEpochRef.current += 1;
    setVoiceEndLine(null);
  }, []);

  // Set by the auto-send below for the turn the loop heard, and taken by
  // handleSend, so a refused tap during that turn is not mistaken for it.
  const heardSendRef = useRef(false);

  // The spoken reply stopped. A reading that ran to its end has already
  // moved the loop on (useTTS's onFinished), so this only ends the loop when
  // the reading was cut off.
  const wasSpeakingRef = useRef(false);
  useEffect(() => {
    if (wasSpeakingRef.current && !isSpeaking) handsFreeSpeechInterrupted();
    wasSpeakingRef.current = isSpeaking;
  }, [isSpeaking, handsFreeSpeechInterrupted]);

  // A brief send's reminders are cleared by the server; once its turn ends,
  // refresh the tab dot and the brief so neither shows a cleared reminder.
  const briefSendRef = useRef(false);
  const refreshAfterBriefSend = () => {
    if (!briefSendRef.current) return;
    briefSendRef.current = false;
    void queryClient.invalidateQueries({ queryKey: PENDING_REMINDERS_KEY });
    void queryClient.invalidateQueries({ queryKey: COACH_BRIEF_KEY });
  };

  const { startStream, abortStream, textStore, isStreaming } = useCoachStream({
    // The live text is shown by the footer, which subscribes to textStore:
    // a tick must not re-render this screen (audit L36).
    trackText: false,
    // A reply that finishes while the user is elsewhere lights the Coach
    // tab's dot and the "Coach replied" toast (the overlay leaves this off).
    notifyWhenAway: true,
    onDone: (fullText, blocks) => {
      refreshAfterBriefSend();
      onReplyDone?.();
      // A dead-socket abort also lands here, with whatever partial text came.
      replyArrivedRef.current =
        fullText.trim().length > 0 || (blocks?.length ?? 0) > 0;
      finishedTextRef.current = fullText;
      // Hands-free: read the reply aloud, then listen again.
      handsFreeReplyDone(fullText);
      // Finder blocks render from the refetched message (with the right
      // active state); keeping them in the footer too would show two lists.
      const liveBlocks = (blocks ?? []).filter(
        (b) => !isFinderBlockType(b.type),
      );
      // A small food log the Coach applied at once (T2): the day's totals
      // and the diary change with no Save tap to refresh them.
      for (const queryKey of arrivedSavedRefreshKeys(liveBlocks)) {
        void queryClient.invalidateQueries({ queryKey });
      }
      finishedReceiptRef.current =
        Platform.OS === "ios" ? loggedAtOnceReceipt(liveBlocks) : null;
      if (liveBlocks.length > 0) {
        setStreamBlocksBaseline(lastAssistantIdRef.current);
        setStreamBlocks(liveBlocks);
        setStreamBlocksEntering(true);
      }
      const convId = activeConvIdRef.current;
      if (convId === null) {
        setOptimisticMessage(null);
        return;
      }
      const after = lastAssistantIdRef.current;
      const epoch = turnEpochRef.current;
      setPendingSave({ after });
      const queryKey = chatMessagesKey(convId);
      void queryClient.invalidateQueries({ queryKey }).finally(() => {
        if (turnEpochRef.current !== epoch) return;
        // A saved reply is handed over by `turnSaved` in the render that
        // shows it. Nothing saved (refund, failed refetch): clear now.
        const rows = queryClient.getQueryData<ChatMessage[]>(queryKey);
        const last = rows?.[rows.length - 1];
        if (last?.role !== "assistant" || last.id === after) {
          setPendingSave(null);
          setOptimisticMessage(null);
        }
      });
    },
    onError: (_message, code) => {
      refreshAfterBriefSend();
      handsFreeReplyFailed();
      const sent = sentTurnRef.current;
      // A voice hand-off refused as a Regenerate (409) goes again plain and
      // quietly: the user's question must never be lost.
      const plan = handoffErrorPlan(sent?.handoff ?? null, code);
      if (plan.resend) enqueueHandoff(plan.resend);
      // Branch on the machine-readable code, not a `message.startsWith("429")`
      // prefix (the raw "<status>: <body>" wire format). Never render the raw
      // message — it leaks the server response body into the UI / VoiceOver.
      if (code === ErrorCode.DAILY_LIMIT_REACHED) {
        setIsAtDailyLimit(true);
      } else if (plan.showError) {
        // Static copy picked by the code (AI off, too fast, still
        // answering); anything else gets the generic line.
        setStreamingError(chatRequestErrorCopy(code));
      }
      setOptimisticMessage(null);
      // The server may already have saved this turn (the chat route persists
      // the user message before streaming; an interrupt/timeout can land after
      // it, or even after the reply). Clearing the optimistic copy without a refetch hid a
      // saved question and invited a duplicate retry (R23) — reconcile.
      const convId = activeConvIdRef.current;
      const epoch = turnEpochRef.current;
      const replyBefore = lastAssistantIdRef.current;
      const reread =
        convId !== null
          ? queryClient
              .invalidateQueries({ queryKey: chatMessagesKey(convId) })
              .catch(() => undefined)
          : Promise.resolve();
      // If the re-read shows the server never saved the question (offline,
      // refused, or handed back), it goes back into the input: it would
      // otherwise be gone from the screen and the user would retype it.
      void reread.then(() => {
        const rows =
          convId !== null
            ? (queryClient.getQueryData<ChatMessage[]>(
                chatMessagesKey(convId),
              ) ?? [])
            : [];
        // The server may have logged a food at once (T2) before the stream
        // died: refresh the day's totals as onDone would have. Before the
        // epoch check — the log happened even if a newer turn has started.
        for (const queryKey of refetchedSavedRefreshKeys(rows, replyBefore)) {
          void queryClient.invalidateQueries({ queryKey });
        }
        if (turnEpochRef.current !== epoch) return;
        if (code === ErrorCode.DAILY_LIMIT_REACHED) {
          const discard = refusedNewConversation({
            convId,
            created: createdConvRef.current,
            epoch,
            messages: rows,
          });
          if (discard !== null) {
            createdConvRef.current = null;
            onRefusedNewConversation?.(discard);
          }
        }
        if (!plan.restoreDraft) return;
        const draft = draftToRestore({
          sentText: sent?.text ?? null,
          lastSavedIdAtSend: sent?.lastSavedId ?? null,
          messages: rows,
          currentInput: inputTextRef.current,
          replacedId: sent?.regenerateOf,
        });
        if (draft !== null) setInputText(draft);
      });
    },
  });

  // Accessibility announcements for streaming state
  useEffect(() => {
    const wasStreaming = prevStreamingRef.current;
    prevStreamingRef.current = isStreaming;

    if (isStreaming && !wasStreaming) {
      // Streaming just started
      announcedTextRef.current = "";
      replyArrivedRef.current = false;
      finishedTextRef.current = "";
      finishedReceiptRef.current = null;
      AccessibilityInfo.announceForAccessibility("Coach is thinking...");
    } else if (!isStreaming && wasStreaming && replyArrivedRef.current) {
      // Streaming just finished with a reply. onDone runs in the same tick
      // that clears isStreaming, so the ref is already set when this runs.
      replyArrivedRef.current = false;
      // One announcement: VoiceOver cuts off a second one made at once.
      const finished = getStreamFinishAnnouncement(
        finishedTextRef.current,
        announcedTextRef.current,
        Platform.OS,
      );
      const receipt = finishedReceiptRef.current;
      finishedReceiptRef.current = null;
      AccessibilityInfo.announceForAccessibility(
        receipt ? `${finished} ${receipt}` : finished,
      );
    }
  }, [isStreaming]);

  // Announce streaming sentences progressively as they arrive (iOS VoiceOver
  // only). Subscribed to the store, not driven by render: a tick re-renders
  // nothing here.
  useEffect(
    () =>
      textStore.subscribe(() => {
        // prevStreamingRef mirrors isStreaming (set by the effect above).
        const text = textStore.get().content;
        if (!prevStreamingRef.current || !text) return;

        const startIdx = announcedOffset(text, announcedTextRef.current);
        const remaining = text.slice(startIdx);

        const boundaryMatch = remaining.match(/[.?!]\s/);
        if (!boundaryMatch || boundaryMatch.index === undefined) return;

        const endIdx = startIdx + boundaryMatch.index + 1;
        const sentence = text.slice(startIdx, endIdx).trim();

        if (sentence.length > 0) {
          announcedTextRef.current = text.slice(0, endIdx);
          if (Platform.OS === "ios") {
            AccessibilityInfo.announceForAccessibility(sentence);
          }
        }
      }),
    [textStore],
  );

  // `silentError` opts this query out of the global QueryCache toast net — the
  // blank-thread error below is the contextual surface for a failed history load,
  // so the global toast would double-report. Other useChatMessages consumers
  // keep the global toast (they have no inline history-error UI yet).
  const {
    data: messages,
    isError: isHistoryError,
    refetch: refetchMessages,
  } = useChatMessages(conversationId, { silentError: true });

  // Distinguish a failed history fetch (show error + retry) from a genuinely
  // empty conversation (render nothing): only surface the error when the query
  // failed AND there are no messages to show. The `length === 0` guard is also
  // deliberate for stale-while-revalidate — if a background refetch fails but
  // we still hold cached messages, keep showing them rather than replacing a
  // populated thread with an error screen.
  const showHistoryError = isHistoryError && (messages?.length ?? 0) === 0;

  const lastUserText = useMemo(
    () =>
      [...(messages ?? [])].reverse().find((m) => m.role === "user")?.content ??
      null,
    [messages],
  );
  const lastAssistantMessageId = useMemo(() => {
    if (!messages || messages.length === 0) return null;
    const last = messages[messages.length - 1];
    return last.role === "assistant" ? last.id : null;
  }, [messages]);

  const turnSaved =
    pendingSave !== null &&
    lastAssistantMessageId !== null &&
    lastAssistantMessageId !== pendingSave.after;
  const showLiveReply = isStreaming || (pendingSave !== null && !turnSaved);

  // The saved reply has arrived: drop the live turn in this same render. It
  // is derived-state cleanup, so it runs during render (not in an effect);
  // clearing pendingSave makes turnSaved false, which ends the re-render.
  if (turnSaved) {
    setPendingSave(null);
    setOptimisticMessage(null);
  }

  const chatItems = useMemo<ChatListItem[]>(() => {
    const items: ChatListItem[] = (messages ?? []).map((message) => ({
      type: "message",
      id: `message-${message.id}`,
      message,
    }));
    const last = messages?.[messages.length - 1];
    const questionSaved =
      last?.role === "user" &&
      (optimisticAfter === null || last.id > optimisticAfter);
    if (optimisticMessage && !turnSaved && !questionSaved) {
      items.push({
        type: "optimistic",
        id: "optimistic",
        content: optimisticMessage,
      });
    }
    return items;
  }, [messages, optimisticMessage, optimisticAfter, turnSaved]);

  // Validate blocks once per messages change, not on every render tick
  const { messageBlocks, alignedBlockIds } = useMemo(() => {
    const map = new Map<number, CoachBlock[]>();
    // Messages whose every stored block this build can read. Only there is
    // a card's position on screen its stored position (card taps, C2).
    const aligned = new Set<number>();
    for (const msg of messages ?? []) {
      const meta = msg.metadata as Record<string, unknown> | null | undefined;
      const rawBlocks = meta?.blocks;
      if (Array.isArray(rawBlocks)) {
        const valid = filterValidBlocks(rawBlocks);
        if (valid.length > 0) map.set(msg.id, valid);
        if (valid.length === rawBlocks.length) aligned.add(msg.id);
      }
    }
    return { messageBlocks: map, alignedBlockIds: aligned };
  }, [messages]);

  // A newer write card locks the older ones (the server already has; this
  // shows it before the refetch). The footer's blocks count as newest.
  const { lockedMessageBlocks, lockedStreamBlocks, writeCardLists } =
    useMemo(() => {
      const ids = (messages ?? [])
        .map((m) => m.id)
        .filter((id) => messageBlocks.has(id));
      const locked = lockOlderWriteCards([
        ...ids.map((id) => messageBlocks.get(id) ?? []),
        streamBlocks,
      ]);
      // Without Coach Pro (a lapsed subscriber's old chats) every card is
      // read-only: no Save, no Undo (owner ruling 2026-11-30).
      const lists = isCoachPro ? locked : readOnlyWriteCards(locked);
      return {
        lockedMessageBlocks: new Map(ids.map((id, i) => [id, lists[i]])),
        lockedStreamBlocks: lists[lists.length - 1],
        writeCardLists: lists,
      };
    }, [messages, messageBlocks, streamBlocks, isCoachPro]);

  // A Coach message generated by the recipe finder carries RecipeChef's
  // top-level recipe metadata (R5), image included (#1158) — render
  // RecipeChef's card, not the recipe_card block (which needs a recipeId and
  // macros).
  const generatedRecipes = useMemo(() => {
    const map = new Map<
      number,
      { recipe: StreamingRecipe; allergenWarning: string | null }
    >();
    for (const msg of messages ?? []) {
      if (msg.role !== "assistant") continue;
      const parsed = recipeChatMetadataSchema.safeParse(msg.metadata);
      if (parsed.success) {
        map.set(msg.id, {
          recipe: { ...parsed.data.recipe, imageUrl: parsed.data.imageUrl },
          allergenWarning: parsed.data.allergenWarning,
        });
      }
    }
    return map;
  }, [messages]);

  useEffect(() => {
    lastAssistantIdRef.current = lastAssistantMessageId;
  }, [lastAssistantMessageId]);

  useEffect(() => {
    lastSavedIdRef.current = messages?.[messages.length - 1]?.id ?? null;
  }, [messages]);

  // The server saves a reply's blocks into its message metadata, so once
  // the refetched message renders them the footer copy would be a second
  // set (two rows of quick replies, two cards) until the next send. Until
  // the footer copy goes, that saved reply holds back its own copy.
  const heldReplyId =
    streamBlocks.length > 0 &&
    lastAssistantMessageId !== null &&
    lastAssistantMessageId !== streamBlocksBaseline &&
    messageBlocks.has(lastAssistantMessageId)
      ? lastAssistantMessageId
      : null;

  // A fast refetch used to swap in the saved copy, which never animates,
  // before the footer copy's entrance played, so the blocks just appeared.
  useEffect(() => {
    if (!streamBlocksEntering) return;
    const timer = setTimeout(
      () => setStreamBlocksEntering(false),
      blockEntranceTotalMs(streamBlocks),
    );
    return () => clearTimeout(timer);
  }, [streamBlocksEntering, streamBlocks]);

  // Hand the blocks over to the saved copy during render (derived-state
  // cleanup, not an effect); emptying streamBlocks makes heldReplyId null,
  // which ends the re-render.
  if (heldReplyId !== null && (reducedMotion || !streamBlocksEntering)) {
    setStreamBlocks([]);
  }

  // Show the interim transcript in the field while hands-free listens. Only
  // hands-free: the recognizer is shared, and the field mic dictates through
  // its own hook (owner 2026-12-15: like Apple's dictation), so outside the
  // loop this would copy its words over what was typed.
  useEffect(() => {
    if (
      hasVoice &&
      handsFreePhaseRef.current !== "off" &&
      isListening &&
      transcript
    ) {
      setInputText(transcript);
      // Send warm-up for interim transcript
      if (isCoachPro) {
        warmUpHook.sendWarmUp(transcript);
      }
    }
  }, [
    hasVoice,
    handsFreePhaseRef,
    isListening,
    transcript,
    isCoachPro,
    warmUpHook,
    setInputText,
  ]);

  // A meal photo sent from the message box (Coach roadmap S1). The server
  // stores the turn and its reply (a food card) in one request, so there is
  // no stream: show the user's turn, upload, then refetch.
  // True while a typed send is still creating its conversation: no rendered
  // state shows that yet, and a photo started then would create a second one.
  const startingTurnRef = useRef(false);
  // The same fact as state, for the host: it holds its thread controls while
  // the first send is still creating the conversation (and while Regenerate
  // is deleting the last exchange), not only once the reply streams.
  const [isStartingTurn, setIsStartingTurn] = useState(false);
  const setStartingTurn = useCallback((starting: boolean) => {
    startingTurnRef.current = starting;
    setIsStartingTurn(starting);
  }, []);
  // The pending "Looking at your photo" announcement, so a send that never
  // starts (the conversation could not be created) or an unmount cancels it.
  const photoAnnounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );
  // After a photo send the server never answered: the poll that looks for
  // the saved turn, and where the thread stood, so the card's late arrival
  // can clear the "may not have gone through" line and be announced.
  const photoPollCancelRef = useRef<(() => void) | null>(null);
  const unconfirmedPhotoRef = useRef<{
    convId: number;
    lastAssistantId: number | null;
  } | null>(null);
  const stopPhotoFollowUp = useCallback(() => {
    photoPollCancelRef.current?.();
    photoPollCancelRef.current = null;
    unconfirmedPhotoRef.current = null;
  }, []);
  // Ends with the component, and with the thread it belongs to.
  useEffect(() => stopPhotoFollowUp, [conversationId, stopPhotoFollowUp]);
  useEffect(() => {
    const pending = unconfirmedPhotoRef.current;
    if (!pending || pending.convId !== conversationId) return;
    if (
      lastAssistantMessageId === null ||
      lastAssistantMessageId === pending.lastAssistantId
    ) {
      return;
    }
    // The card arrived after all.
    stopPhotoFollowUp();
    // The line was true until this message arrived.
    setStreamingError(null);
    const reply = messages?.[messages.length - 1];
    AccessibilityInfo.announceForAccessibility(
      getStreamFinishAnnouncement(reply?.content ?? "", "", Platform.OS),
    );
  }, [lastAssistantMessageId, conversationId, messages, stopPhotoFollowUp]);
  const cancelPhotoAnnouncement = useCallback(() => {
    if (photoAnnounceTimerRef.current) {
      clearTimeout(photoAnnounceTimerRef.current);
      photoAnnounceTimerRef.current = null;
    }
  }, []);
  useEffect(() => cancelPhotoAnnouncement, [cancelPhotoAnnouncement]);
  // Whether the turn on its way is a scanned barcode (else a photo).
  const [sendingBarcode, setSendingBarcode] = useState(false);
  const { sendFrom, isSendingPhoto, isPhotoBusy } = useCoachPhotoSend({
    disabled: isStreaming || isListening,
    canStart: () => !startingTurnRef.current,
    openingBriefForm:
      !conversationId && openingBrief ? openingBrief.form : undefined,
    onPickFailure: (message) => toast.error(message),
    // A voice hand-off held by the picker goes once it closes, even when
    // the user backed out (that changes no state here).
    onIdle: () => setHandoffTick((tick) => tick + 1),
    openScanner: () => navigation.navigate("CoachBarcodeScan"),
    onStart: (kind) => {
      stopHandsFree();
      const isBarcode = kind === "barcode";
      setSendingBarcode(isBarcode);
      stopPhotoFollowUp();
      sentTurnRef.current = null;
      turnEpochRef.current += 1;
      createdConvRef.current = null;
      followLatest();
      setPendingSave(null);
      setOptimisticAfter(lastSavedIdRef.current);
      setOptimisticMessage(
        isBarcode ? COACH_BARCODE_USER_TEXT : COACH_PHOTO_USER_TEXT,
      );
      setStreamBlocks([]);
      setStreamingError(null);
      setIsAtDailyLimit(false);
      ttsStop();
      // The photo and scan paths have no stream to announce their start.
      // Delayed so it is not lost under the camera or picker closing.
      cancelPhotoAnnouncement();
      photoAnnounceTimerRef.current = setTimeout(
        () =>
          AccessibilityInfo.announceForAccessibility(
            isBarcode ? "Looking up that barcode" : "Looking at your photo",
          ),
        500,
      );
    },
    ensureConversation: async () => {
      if (conversationId) return conversationId;
      try {
        const created = await onCreateConversation();
        createdConvRef.current = {
          convId: created,
          epoch: turnEpochRef.current,
        };
        return created;
      } catch {
        cancelPhotoAnnouncement();
        setOptimisticMessage(null);
        setStreamingError("Couldn't start the conversation. Please try again.");
        return null;
      }
    },
    onSettled: async (convId, failure, sentBrief, replyText) => {
      // An upload that ends inside the delay (offline, a fast refusal) must
      // not announce "Looking at your photo" over its own outcome.
      cancelPhotoAnnouncement();
      activeConvIdRef.current = convId;
      if (failure?.atDailyLimit) setIsAtDailyLimit(true);
      else if (failure?.message) setStreamingError(failure.message);
      // Refetch on failure too: the server may have stored the turn before
      // the response was lost.
      const epoch = turnEpochRef.current;
      await queryClient
        .invalidateQueries({ queryKey: chatMessagesKey(convId) })
        .catch(() => undefined);
      if (turnEpochRef.current === epoch) setOptimisticMessage(null);
      // Either limit refuses before the route writes anything, so a
      // conversation this send created is still empty: hand it back.
      if (failure?.storedNothing && turnEpochRef.current === epoch) {
        const discard = refusedNewConversation({
          convId,
          created: createdConvRef.current,
          epoch,
          messages:
            queryClient.getQueryData<ChatMessage[]>(chatMessagesKey(convId)) ??
            [],
        });
        if (discard !== null) {
          createdConvRef.current = null;
          onRefusedNewConversation?.(discard);
        }
      }
      // A failure is announced by the error line or the limit banner.
      if (failure) {
        // The server never answered, so it may still be analysing the photo
        // (the send has no reply until that is done). Keep looking for the
        // saved turn, so the card appears instead of the user resending.
        if (failure.maybeSaved) {
          stopPhotoFollowUp();
          unconfirmedPhotoRef.current = {
            convId,
            lastAssistantId: lastAssistantIdRef.current,
          };
          photoPollCancelRef.current = pollUntilTurnSettled(
            queryClient,
            chatMessagesKey(convId),
          );
        }
        // The server saves the brief and clears its reminders before the
        // daily-limit check, so a failed first send may still have used it.
        if (sentBrief) {
          void queryClient.invalidateQueries({
            queryKey: PENDING_REMINDERS_KEY,
          });
          void queryClient.invalidateQueries({ queryKey: COACH_BRIEF_KEY });
        }
        return;
      }
      // The photo path has no stream, so nothing else says the reply is here.
      // After the refetch, so the reply is on screen when it is spoken. As
      // for a typed turn: VoiceOver hears the reply, TalkBack a short cue.
      if (turnEpochRef.current === epoch) {
        AccessibilityInfo.announceForAccessibility(
          getStreamFinishAnnouncement(replyText ?? "", "", Platform.OS),
        );
      }
      if (sentBrief) {
        // The server saved the brief and cleared its reminders.
        void queryClient.invalidateQueries({ queryKey: PENDING_REMINDERS_KEY });
        void queryClient.invalidateQueries({ queryKey: COACH_BRIEF_KEY });
      } else {
        onMessageSent?.();
      }
    },
  });

  // What the host is told (audit 2026-11-24, M24). The camera or picker
  // being open is not part of it: the thread bar is covered then.
  useEffect(() => {
    onTurnBusyChange?.(isStreaming || isSendingPhoto || isStartingTurn);
  }, [isStreaming, isSendingPhoto, isStartingTurn, onTurnBusyChange]);

  // The one busy rule for every way a turn can start (audit 2026-11-24,
  // M20/M22/M53). Read at call time: the two refs change without a render.
  const turnBlocked = useCallback(
    () =>
      turnStartBlocked({
        isStreaming,
        isSendingPhoto,
        photoBusy: isPhotoBusy(),
        startingTurn: startingTurnRef.current,
      }),
    [isStreaming, isSendingPhoto, isPhotoBusy],
  );

  const handleSend = useCallback(
    // regenerateOf: Regenerate's resend, which replaces that saved question.
    // handoff: a voice call's hand-off (V3), for the error path.
    async (text?: string, regenerateOf?: number, handoff?: HandoffSend) => {
      // onPress/onSubmitEditing invoke this with an event object, not a string — only trust an explicit string arg (quick replies, voice).
      const content = (
        typeof text === "string" ? text : inputTextRef.current
      ).trim();
      // Covers the time the camera or picker is open, before isSendingPhoto
      // is set (a voice transcript can still finalize then), and the first
      // send that is still creating the conversation (a second tap on a
      // brief chip used to create a second conversation).
      const heard = heardSendRef.current;
      heardSendRef.current = false;
      if (!content || turnBlocked()) {
        // A heard turn that cannot be sent would leave the loop waiting for
        // a reply that is not coming. Any other refused send changes nothing.
        if (heard) stopHandsFree("error");
        return;
      }
      // Any send but the heard turn (a tap, a quick reply) is the user
      // taking over.
      if (!heard) stopHandsFree();

      // Only a tap or the return key buzzes. String callers (voice, quick
      // replies, retry, suggestion hand-off) get feedback from their trigger.
      if (typeof text !== "string") {
        haptics.impact(Haptics.ImpactFeedbackStyle.Light);
      }
      // A new turn ends the wait on an unanswered photo send.
      stopPhotoFollowUp();
      sentTurnRef.current = {
        text: content,
        lastSavedId: lastSavedIdRef.current,
        ...(regenerateOf !== undefined && { regenerateOf }),
        ...(handoff && { handoff }),
      };
      // A hand-off is the Coach's, not the user's: what they are typing
      // stays in the box, and the call's end line stays on screen.
      if (!handoff) {
        setInputText("");
        clearVoiceEndLine();
      }
      turnEpochRef.current += 1;
      createdConvRef.current = null;
      // Sending brings the user back to the conversation's end, even if
      // they had scrolled up to reread.
      followLatest();
      setPendingSave(null);
      setOptimisticAfter(lastSavedIdRef.current);
      setOptimisticMessage(content);
      setStreamBlocks([]);
      setStreamingError(null);
      setIsAtDailyLimit(false);
      ttsStop();

      let convId = conversationId;
      // Only the send that creates the conversation carries the brief form.
      const briefForm = !convId && openingBrief ? openingBrief.form : undefined;
      if (!convId) {
        setStartingTurn(true);
        try {
          convId = await onCreateConversation();
          createdConvRef.current = {
            convId,
            epoch: turnEpochRef.current,
          };
        } catch {
          setStartingTurn(false);
          // The input was already cleared and the optimistic bubble was
          // already shown above — a bare catch here left the user with no
          // feedback and their typed message gone. Restore what they typed
          // so they can retry without retyping, and surface the failure via
          // the same InlineError surface used for stream/retry failures.
          setOptimisticMessage(null);
          setInputText(content);
          setStreamingError(
            "Couldn't start the conversation. Please try again.",
          );
          stopHandsFree("error");
          return;
        }
      }

      setStartingTurn(false);
      activeConvIdRef.current = convId;
      const currentWarmUpId = isCoachPro ? warmUpHook.getWarmUpId() : null;
      const live = latestLiveWriteCard(writeCardLists);
      const liveEdits = live
        ? writeCardEditsRef.current[live.cardId]
        : undefined;
      // Taps on this conversation's saved cards only, and never a
      // position that may not be the stored one.
      const cardTaps = takeCardTaps((id) => alignedBlockIds.has(id));
      startStream(convId, content, {
        warmUpId: currentWarmUpId,
        ...(briefForm && { openingBrief: briefForm }),
        writeCards: true,
        ...(live &&
          liveEdits && { liveCard: { cardId: live.cardId, edits: liveEdits } }),
        ...(regenerateOf !== undefined && { regenerateOf }),
        ...(cardTaps.length > 0 && { cardTaps }),
      });
      warmUpHook.reset();
      if (briefForm) {
        // The server clears reminders after saving the brief; clearing them
        // from here too would race it and drop the reminder from that copy.
        briefSendRef.current = true;
      } else {
        onMessageSent?.();
      }
    },
    [
      stopHandsFree,
      openingBrief,
      // inputText intentionally excluded — handleSend reads the latest value
      // from inputTextRef instead so its identity (and every callback that
      // transitively depends on it: handleRetry, handleBlockAction,
      // handleQuickReply, renderItem) stays stable across keystrokes.
      turnBlocked,
      setStartingTurn,
      stopPhotoFollowUp,
      conversationId,
      onCreateConversation,
      warmUpHook,
      isCoachPro,
      ttsStop,
      startStream,
      onMessageSent,
      setInputText,
      haptics,
      followLatest,
      writeCardLists,
      alignedBlockIds,
      clearVoiceEndLine,
    ],
  );

  // A voice hand-off goes out through the chat's own send, as soon as the
  // turn is free (turnBlocked changes when a reply or photo ends). It is
  // never dropped by the busy rule, as a tap would be.
  useEffect(() => {
    const next = handoffQueueRef.current[0];
    if (!next || turnBlocked()) return;
    handoffQueueRef.current.shift();
    void handleSend(next.content, next.regenerateOf, next);
  }, [handoffTick, turnBlocked, isStartingTurn, handleSend]);

  // Auto-send when speech finalizes — hands-free only (see the interim
  // effect above); the field mic dictates and never sends.
  useEffect(() => {
    if (
      hasVoice &&
      handsFreePhaseRef.current !== "off" &&
      isFinal &&
      transcript
    ) {
      // The loop's effect runs before this one and has already moved to
      // "thinking" for a turn it heard.
      heardSendRef.current = handsFreePhaseRef.current === "thinking";
      void handleSend(transcript);
    }
  }, [isFinal]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleRetry = useCallback(async () => {
    // turnBlocked: Regenerate during a photo upload used to delete the last
    // exchange and then have its resend refused.
    if (!messages || messages.length < 2 || showLiveReply || turnBlocked()) {
      return;
    }
    const lastMsg = messages[messages.length - 1];
    if (lastMsg.role !== "assistant") return;
    const lastUserMsg = [...messages].reverse().find((m) => m.role === "user");
    // A photo turn's text is a placeholder; there is nothing to resend.
    if (!lastUserMsg || isPhotoTurnText(lastUserMsg.content)) return;

    // Nothing else may start a turn (a photo, a second tap) while the two
    // rows are taken off the screen. Set before the first await.
    setStartingTurn(true);
    // Both rows leave the screen: a cached copy left here would show the
    // question twice while the reply regenerates. The server removes them
    // itself, in the same step that admits the resend (regenerateOf), so a
    // refused resend (the daily limit, a lost connection) leaves the
    // exchange saved and the error path's re-read brings it back. For a free
    // user the redo is free: their last message of the day keeps its reply
    // (owner decision 2026-11-30).
    await removeExchangeForRetry(queryClient, chatMessagesKey(conversationId), [
      lastMsg.id,
      lastUserMsg.id,
    ]);
    setStartingTurn(false);
    void handleSend(lastUserMsg.content, lastUserMsg.id);
  }, [
    messages,
    showLiveReply,
    conversationId,
    queryClient,
    handleSend,
    turnBlocked,
    setStartingTurn,
  ]);

  // Auto-send a message the host hands in (Weekly Report's "Ask coach").
  // One a busy turn would refuse is not reported sent — the host keeps it —
  // and goes out when the turn ends (turnBlocked changes then). The ref
  // sends each message once, even if the host never clears it; it resets
  // when the prop clears, so the same text can come again later.
  const initialSentRef = useRef<string | null>(null);
  useEffect(() => {
    if (!initialMessage) {
      initialSentRef.current = null;
      return;
    }
    if (initialSentRef.current === initialMessage || turnBlocked()) return;
    initialSentRef.current = initialMessage;
    void handleSend(initialMessage);
    onInitialMessageSent?.();
  }, [initialMessage, turnBlocked]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleBlockAction = useCallback(
    (action: Record<string, unknown>) => {
      if (action.type === "log_food") {
        // Re-sending "Please log: …" only drew another unsaved proposal from
        // the coach's log tool, which pointed back at Quick Log — a loop.
        // Open Quick Log with the food filled in instead.
        navigation.navigate("QuickLog", {
          initialText: action.description as string,
        });
      } else if (action.type === "navigate") {
        const screen = action.screen as string;
        const params = action.params as Record<string, unknown> | undefined;
        // Typed screen-specific branches — each call uses a literal screen name
        // so TypeScript verifies params against RootStackParamList per screen.
        // Params are Zod-validated upstream via NAVIGABLE_SCREENS enum.
        switch (screen) {
          case "NutritionDetail":
            // This `as` cast remains necessary: `params` is typed
            // Record<string, unknown> | undefined, and TypeScript cannot
            // statically narrow that to a discriminated-union arm no matter
            // what a runtime check proves. What changed (P3-2026-08-16):
            // shared/schemas/coach-blocks.ts's validateNavigateParams now
            // reassigns val.params to the parsed/stripped result, so an
            // illegal `{ itemId, barcode }` pair is stripped down to
            // `{ barcode }` before this action ever reaches here — the
            // runtime shape is now trustworthy, only the TYPE-level
            // narrowing still needs this boundary cast.
            navigation.navigate(
              "NutritionDetail",
              params as RootStackParamList["NutritionDetail"],
            );
            break;
          case "CookMode":
            // Cook mode reads its steps aloud with its own voice.
            ttsStop();
            navigation.navigate(
              "CookMode",
              params as RootStackParamList["CookMode"],
            );
            break;
          case "FeaturedRecipeDetail":
            navigation.navigate(
              "FeaturedRecipeDetail",
              params as RootStackParamList["FeaturedRecipeDetail"],
            );
            break;
          case "RecipeChat":
            navigation.navigate(
              "RecipeChat",
              params as RootStackParamList["RecipeChat"],
            );
            break;
          case "Scan":
            navigation.navigate("Scan", params as RootStackParamList["Scan"]);
            break;
          // The "*Modal" cases are the AI's screen names (NAVIGABLE_SCREENS,
          // also stored in past messages), not route names: they open the
          // Coach-stack copies, whose list/cookbook links resolve (a root-
          // modal copy dropped them).
          case "RecipeBrowserModal":
            navigation.navigate(
              "RecipeBrowser",
              params as ChatStackParamList["RecipeBrowser"],
            );
            break;
          case "QuickLog":
            navigation.navigate("QuickLog");
            break;
          case "DailyNutritionDetail":
            navigation.navigate("DailyNutritionDetail");
            break;
          case "GoalSetup":
            navigation.navigate("GoalSetup");
            break;
          case "GroceryListsModal":
            navigation.navigate("GroceryLists");
            break;
          case "PantryModal":
            navigation.navigate("Pantry");
            break;
          case "CookbookListModal":
            navigation.navigate("CookbookList");
            break;
        }
      } else if (action.type === "add_meal_plan") {
        // Pass the AI-generated meal plan data through to the recipe browser
        const planDays = parsePlanDays(action.plan);
        navigation.navigate("RecipeBrowser", { planDays });
      } else if (action.type === "add_grocery_list") {
        navigation.navigate("GroceryLists");
      } else if (action.type === "set_goal") {
        navigation.navigate("GoalSetup");
      } else if (action.type === "add_allergy") {
        // The editor asks for the severity; nothing is saved until the user
        // picks one. The allergen id is schema-checked upstream.
        navigation.navigate("EditDietaryProfile", {
          addAllergen: action.allergen as AllergenId,
        });
      }
    },
    [navigation, ttsStop],
  );

  const handleQuickReply = useCallback(
    (message: string, blockKey?: string) => {
      // Before the chip row or form is marked used: a tap that cannot send
      // must leave it in place.
      if (turnBlocked()) return;
      if (blockKey) {
        setUsedQuickReplies((prev) => new Set(prev).add(blockKey));
      }
      void handleSend(message);
    },
    [handleSend, turnBlocked],
  );

  // A finder tap sends its visible label as the message, with the action.
  const handleFinderAction = useCallback(
    (action: FinderAction, label: string) => {
      if (turnBlocked() || !conversationId) return;
      if (planUnknown && finderActionNeedsPlan(action.type)) {
        recheckPlan();
        return;
      }
      // Same tap feedback as RecipeChef's finder handler.
      haptics.impact(Haptics.ImpactFeedbackStyle.Light);
      stopPhotoFollowUp();
      sentTurnRef.current = null;
      turnEpochRef.current += 1;
      // Sending brings the user back to the conversation's end, even if
      // they had scrolled up to reread.
      followLatest();
      setPendingSave(null);
      setOptimisticAfter(lastSavedIdRef.current);
      setOptimisticMessage(label);
      setStreamBlocks([]);
      setStreamingError(null);
      setIsAtDailyLimit(false);
      ttsStop();
      stopHandsFree();
      activeConvIdRef.current = conversationId;
      startStream(conversationId, label, {
        finderAction: action,
        writeCards: true,
      });
      onMessageSent?.();
    },
    [
      turnBlocked,
      stopHandsFree,
      stopPhotoFollowUp,
      conversationId,
      planUnknown,
      recheckPlan,
      haptics,
      ttsStop,
      startStream,
      onMessageSent,
      followLatest,
    ],
  );

  // The adjust card's choices by flowId, so a card row that remounts (the
  // list virtualizes rows scrolled out of view) keeps what the user picked.
  const [adjustChoices] = useState<AdjustChoicesStore>(() => new Map());

  const handleOpenFinderItem = useCallback(
    (item: FinderItem) => {
      // Ideas have no detail screen — they are made ("Make this mine").
      const params = finderItemNavParams(item);
      if (!params) return;
      navigation.navigate("FeaturedRecipeDetail", params);
    },
    [navigation],
  );

  // "Make this mine" on an idea card; a 410 retires this list's cards.
  const handleMakeFinderItem = useCallback(
    (item: FinderItem, flowId: string) =>
      makeFinderItem(item.id, () =>
        setExpiredFinderFlowIds((prev) => new Set(prev).add(flowId)),
      ),
    [makeFinderItem],
  );

  const openUpgrade = useCallback(() => setShowUpgrade(true), []);

  /** Resolves the saved community recipe id, or null if nothing was saved. */
  const handleSaveGeneratedRecipe = useCallback(
    async (messageId: number): Promise<number | null> => {
      const known = savedRecipeIds.get(messageId);
      if (known !== undefined) return known;
      if (!conversationId || savingRecipeMessageId !== null) return null;
      setSavingRecipeMessageId(messageId);
      try {
        const saved = await saveRecipeFromChat({ conversationId, messageId });
        setSavedRecipeIds((prev) => new Map(prev).set(messageId, saved.id));
        if (saved.savedItemStatus === "limit_reached") {
          // info toasts are silent — the save still succeeded.
          haptics.notification(Haptics.NotificationFeedbackType.Success);
          toast.info(SAVED_ITEMS_FULL_MESSAGE);
        } else {
          toast.success("Recipe saved");
        }
        return saved.id;
      } catch {
        // useSaveRecipeFromChat has no silentError: the global net toasts it.
        haptics.notification(Haptics.NotificationFeedbackType.Error);
        return null;
      } finally {
        setSavingRecipeMessageId(null);
      }
    },
    [
      conversationId,
      savingRecipeMessageId,
      savedRecipeIds,
      saveRecipeFromChat,
      haptics,
      toast,
    ],
  );

  // The card's heart (ruling 2026-09-29): toggles the saved copy; on an
  // unsaved recipe it saves first, then favourites without ever toggling off.
  const handleFavouriteGeneratedRecipe = useCallback(
    async (messageId: number, savedRecipeId: number | null) => {
      if (savedRecipeId !== null) {
        toggleFavourite({ recipeId: savedRecipeId, recipeType: "community" });
        return;
      }
      const id = await handleSaveGeneratedRecipe(messageId);
      if (id === null) return;
      try {
        await addFavourite({ recipeId: id, recipeType: "community" });
      } catch {
        // useToggleFavouriteRecipe surfaces its own failures; the save stands.
      }
    },
    [toggleFavourite, handleSaveGeneratedRecipe, addFavourite],
  );

  const finderContext = useMemo<FinderContext>(
    () => ({
      lockedButtons: finderLocks,
      onAction: handleFinderAction,
      onLockedButton: openUpgrade,
      onOpenItem: handleOpenFinderItem,
      onMakeItem: handleMakeFinderItem,
      makingItemId: makingFinderItemId,
      expiredFlowIds: expiredFinderFlowIds,
    }),
    [
      finderLocks,
      handleFinderAction,
      openUpgrade,
      handleOpenFinderItem,
      handleMakeFinderItem,
      makingFinderItemId,
      expiredFinderFlowIds,
    ],
  );

  const handleSaveRecipeRow = useCallback(
    (messageId: number) => void handleSaveGeneratedRecipe(messageId),
    [handleSaveGeneratedRecipe],
  );

  // Open a card full height, and pin one living card (Coach roadmap M1).
  const cardSurfaces = useCoachCardSurfaces(conversationId);
  const cardSurfacesContext = cardSurfaces.surfaces;
  const pinnedCard = cardSurfaces.pinned;

  const renderItem = useCallback(
    ({ item }: { item: ChatListItem }) => {
      if (item.type === "message") {
        const msg = item.message;
        const view = deriveMessageView(msg, {
          savedBlocks: lockedMessageBlocks.get(msg.id),
          heldReplyId,
          showLiveReply,
          lastAssistantMessageId,
          savedRecipeIds,
          lastUserText,
        });
        return (
          <CoachMessageRow
            message={msg}
            view={view}
            isSpeaking={
              view.isAssistant && speakingMessageId === msg.id && isSpeaking
            }
            onSpeak={hasVoice ? ttsSpeak : undefined}
            showLiveReply={showLiveReply}
            isActive={!showLiveReply && msg.id === lastAssistantMessageId}
            usedQuickReplies={usedQuickReplies}
            onBlockAction={handleBlockAction}
            onQuickReply={handleQuickReply}
            onCardTap={handleCardTap}
            finder={finderContext}
            adjustChoices={adjustChoices}
            writeCardEdits={editsForBlocks(view.blocksForMsg, writeCardEdits)}
            onWriteCardEdit={handleWriteCardEdit}
            generated={generatedRecipes.get(msg.id)}
            isSavingRecipe={savingRecipeMessageId === msg.id}
            isRecipeFavourited={
              view.savedRecipeId !== null &&
              !!favouriteIds?.ids.some(
                (f) =>
                  f.recipeId === view.savedRecipeId &&
                  f.recipeType === "community",
              )
            }
            onSaveRecipe={handleSaveRecipeRow}
            onFavouriteRecipe={handleFavouriteGeneratedRecipe}
            onRetry={handleRetry}
            surfaces={cardSurfacesContext}
            pinnedBlockIndex={
              pinnedCard?.messageId === msg.id ? pinnedCard.blockIndex : null
            }
          />
        );
      }

      if (item.type === "optimistic") {
        return <ChatBubble role="user" content={item.content} animateEntry />;
      }

      return null;
    },
    [
      handleBlockAction,
      handleQuickReply,
      handleRetry,
      lastUserText,
      handleWriteCardEdit,
      handleCardTap,
      lockedMessageBlocks,
      writeCardEdits,
      showLiveReply,
      isSpeaking,
      speakingMessageId,
      ttsSpeak,
      lastAssistantMessageId,
      heldReplyId,
      finderContext,
      adjustChoices,
      generatedRecipes,
      savingRecipeMessageId,
      handleSaveRecipeRow,
      handleFavouriteGeneratedRecipe,
      favouriteIds,
      usedQuickReplies,
      savedRecipeIds,
      hasVoice,
      cardSurfacesContext,
      pinnedCard,
    ],
  );

  const streamingFooter = useMemo(
    () =>
      showLiveReply || isSendingPhoto || streamBlocks.length > 0 ? (
        <LiveStreamingBubble
          textStore={textStore}
          statusOverride={
            isSendingPhoto
              ? sendingBarcode
                ? "Looking up that barcode..."
                : "Looking at your photo..."
              : null
          }
          isStreaming={showLiveReply || isSendingPhoto}
          streamBlocks={lockedStreamBlocks}
          writeCardEdits={writeCardEdits}
          onWriteCardEdit={handleWriteCardEdit}
          onBlockAction={handleBlockAction}
          onQuickReply={handleQuickReply}
          ttsSpeak={hasVoice ? ttsSpeak : undefined}
          isSpeaking={isSpeaking}
          speakingMessageId={speakingMessageId}
        />
      ) : null,
    [
      showLiveReply,
      isSendingPhoto,
      sendingBarcode,
      textStore,
      streamBlocks,
      lockedStreamBlocks,
      writeCardEdits,
      handleWriteCardEdit,
      handleBlockAction,
      handleQuickReply,
      ttsSpeak,
      isSpeaking,
      speakingMessageId,
      hasVoice,
    ],
  );

  // Shown in place of an empty thread when the history fetch failed, so a load
  // failure reads as a recoverable error rather than a wiped conversation.
  const historyErrorEmpty = useMemo(
    () =>
      showHistoryError ? (
        <View style={styles.historyError}>
          <InlineError message="Couldn’t load this conversation." />
          <Pressable
            onPress={() => void refetchMessages()}
            style={({ pressed }) => [
              styles.historyRetryButton,
              pressed && { opacity: 0.7 },
            ]}
            accessibilityRole="button"
            accessibilityLabel="Retry loading conversation"
          >
            <Text style={[styles.historyRetryText, { color: theme.link }]}>
              ↺ Retry
            </Text>
          </Pressable>
        </View>
      ) : null,
    [showHistoryError, refetchMessages, theme.link],
  );

  // The free coach's starter prompts on an empty chat (full, or only the
  // teaching and Pro prompts under the opening brief). Coach Pro has its
  // own opening. Not while an open thread's messages are still loading.
  const showSuggestedPrompts =
    !isCoachPro &&
    !showHistoryError &&
    (conversationId === null || messages !== undefined) &&
    chatItems.length === 0 &&
    !showLiveReply &&
    !isSendingPhoto &&
    !isStartingTurn;
  const handlePromptSelect = useCallback(
    (prompt: string) => {
      // handleSend buzzes only for a tap on Send; this chip is a tap too.
      haptics.impact(Haptics.ImpactFeedbackStyle.Light);
      void handleSend(prompt);
    },
    [haptics, handleSend],
  );
  const handlePromptOpenCamera = useCallback(() => {
    navigation.navigate("Scan", { intent: "log" });
  }, [navigation]);

  useEffect(() => {
    return () => {
      abortStream();
      // Unmounting mid-answer makes the server settle the turn after we're
      // gone (refund or partial reply, H6) — mark the conversation stale so
      // the next view refetches it instead of serving the pre-settle cache.
      const convId = activeConvIdRef.current;
      if (convId !== null) markChatTurnStale(queryClient, convId);
    };
  }, [abortStream, queryClient]);

  const handleHandsFreePress = useCallback(() => {
    if (turnBlocked()) return;
    // A reply being read at a tap would be heard by the microphone.
    ttsStop();
    startHandsFree();
  }, [turnBlocked, ttsStop, startHandsFree]);

  // Voice calls (V3): the first call on this device shows who hears the
  // user's voice; "Start call" is remembered, "Not now" is not.
  const {
    confirm: confirmVoiceNotice,
    ConfirmationModal: VoiceNoticeModal,
    behindContentA11yProps,
  } = useConfirmationModal();
  const beginVoiceCall = useCallback(() => {
    // One voice at a time: no hands-free loop, reading or dictation under it.
    stopHandsFree();
    ttsStop();
    if (isListening) cancelListening();
    clearVoiceEndLine();
    void startVoice();
  }, [
    stopHandsFree,
    ttsStop,
    isListening,
    cancelListening,
    clearVoiceEndLine,
    startVoice,
  ]);
  const handleVoiceCallPress = useCallback(() => {
    if (turnBlocked()) return;
    void AsyncStorage.getItem(VOICE_NOTICE_SEEN_KEY)
      .catch(() => null)
      .then((seen) => {
        if (seen) {
          beginVoiceCall();
          return;
        }
        confirmVoiceNotice({
          ...VOICE_NOTICE,
          onConfirm: () => {
            void AsyncStorage.setItem(VOICE_NOTICE_SEEN_KEY, "1").catch(
              () => undefined,
            );
            beginVoiceCall();
          },
        });
      });
  }, [turnBlocked, beginVoiceCall, confirmVoiceNotice]);

  const handleChangeText = useCallback(
    (text: string) => {
      // Typing is the user taking over from hands-free.
      stopHandsFree();
      setInputText(text);
      if (isCoachPro) warmUpHook.sendTextWarmUp(text);
    },
    [isCoachPro, warmUpHook, setInputText, stopHandsFree],
  );

  // The message box (coach sheet slice 3, owner pick C 2026-12-15): "+" on
  // the left (the camera's three sources, and the voice call), the mic in
  // the field, and one orange button: hands-free at rest, Send while typing.
  // Coach Pro only; the free plan keeps its dictation mic and Send.
  const hasDraft = inputText.trim().length > 0;
  const controls = composerControls({
    isCoachPro: hasVoice,
    hasDraft,
    isListening,
    screenReaderEnabled,
    handsFreeOff: handsFreePhase === "off",
    voiceActive,
  });
  const composerBusy = isStreaming || isSendingPhoto || isListening;
  const plusItems = useMemo(
    () =>
      plusMenuItems({
        canScan: true,
        showVoiceCall:
          showVoiceButton && !voiceActive && handsFreePhase === "off",
      }),
    [showVoiceButton, voiceActive, handsFreePhase],
  );
  const handlePlusSelect = useCallback(
    (item: PlusMenuItem) => {
      if (item === "voice-call") handleVoiceCallPress();
      else void sendFrom(item);
    },
    [handleVoiceCallPress, sendFrom],
  );
  // Not in front (the sheet closed, a screen pushed over it): shut.
  const plusMenu = usePlusMenu(composerBusy || !isFocused);
  // The in-chat "+" menu has no Modal window: on Android the bars behind it
  // hide themselves from TalkBack while it is open (the list uses
  // behindPlusMenuA11y, which keeps the voice-call sheet's hiding too).
  const plusMenuBehind = plusMenu.open ? "no-hide-descendants" : "auto";
  // The camera is Coach Pro's: its reply is a write card.
  const leadingAdornment = isCoachPro ? (
    <CoachPlusButton
      items={plusItems}
      open={plusMenu.open}
      onToggle={plusMenu.toggle}
      buttonRef={plusMenu.buttonRef}
      disabled={composerBusy || !isFocused}
    />
  ) : null;
  // While hands-free runs the mic is its stop; otherwise it dictates. The
  // dictation hook exists only outside the loop, so it never reports the
  // loop's speech errors (the chat does, quietly for silence).
  const fieldAdornment = !controls.showMic ? null : handsFreePhase !== "off" ? (
    <CoachMicButton
      isListening={isListening}
      volume={volume}
      onPress={stopHandsFree}
    />
  ) : (
    <ProComposerMic
      text={inputText}
      setText={setInputText}
      stopWhen={isStreaming || isSendingPhoto || isStartingTurn}
    />
  );
  const orangeAdornment =
    controls.orange === "hands-free" ? (
      <CoachHandsFreeButton
        onPress={handleHandsFreePress}
        disabled={composerBusy}
      />
    ) : null;

  // The check-in answers show only while the field is focused (owner:
  // "they can appear when I click the text area").
  const [composerFocused, setComposerFocused] = useState(false);

  const prevIsAtDailyLimitRef = useRef(false);
  useEffect(() => {
    if (isAtDailyLimit && !prevIsAtDailyLimitRef.current) {
      if (Platform.OS === "ios") {
        AccessibilityInfo.announceForAccessibility(
          "Daily coaching limit reached",
        );
      }
    }
    prevIsAtDailyLimitRef.current = isAtDailyLimit;
  }, [isAtDailyLimit]);

  const limitBanner = useMemo(
    () =>
      isAtDailyLimit ? (
        <View style={styles.limitBanner} accessibilityLiveRegion="assertive">
          <Text style={[styles.limitText, { color: theme.textSecondary }]}>
            {"You’ve reached today’s coaching limit."}
          </Text>
          <Pressable
            style={({ pressed }) => [pressed && { opacity: 0.7 }]}
            onPress={() => setShowUpgrade(true)}
            accessibilityRole="button"
            accessibilityLabel="Upgrade to Coach Pro"
            hitSlop={16}
          >
            <Text style={[styles.limitCta, { color: theme.link }]}>
              Upgrade to Coach Pro
            </Text>
          </Pressable>
        </View>
      ) : null,
    [isAtDailyLimit, theme.textSecondary, theme.link],
  );

  // The voice call's end line, beside the limit line: local, never sent.
  const voiceEndText =
    voiceEndLine !== null && voiceEndLine.convId === conversationId
      ? voiceEndLine.text
      : null;
  const inlineBanner =
    voiceEndText !== null ? (
      <>
        <View style={styles.limitBanner}>
          <Text
            style={[styles.limitText, { color: theme.textSecondary }]}
            accessibilityLiveRegion="polite"
          >
            {voiceEndText}
          </Text>
        </View>
        {limitBanner}
      </>
    ) : (
      limitBanner
    );

  // Until the server's saved copy arrives with the conversation's messages,
  // the brief draws here; then it is an ordinary assistant message.
  const showBrief = !!openingBrief && (messages?.length ?? 0) === 0;
  const briefHeader = showBrief ? (
    <OpeningBrief
      brief={openingBrief.brief}
      onShown={openingBrief.onShown}
      onSend={(text) => void handleSend(text)}
      onQuickLog={() => {
        onReminderHandled?.();
        navigation.navigate("QuickLog");
      }}
      onDismiss={onDismissReminder}
      // The greeting only opens an empty chat; it goes with the first send.
      showGreeting={chatItems.length === 0}
      answersVisible={briefAnswersVisible({
        fieldFocused: composerFocused,
        screenReaderEnabled,
      })}
      onDrop={(id, message) => {
        // "Drop it": archive the commitment so it stops coming up, then tell
        // the coach. A failed archive still sends — the coach can follow up.
        void Promise.resolve(
          apiRequest("PATCH", `/api/coach/notebook/${id}`, {
            status: "archived",
          }),
        ).catch(() => undefined);
        void handleSend(message);
      }}
    />
  ) : null;

  const suggestedPrompts = showSuggestedPrompts ? (
    <SuggestedPrompts
      variant={showBrief ? "actions-only" : "full"}
      onSelect={handlePromptSelect}
      onOpenCamera={handlePromptOpenCamera}
      onUpgrade={openUpgrade}
    />
  ) : null;

  return (
    <CoachChatBase
      inputText={inputText}
      onChangeText={handleChangeText}
      onSend={handleSend}
      isStreaming={isStreaming || isSendingPhoto}
      inputAdornment={hasVoice ? orangeAdornment : null}
      fieldAdornment={hasVoice ? fieldAdornment : null}
      leadingAdornment={leadingAdornment}
      sendInField={isCoachPro || hasVoice}
      showSend={hasVoice ? controls.orange === "send" : undefined}
      onFieldFocusChange={setComposerFocused}
      persistentAdornment={
        hasVoice ? null : (
          <FreeComposerMic
            text={inputText}
            setText={setInputText}
            stopWhen={isStreaming || isSendingPhoto || isStartingTurn}
          />
        )
      }
      // Multiline like RecipeChef and the Coach overlay: iOS offered no Paste
      // in the single-line input's long-press menu (user report 2026-09-30).
      // Return still sends.
      multilineInput
      submitOnReturn
      inputBarAlign="flex-end"
      streamingError={streamingError}
      inlineBanner={
        <>
          {cardSurfaces.pinned ? (
            <PinnedCardStrip
              block={cardSurfaces.pinned.block}
              onOpen={cardSurfaces.openPinned}
              onUnpin={cardSurfaces.unpin}
            />
          ) : null}
          {inlineBanner}
        </>
      }
      inputBarStyle={inputBarStyle}
      keyboardVerticalOffset={keyboardVerticalOffset}
    >
      <FlatList
        {...FLATLIST_DEFAULTS}
        {...behindContentA11yProps}
        importantForAccessibility={behindPlusMenuA11y(
          behindContentA11yProps.importantForAccessibility,
          plusMenu.open,
        )}
        ref={listRef}
        testID="coach-thread"
        data={chatItems}
        keyExtractor={(item) => item.id}
        renderItem={renderItem}
        extraData={usedQuickReplies}
        ListHeaderComponent={briefHeader ?? undefined}
        ListFooterComponent={streamingFooter ?? undefined}
        ListEmptyComponent={historyErrorEmpty ?? suggestedPrompts ?? undefined}
        style={styles.messageList}
        // A new chat's brief fills the empty thread: the greeting lockup
        // mid-screen, its message sitting right on the composer (no list
        // padding under it, not visible to the FlatList mock: checked on the
        // simulator).
        contentContainerStyle={[
          styles.messageContent,
          showBrief && chatItems.length === 0 && styles.briefContent,
        ]}
        ListHeaderComponentStyle={
          showBrief && chatItems.length === 0 ? styles.fillContent : undefined
        }
        keyboardShouldPersistTaps="handled"
        // Follow a streaming reply only while the user is at the bottom;
        // scrolling up to reread stops it and offers the jump button.
        onContentSizeChange={stickToBottom.onContentSizeChange}
        onScroll={stickToBottom.onScroll}
        onScrollBeginDrag={stickToBottom.onScrollBeginDrag}
        onScrollEndDrag={stickToBottom.onScrollEndDrag}
        onMomentumScrollBegin={stickToBottom.onMomentumScrollBegin}
        onMomentumScrollEnd={stickToBottom.onMomentumScrollEnd}
        onLayout={stickToBottom.onLayout}
        scrollEventThrottle={32}
      />
      <CoachHandsFreeBar
        phase={handsFreePhase}
        onStop={stopHandsFree}
        importantForAccessibility={plusMenuBehind}
      />
      <CoachVoiceCallBar
        status={voiceState.status}
        minutesLeft={voiceState.minutesLeft}
        onStop={stopVoice}
        importantForAccessibility={plusMenuBehind}
      />
      {/* Always mounted, as every confirmation host: an open sheet that
          unmounted would never report its dismissal, and the chat would
          stay hidden from screen readers. */}
      <VoiceNoticeModal />
      {/* Under the open "+" menu it would be reachable by TalkBack. */}
      <JumpToLatestButton
        visible={stickToBottom.showJumpToLatest && !plusMenu.open}
        onPress={stickToBottom.jumpToLatest}
      />
      {/* Over the messages, pinned to the box's top edge: drawn in the chat,
          not a Modal, so the keyboard stays up (owner 2026-12-15). */}
      {isCoachPro ? (
        <CoachPlusMenu
          open={plusMenu.open}
          items={plusItems}
          onSelect={handlePlusSelect}
          onClose={plusMenu.close}
        />
      ) : null}
      <CoachCardSheet
        sheetRef={cardSurfaces.sheetRef}
        target={cardSurfaces.sheetTarget}
        onAction={handleBlockAction}
        onCardTap={handleCardTap}
      />
      <UpgradeModal
        visible={showUpgrade}
        onClose={() => setShowUpgrade(false)}
        onUpgrade={() => setIsAtDailyLimit(false)}
      />
    </CoachChatBase>
  );
}

/**
 * The composer mic without Coach Pro (owner ruling 2026-11-30): dictation
 * that fills the box, appending to what was typed, and never sends. Its own
 * component so the speech hook mounts only for this plan; it stays beside the
 * send button (persistentAdornment), so the user can stop it once words land.
 */
function FreeComposerMic({
  text,
  setText,
  stopWhen,
}: {
  text: string;
  setText: (next: string) => void;
  /** A turn starting (reply, photo, new conversation) ends the capture. */
  stopWhen: boolean;
}) {
  const { isListening, volume, onPress } = useAppendVoiceInput({
    text,
    setText,
    maxLength: CHAT_MESSAGE_MAX_LENGTH,
    stopWhen,
  });
  return (
    <InlineMicButton
      isListening={isListening}
      volume={volume}
      onPress={onPress}
      disabled={stopWhen}
    />
  );
}

/**
 * Coach Pro's mic in the field: dictation like Apple's (owner 2026-12-15) —
 * the words are added to what was typed and the user sends.
 */
function ProComposerMic({
  text,
  setText,
  stopWhen,
}: {
  text: string;
  setText: (next: string) => void;
  stopWhen: boolean;
}) {
  const { isListening, volume, onPress } = useAppendVoiceInput({
    text,
    setText,
    maxLength: CHAT_MESSAGE_MAX_LENGTH,
    stopWhen,
  });
  return (
    <CoachMicButton
      isListening={isListening}
      volume={volume}
      onPress={onPress}
    />
  );
}

const styles = StyleSheet.create({
  messageList: { flex: 1 },
  messageContent: {
    padding: Spacing.md,
    paddingBottom: Spacing.lg,
  },
  fillContent: { flexGrow: 1 },
  briefContent: { flexGrow: 1, paddingBottom: Spacing.sm },
  historyError: {
    alignItems: "center",
    gap: Spacing.sm,
    paddingVertical: Spacing.lg,
  },
  historyRetryButton: {
    minWidth: 44,
    minHeight: 44,
    justifyContent: "center" as const,
    paddingVertical: 12,
    paddingHorizontal: Spacing.md,
  },
  historyRetryText: {
    fontFamily: FontFamily.semiBold,
    fontSize: 14,
    fontWeight: "600" as const,
  },
  limitBanner: {
    padding: Spacing.md,
    alignItems: "center" as const,
    gap: 4,
  },
  limitText: {
    fontFamily: FontFamily.regular,
    fontSize: 14,
    textAlign: "center" as const,
  },
  limitCta: {
    fontFamily: FontFamily.semiBold,
    fontSize: 14,
    fontWeight: "600" as const,
  },
});
