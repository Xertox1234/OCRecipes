import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  buildCoachStreamBody,
  type CoachStreamExtras,
} from "@/lib/coach-stream-body";
import { queryClient } from "@/lib/query-client";
import { tokenStorage } from "@/lib/token-storage";
import {
  handleChatStreamRefusal,
  openChatStream,
  pollChatTurnSettled,
} from "@/lib/chat-stream";
import { randomUuidV4 } from "@/lib/uuid";
import {
  stripCoachBlocksFence,
  stripCoachBlocksFenceIncremental,
  createFenceScanState,
  filterValidBlocks,
} from "@/components/coach/coach-chat-utils";
import {
  initialRevealState,
  nextReveal,
} from "@/components/coach/stream-reveal-utils";
import {
  enqueueStep,
  initialStepQueue,
  stepsSettled,
  tickSteps,
} from "@/components/coach/step-pacing-utils";
import {
  NO_PENDING_SLOTS,
  pendingSlots,
  type PendingSlot,
} from "@/components/coach/blocks/pending-card-utils";
import { coachRevealPacing, coachStepPacing } from "@/constants/animations";
import type { CoachBlock } from "@shared/schemas/coach-blocks";
import { SSE_TIMEOUT_MS } from "@shared/constants/sse";
import { dropJob, replyTopic, settleJob, startJob } from "@/lib/jobs";
import { noteCoachReplyFinished } from "@/hooks/useCoachUnreadReplies";

// Exported so tests can import and verify against them. How much text each
// tick reveals is decided by `nextReveal` (stream-reveal-utils.ts), tuned by
// `coachRevealPacing`.
export const HOLD_GATE_MS = 700;
export const DRAIN_INTERVAL_MS = 50;

// Termination ceilings. Order: server SSE_TIMEOUT_MS (shared/constants/sse.ts,
// enforced by server/routes/chat.ts) < STREAM_INACTIVITY_MS < XHR_TIMEOUT_MS.
// The server sends its own `{ error: "Response timeout" }` at SSE_TIMEOUT_MS,
// so on a live connection that graceful error always arrives first; these
// fire only on a dead or half-open one. Coach Pro now flushes a status event
// immediately when a tool round is detected — before the tools run — instead
// of deferring it to the next content chunk (see
// todos/archive/P3-2026-09-25-coach-pro-flush-tool-status-immediately.md), so
// a multi-round tool turn is no longer silent for the whole server budget.
// This constant is kept at the server budget anyway: tool execution itself
// has no explicit per-call timeout, so the wire can still legitimately go
// quiet for longer than a single OpenAI call's cap while a slow tool runs.
export const STREAM_INACTIVITY_MS = SSE_TIMEOUT_MS + 5_000;
// A backstop in case the JS timer is starved. On Android, xhr.timeout is an
// OkHttp total-call cap, not an idle one.
export const XHR_TIMEOUT_MS = STREAM_INACTIVITY_MS + 25_000;

/** The status before the server has named a step. */
export const THINKING_STATUS = "Thinking…";

/** What the live reply shows: the revealed text and the step line under it. */
export interface StreamTextSnapshot {
  content: string;
  status: string;
  /** The tool behind `status`; null when it has none. */
  tool: string | null;
  /**
   * Coach roadmap C4: one slot per card the reply's `blocks` event brought,
   * for the outlines shown while the text is still typing. Set when the
   * event arrives; cleared when the next reply starts, on a stop, an error
   * and a safety replacement. NOT cleared at the finish: that write could
   * land a render before the cards do and leave a frame with neither, so
   * the bubble stops drawing outlines once it has cards.
   */
  pendingSlots: readonly PendingSlot[];
}

/**
 * The live reply's text, outside React state. A reply ticks about 20 times a
 * second; as state in the screen it re-rendered the whole chat on every tick
 * (coach chat audit 2026-11-24, L36). Only a component that subscribes (see
 * `useStreamText`) re-renders on a tick.
 */
export interface StreamTextStore {
  get: () => StreamTextSnapshot;
  subscribe: (listener: () => void) => () => void;
  setContent: (next: string | ((prev: string) => string)) => void;
  setStatus: (next: string, tool?: string | null) => void;
  setPendingSlots: (next: readonly PendingSlot[]) => void;
}

export function createStreamTextStore(
  initial?: Partial<StreamTextSnapshot>,
): StreamTextStore {
  let snapshot: StreamTextSnapshot = {
    content: "",
    status: "",
    tool: null,
    pendingSlots: NO_PENDING_SLOTS,
    ...initial,
  };
  const listeners = new Set<() => void>();
  const commit = (next: StreamTextSnapshot) => {
    // A no-op write keeps the snapshot (and so every subscriber) untouched.
    if (
      next.content === snapshot.content &&
      next.status === snapshot.status &&
      next.tool === snapshot.tool &&
      next.pendingSlots === snapshot.pendingSlots
    ) {
      return;
    }
    snapshot = next;
    listeners.forEach((listener) => listener());
  };
  return {
    get: () => snapshot,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    setContent: (next) =>
      commit({
        ...snapshot,
        content: typeof next === "function" ? next(snapshot.content) : next,
      }),
    setStatus: (status, tool = null) => commit({ ...snapshot, status, tool }),
    setPendingSlots: (pendingSlots) => commit({ ...snapshot, pendingSlots }),
  };
}

/** Subscribes the calling component to a live reply's text. */
export function useStreamText(store: StreamTextStore): StreamTextSnapshot {
  return useSyncExternalStore(store.subscribe, store.get, store.get);
}

// Never written: what a host that opted out of text tracking subscribes to.
const IDLE_TEXT_STORE = createStreamTextStore();

interface UseCoachStreamOptions {
  /**
   * Whether this hook's host re-renders as the reply's text arrives
   * (default). A host that shows the text through `textStore` instead (the
   * chat screen) passes false; `streamingContent` and `statusText` then stay
   * empty.
   */
  trackText?: boolean;
  /**
   * Follow the reply for someone who is elsewhere (the pill, and the unread
   * dot when it finished) — the Coach chat screen. Off
   * by default: the Ask Coach overlay's reply is watched where it is asked.
   * Only a real finish marks; a dead-socket partial, an abort, an error, or
   * a reply that outlived its session (a different token) never does.
   */
  notifyWhenAway?: boolean;
  onDone?: (fullText: string, blocks?: CoachBlock[]) => void;
  // `code` is the machine-readable ApiError code parsed from a non-200 stream
  // response body (e.g. "DAILY_LIMIT_REACHED"); undefined for SSE-level errors
  // and network/token failures that carry no code. Consumers should branch on
  // `code`, never on the raw `msg` (which is the raw "<status>: <body>" wire
  // format).
  onError?: (msg: string, code?: string) => void;
}

export interface UseCoachStreamReturn {
  startStream: (
    conversationId: number,
    userMessage: string,
    extras?: CoachStreamExtras,
  ) => void;
  abortStream: () => void;
  streamingContent: string;
  statusText: string;
  isStreaming: boolean;
  /** The live text, for a component that subscribes with `useStreamText`. */
  textStore: StreamTextStore;
}

/** On the pill when a reply didn't come. */
const REPLY_REFUSED = "Your Coach couldn't answer";
/**
 * It broke off on the way: the server may have saved all of it, some or none.
 * The chat finds out, so the pill only sends you there.
 */
const REPLY_LOST = "Connection lost. Open the chat";

export function useCoachStream({
  onDone,
  onError,
  trackText = true,
  notifyWhenAway = false,
}: UseCoachStreamOptions): UseCoachStreamReturn {
  const [textStore] = useState(createStreamTextStore);
  const {
    setContent: setStreamingContent,
    setStatus: setStatusText,
    setPendingSlots,
  } = textStore;
  const { content: streamingContent, status: statusText } = useStreamText(
    trackText ? textStore : IDLE_TEXT_STORE,
  );
  const [isStreaming, setIsStreaming] = useState(false);

  // Callback refs — keep latest values without triggering re-renders
  const onDoneRef = useRef(onDone);
  useEffect(() => {
    onDoneRef.current = onDone;
  }, [onDone]);
  const onErrorRef = useRef(onError);
  useEffect(() => {
    onErrorRef.current = onError;
  }, [onError]);
  const notifyWhenAwayRef = useRef(notifyWhenAway);
  useEffect(() => {
    notifyWhenAwayRef.current = notifyWhenAway;
  }, [notifyWhenAway]);
  // The in-flight reply's conversation and the token it was sent with, for
  // the "Coach replied" mark. Set once the request goes out; cleared by an
  // abort or a failure, so only the drain's real finish can use it.
  const replyTargetRef = useRef<{
    conversationId: number;
    token: string | null;
  } | null>(null);

  // The reply on the pill. Whatever ends the stream ends this too: one that
  // is forgotten says "Coach is answering" for ever.
  const jobRef = useRef<string | null>(null);
  const endJob = useCallback((words: string | null) => {
    const id = jobRef.current;
    jobRef.current = null;
    if (id === null) return;
    if (words) settleJob(id, { state: "failed", words });
    else dropJob(id);
  }, []);

  // Mutable refs — no re-renders needed for these internal values
  const bufferRef = useRef(""); // chars waiting to be drained to screen
  const isDoneRef = useRef(false); // true when server sent data.done
  const startedAtRef = useRef(0); // Date.now() when startStream was called
  const accumulatedRef = useRef(""); // full raw text from server (may contain fence)
  const displayedLengthRef = useRef(0); // chars of stripped text already pushed to buffer
  // Scan-offset state for the incremental fence stripper — must be reset
  // alongside accumulatedRef everywhere accumulatedRef is reset, or stale
  // offsets from a prior stream corrupt the next one's fence detection.
  const fenceStateRef = useRef(createFenceScanState());
  const firstCharDrainedRef = useRef(false); // cleared status on first drain?
  // Show-the-work: Coach's steps, each held on the line for a minimum time.
  const stepQueueRef = useRef(initialStepQueue());
  const stepSeenRef = useRef(false); // a `step` arrived: ignore `status`
  const shownStepRef = useRef<string | null>(null);
  const fullTextRef = useRef(""); // fence-stripped text to pass to onDone
  const blocksRef = useRef<CoachBlock[]>([]);
  // Mirrors `isStreaming` for a synchronous, stale-closure-safe guard read in
  // startStream — see the guard there.
  const isStreamingRef = useRef(false);
  // Bumped by every startStream, abortStream and unmount. startStream's
  // token read is async; its continuation sends only if the epoch it captured
  // is still current, so an abort/unmount during the read can't leave an
  // orphaned request that races the next stream.
  const streamEpochRef = useRef(0);
  // Aborting it stops the in-flight request and its inactivity watchdog.
  const abortRef = useRef<AbortController | null>(null);
  const drainIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const revealStateRef = useRef(initialRevealState()); // word-pacing credit
  const lastTickAtRef = useRef(0); // Date.now() of the previous drain tick
  // Offline / dead-socket guard for the in-flight stream, and the post-abort
  // messages poll. Both end with the stream, a new stream, or unmount.
  const disposeHealthRef = useRef<(() => void) | null>(null);
  const cancelPollRef = useRef<(() => void) | null>(null);
  const disposeHealth = useCallback(() => {
    disposeHealthRef.current?.();
    disposeHealthRef.current = null;
  }, []);

  const stopDrain = useCallback(() => {
    if (drainIntervalRef.current !== null) {
      clearInterval(drainIntervalRef.current);
      drainIntervalRef.current = null;
    }
  }, []);

  const startDrain = useCallback(() => {
    if (drainIntervalRef.current !== null) return; // already running
    revealStateRef.current = initialRevealState();
    lastTickAtRef.current = Date.now();
    drainIntervalRef.current = setInterval(() => {
      const now = Date.now();
      const elapsed = now - startedAtRef.current;
      // A starved JS timer must not turn into one big catch-up burst.
      const dt = Math.min(now - lastTickAtRef.current, DRAIN_INTERVAL_MS * 4);
      lastTickAtRef.current = now;
      const steps = tickSteps(
        stepQueueRef.current,
        now,
        coachStepPacing.minStepMs,
      );
      stepQueueRef.current = steps;
      const stepLabel = steps.current?.label ?? null;
      if (stepLabel !== shownStepRef.current) {
        shownStepRef.current = stepLabel;
        // A finished step keeps its words up until the reply starts; one that
        // ends under the reply clears.
        if (stepLabel) setStatusText(stepLabel, steps.current?.tool);
        else if (firstCharDrainedRef.current) setStatusText("");
      }
      let chunk = "";
      // Early steps play out before the first word; later ones never pause it.
      if (
        elapsed >= HOLD_GATE_MS &&
        (firstCharDrainedRef.current ||
          stepsSettled(steps, now, coachStepPacing.minStepMs))
      ) {
        const step = nextReveal(
          bufferRef.current,
          dt,
          isDoneRef.current,
          revealStateRef.current,
          coachRevealPacing,
        );
        revealStateRef.current = step.state;
        chunk = step.release;
      }

      if (chunk.length === 0) {
        // Nothing to drain this tick
        // Every step gets its full time, even one that arrived late.
        if (
          isDoneRef.current &&
          bufferRef.current.length === 0 &&
          stepsSettled(steps, now, coachStepPacing.minStepMs)
        ) {
          // Buffer exhausted and server is done — finish
          stopDrain();
          isStreamingRef.current = false;
          setIsStreaming(false);
          setStatusText("");
          onDoneRef.current?.(
            fullTextRef.current,
            blocksRef.current.length > 0 ? blocksRef.current : undefined,
          );
          // The real finish — the one place a reply is marked (an abort, a
          // failure and the dead-socket partial never reach here). Only the
          // session that sent the message may mark it: the token it went out
          // with is cleared on every teardown before the cache is, so a
          // reply finishing after a sign-out (or another sign-in) stays
          // quiet (useSendMessage's rule, useChat.ts).
          const target = replyTargetRef.current;
          replyTargetRef.current = null;
          const job = jobRef.current;
          jobRef.current = null;
          if (target && job !== null) {
            void tokenStorage.get().then(
              (current) => {
                if (current !== target.token) {
                  dropJob(job);
                  return;
                }
                noteCoachReplyFinished(queryClient, target.conversationId);
                settleJob(job, {
                  state: "ready",
                  words: "Your Coach answered",
                });
              },
              () => {
                // Unreadable token: the session can't be told apart, so
                // stay quiet rather than risk a mark for someone else.
                dropJob(job);
              },
            );
          }
        }
        return;
      }

      bufferRef.current = bufferRef.current.slice(chunk.length);

      if (!firstCharDrainedRef.current) {
        firstCharDrainedRef.current = true;
        if (!stepQueueRef.current.current) setStatusText(""); // text starts
      }
      setStreamingContent((prev) => prev + chunk);
    }, DRAIN_INTERVAL_MS);
  }, [stopDrain, setStatusText, setStreamingContent]);

  const abortStream = useCallback(() => {
    streamEpochRef.current += 1;
    replyTargetRef.current = null;
    endJob(null);
    disposeHealth();
    abortRef.current?.abort();
    abortRef.current = null;
    stopDrain();
    bufferRef.current = "";
    isDoneRef.current = false;
    accumulatedRef.current = "";
    displayedLengthRef.current = 0;
    fenceStateRef.current = createFenceScanState();
    firstCharDrainedRef.current = false;
    stepQueueRef.current = initialStepQueue();
    stepSeenRef.current = false;
    shownStepRef.current = null;
    isStreamingRef.current = false;
    setIsStreaming(false);
    setStatusText("");
    setStreamingContent("");
    setPendingSlots(NO_PENDING_SLOTS);
  }, [
    stopDrain,
    disposeHealth,
    endJob,
    setStatusText,
    setStreamingContent,
    setPendingSlots,
  ]);

  // Abort XHR and drain interval on unmount
  useEffect(() => {
    return () => {
      streamEpochRef.current += 1;
      endJob(null);
      disposeHealth();
      cancelPollRef.current?.();
      abortRef.current?.abort();
      stopDrain();
    };
  }, [stopDrain, disposeHealth, endJob]);

  const startStream = useCallback(
    (
      conversationId: number,
      userMessage: string,
      extras?: CoachStreamExtras,
    ) => {
      // Refuse an overlapping stream: most internal state here (buffer,
      // accumulated text, abortRef, timers) is a single shared slot, not
      // per-request, so a second concurrent startStream would corrupt or
      // orphan the first — see
      // todos/archive/P3-2026-09-24-chat-stream-hooks-xhrref-last-write-wins.md.
      if (isStreamingRef.current) return;
      isStreamingRef.current = true;
      const epoch = ++streamEpochRef.current;
      cancelPollRef.current?.();
      cancelPollRef.current = null;

      // Reset all state for a fresh stream
      bufferRef.current = "";
      isDoneRef.current = false;
      accumulatedRef.current = "";
      displayedLengthRef.current = 0;
      fenceStateRef.current = createFenceScanState();
      firstCharDrainedRef.current = false;
      stepQueueRef.current = initialStepQueue();
      stepSeenRef.current = false;
      shownStepRef.current = null;
      fullTextRef.current = "";
      blocksRef.current = [];
      replyTargetRef.current = null;
      startedAtRef.current = Date.now();

      setStreamingContent("");
      setPendingSlots(NO_PENDING_SLOTS);
      setStatusText(THINKING_STATUS);
      setIsStreaming(true);
      if (notifyWhenAwayRef.current) {
        jobRef.current = startJob({
          kind: "reply",
          words: "Coach is answering",
          topic: replyTopic(conversationId),
          target: { kind: "reply", conversationId },
        });
      }

      tokenStorage
        .get()
        .then((token) => {
          if (epoch !== streamEpochRef.current) return;
          const controller = new AbortController();
          abortRef.current = controller;
          replyTargetRef.current = { conversationId, token };
          // A very late outcome on an already-superseded (aborted/unmounted)
          // stream must not tear down or report an error against whatever
          // stream is current now — same epoch guard as the token-read
          // continuation above. The transport delivers at most one outcome.
          const fail = (msg: string, code?: string, words = REPLY_REFUSED) => {
            if (epoch !== streamEpochRef.current) return;
            replyTargetRef.current = null;
            endJob(words);
            disposeHealth();
            stopDrain();
            isStreamingRef.current = false;
            setIsStreaming(false);
            setStatusText("");
            setPendingSlots(NO_PENDING_SLOTS);
            onErrorRef.current?.(msg, code);
          };

          startDrain();

          const turnKey = randomUuidV4();
          const body = buildCoachStreamBody(userMessage, turnKey, extras);

          disposeHealth();
          disposeHealthRef.current = openChatStream({
            conversationId,
            token,
            body: JSON.stringify(body),
            timeoutMs: XHR_TIMEOUT_MS,
            inactivityMs: STREAM_INACTIVITY_MS,
            signal: controller.signal,
            // Offline fails fast with the network copy. A resume with no
            // bytes (data or server ping) for 20 s is a dead socket: abort
            // quietly and reconcile with whatever the server saved. The
            // server's coach path settles on the close: partial reply saved,
            // or the turn refunded (user message deleted) — onDone's refetch
            // shows either.
            onHealthTrip: (reason) => {
              if (epoch !== streamEpochRef.current) return;
              if (reason === "offline") {
                controller.abort();
                fail("Network error", undefined, REPLY_LOST);
                return;
              }
              const partial = stripCoachBlocksFence(accumulatedRef.current);
              endJob(REPLY_LOST);
              abortStream();
              onDoneRef.current?.(partial);
              cancelPollRef.current?.();
              cancelPollRef.current = pollChatTurnSettled(
                queryClient,
                conversationId,
              );
            },
            onEvent: (data) => {
              if (data.error) {
                fail(String(data.error));
                return "stop";
              }
              if (typeof data.step === "string") {
                stepSeenRef.current = true;
                stepQueueRef.current = enqueueStep(stepQueueRef.current, {
                  label: data.step,
                  tool: typeof data.tool === "string" ? data.tool : null,
                });
              } else if (
                typeof data.status === "string" &&
                !firstCharDrainedRef.current &&
                !stepSeenRef.current
              ) {
                setStatusText(data.status);
              }
              if (typeof data.content === "string") {
                accumulatedRef.current += data.content;
                // Incremental: tracks scan offsets in fenceStateRef so
                // this doesn't re-scan the full accumulated text from
                // position 0 on every event (see coach-chat-utils.ts).
                const stripped = stripCoachBlocksFenceIncremental(
                  accumulatedRef.current,
                  fenceStateRef.current,
                );
                const newChars = stripped.slice(displayedLengthRef.current);
                displayedLengthRef.current = stripped.length;
                bufferRef.current += newChars;
              }
              // Handle safety override: clear buffered content and replace with safe message
              if (typeof data.safety_override === "string") {
                accumulatedRef.current = "";
                displayedLengthRef.current = 0;
                fenceStateRef.current = createFenceScanState();
                firstCharDrainedRef.current = false;
                stepQueueRef.current = initialStepQueue();
                stepSeenRef.current = false;
                shownStepRef.current = null;
                fullTextRef.current = data.safety_override;
                setStreamingContent("");
                setPendingSlots(NO_PENDING_SLOTS);
                bufferRef.current = data.safety_override;
              }
              if (data.blocks && Array.isArray(data.blocks)) {
                blocksRef.current = filterValidBlocks(data.blocks);
                // The cards are here before the typing has finished: hold
                // their places until onDone shows them (roadmap C4).
                setPendingSlots(pendingSlots(blocksRef.current));
              }
              if (data.done) {
                disposeHealth();
                isDoneRef.current = true;
                if (accumulatedRef.current) {
                  fullTextRef.current = stripCoachBlocksFence(
                    accumulatedRef.current,
                  );
                }
                // The drain now owns finishing (onDone). Nothing after
                // `done` — a late error or close — may override it.
                return "stop";
              }
            },
            onClose: (outcome) => {
              if (epoch === streamEpochRef.current) disposeHealth();
              switch (outcome.kind) {
                case "http-error": {
                  const code = handleChatStreamRefusal(
                    outcome.status,
                    outcome.responseText,
                    token,
                  );
                  fail(`${outcome.status}: ${outcome.responseText}`, code);
                  break;
                }
                case "network":
                  fail("Network error", undefined, REPLY_LOST);
                  break;
                case "timeout":
                case "inactivity":
                  fail("Response timeout", undefined, REPLY_LOST);
                  break;
                case "load":
                  // `load` fires only on a clean close. A clean 2xx close
                  // before `done` means the server or a proxy cut the
                  // stream: the reply was never finished or saved, so
                  // report it rather than finalize a partial.
                  if (outcome.status >= 200 && outcome.status < 300) {
                    fail("Response interrupted", undefined, REPLY_LOST);
                  }
                  break;
                case "aborted":
                  // Intentional (abortStream / unmount) — already torn down.
                  break;
              }
            },
          });
        })
        .catch((err: unknown) => {
          // A stale stream's failure must not tear down the current one.
          if (epoch !== streamEpochRef.current) return;
          endJob(REPLY_REFUSED);
          stopDrain();
          isStreamingRef.current = false;
          setIsStreaming(false);
          setStatusText("");
          setPendingSlots(NO_PENDING_SLOTS);
          onErrorRef.current?.(
            err instanceof Error ? err.message : "Token error",
          );
        });
    },
    [
      startDrain,
      stopDrain,
      disposeHealth,
      endJob,
      abortStream,
      setStatusText,
      setStreamingContent,
      setPendingSlots,
    ],
  );

  return {
    startStream,
    abortStream,
    streamingContent,
    statusText,
    isStreaming,
    textStore,
  };
}
