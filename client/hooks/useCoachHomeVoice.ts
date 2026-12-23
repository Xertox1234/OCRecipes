/**
 * Coach v2 home: the realtime voice call (roadmap V3), as today's Coach has
 * it behind its "+" menu. The call itself is `useCoachVoiceCall`; this wires
 * it to the home: who may see "Start a voice call", the first-call notice,
 * the Coach's written answers going out through the home's own send, the
 * timeline kept current while the call runs, and the one line at the end.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import AsyncStorage from "@react-native-async-storage/async-storage";

import { useConfirmationModal } from "@/components/ConfirmationModal";
import {
  COACH_VOICE_STATUS_KEY,
  VOICE_MESSAGES_POLL_MS,
  VOICE_NOTICE,
  VOICE_NOTICE_SEEN_KEY,
  endLineFor,
  endLineNeedsStatus,
  voiceButtonVisible,
  type HandoffSend,
  type VoiceCallStatus,
  type VoiceStatus,
} from "@/components/coach/coach-voice-utils";
import { useAccessibility } from "@/hooks/useAccessibility";
import { refreshCoachTimeline } from "@/hooks/useCoachTimeline";
import { fetchVoiceStatus, useCoachVoiceCall } from "@/hooks/useCoachVoiceCall";

const VOICE_CARD_CAPABILITY = { writeCards: true } as const;

export function useCoachHomeVoice({
  conversationId,
  isCoachPro,
  focused,
  turnBusy,
  sendHandoff,
  onEndLine,
}: {
  /** The main Coach conversation; null until it is known. */
  conversationId: number | null;
  isCoachPro: boolean;
  /** The home is on screen: a call never runs from under another screen. */
  focused: boolean;
  /** A typed, spoken or photo turn is in flight. */
  turnBusy: boolean;
  /** The home's own send; false when it refused (busy, no conversation). */
  sendHandoff: (send: HandoffSend) => Promise<boolean>;
  /** The one line a call leaves when it ends. */
  onEndLine: (text: string) => void;
}) {
  const queryClient = useQueryClient();
  const { screenReaderEnabled } = useAccessibility();

  // The Coach's written answers wait here for the turn to be free, then go
  // out one at a time through the home's send. Never dropped as busy.
  const queueRef = useRef<HandoffSend[]>([]);
  const [queueTick, setQueueTick] = useState(0);
  const enqueue = useCallback((send: HandoffSend) => {
    queueRef.current.push(send);
    setQueueTick((tick) => tick + 1);
  }, []);

  const {
    state,
    nativeReady,
    start: startCall,
    stop,
  } = useCoachVoiceCall({
    conversationId,
    cardCapability: VOICE_CARD_CAPABILITY,
    onHandoff: enqueue,
  });

  // Asked only where the call could show; the server answers the rest
  // (the switch, Coach Pro, AI sharing, health consent).
  const couldShow =
    isCoachPro &&
    !screenReaderEnabled &&
    nativeReady &&
    conversationId !== null;
  const { data: status } = useQuery({
    queryKey: COACH_VOICE_STATUS_KEY,
    queryFn: fetchVoiceStatus,
    enabled: couldShow,
    meta: { silentError: true },
  });
  const active = state.status === "connecting" || state.status === "live";
  const canCall =
    isCoachPro &&
    !active &&
    voiceButtonVisible({
      status,
      screenReaderEnabled,
      nativeReady,
      conversationId,
    });

  // The send changes every render; the queue runs only when a hand-off
  // arrives or the turn frees up, so a refused send is not retried in a loop.
  const sendRef = useRef(sendHandoff);
  useEffect(() => {
    sendRef.current = sendHandoff;
  });
  useEffect(() => {
    const next = queueRef.current[0];
    if (!next || turnBusy) return;
    queueRef.current.shift();
    void sendRef.current(next).then((sent) => {
      // Refused: back to the front, tried again once the turn changes.
      if (!sent) queueRef.current.unshift(next);
    });
  }, [queueTick, turnBusy]);

  // Leaving the home (another screen pushed, another tab) ends the call.
  useEffect(() => {
    if (!focused) stop();
  }, [focused, stop]);
  // A call belongs to the conversation it was placed in.
  useEffect(
    () => () => {
      stop();
      queueRef.current = [];
    },
    [conversationId, stop],
  );

  // The spoken turns and the Coach's cards reach the timeline while live.
  useEffect(() => {
    if (state.status !== "live") return;
    const timer = setInterval(
      () => void refreshCoachTimeline(queryClient),
      VOICE_MESSAGES_POLL_MS,
    );
    return () => clearInterval(timer);
  }, [state.status, queryClient]);

  // The end: one last refresh, and one line saying how the call ended.
  const prevStatus = useRef<VoiceCallStatus>("idle");
  const onEndLineRef = useRef(onEndLine);
  useEffect(() => {
    onEndLineRef.current = onEndLine;
  });
  useEffect(() => {
    const prev = prevStatus.current;
    prevStatus.current = state.status;
    const reason = state.endReason;
    if (state.status !== "ended" || prev === "ended" || !reason) return;
    void refreshCoachTimeline(queryClient);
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
    void statusAfter.then((after) => {
      const text = endLineFor(reason, { status: after });
      if (text === null) return;
      // Shown as a toast, which screen readers already hear.
      onEndLineRef.current(text);
    });
  }, [state.status, state.endReason, queryClient]);

  // The first call on this device says who hears the user's voice; "Start
  // call" is remembered, "Not now" is not.
  const {
    confirm,
    ConfirmationModal: VoiceNoticeModal,
    isOpen: noticeOpen,
  } = useConfirmationModal();
  const begin = useCallback(() => {
    if (turnBusy || active) return;
    void AsyncStorage.getItem(VOICE_NOTICE_SEEN_KEY)
      .catch(() => null)
      .then((seen) => {
        if (seen) {
          void startCall();
          return;
        }
        confirm({
          ...VOICE_NOTICE,
          onConfirm: () => {
            void AsyncStorage.setItem(VOICE_NOTICE_SEEN_KEY, "1").catch(
              () => undefined,
            );
            void startCall();
          },
        });
      });
  }, [turnBusy, active, startCall, confirm]);

  return {
    /** "Start a voice call" belongs in the "+" menu. */
    canCall,
    /** A call is connecting or live: the mic and composer step aside. */
    active,
    status: state.status,
    minutesLeft: state.minutesLeft,
    begin,
    stop,
    /** A refused Regenerate hand-off, queued again as a plain message. */
    resend: enqueue,
    VoiceNoticeModal,
    noticeOpen,
  };
}
