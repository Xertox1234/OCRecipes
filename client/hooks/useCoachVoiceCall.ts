/**
 * Coach realtime voice (roadmap V3): one call from the phone. The logic is in
 * `coach-voice-utils.ts`; this hook only wires WebRTC, the server routes and
 * the app's lifecycle to it.
 *
 * The phone sends its SDP offer to our server, which places the call with
 * OpenAI (the phone never holds a key) and answers with OpenAI's SDP and a
 * session id. The phone sends nothing on the data channel but
 * `output_audio_buffer.clear`: the server is the only side that may start a
 * reply, and its guard hangs up on anything else.
 *
 * The native modules are required when a call starts, never at import (as
 * `RealtimeVoiceTestScreen`): a binary built before they were added has none,
 * and then `nativeReady` is false and `start` does nothing.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import {
  AppState,
  DeviceEventEmitter,
  PermissionsAndroid,
  Platform,
} from "react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/query-client";
import { chatMessagesKey } from "@/lib/query-keys";
import { getDeviceTimezone } from "@/lib/timezone";
import { hasNativeVoiceModules } from "@/lib/native-voice";
import type { ChatMessage } from "@/hooks/useChat";
import {
  CLEAR_AUDIO_FRAME,
  COACH_VOICE_STATUS_KEY,
  INITIAL_VOICE_CALL_STATE,
  VOICE_SESSION_PATH,
  buildVoiceSessionBody,
  callConnecting,
  callLive,
  endCall,
  handoffSend,
  isAudioFocusLoss,
  messagesRefetchInterval,
  parseVoiceSessionAnswer,
  parseVoiceStatus,
  reduceVoiceEvent,
  tickMinute,
  voiceEndPath,
  type HandoffSend,
  type VoiceCallState,
  type VoiceCardCapability,
  type VoiceEffect,
  type VoiceEndReason,
  type VoiceStatus,
} from "@/components/coach/coach-voice-utils";

type WebRTC = typeof import("react-native-webrtc");
type InCall = typeof import("react-native-incall-manager").default;
type PeerConnection = InstanceType<WebRTC["RTCPeerConnection"]>;
type MediaStream = InstanceType<WebRTC["MediaStream"]>;
type DataChannel = ReturnType<PeerConnection["createDataChannel"]>;

interface NativeModules {
  webrtc: WebRTC;
  inCall: InCall;
}

const MINUTE_MS = 60_000;

function loadNativeModules(): NativeModules | null {
  // A try/catch does not stop Metro reporting a failed module load as
  // fatal in a release build, so check for the native halves first.
  if (!hasNativeVoiceModules()) return null;
  try {
    /* eslint-disable @typescript-eslint/no-require-imports */
    const webrtc: WebRTC = require("react-native-webrtc");
    const inCall: InCall = require("react-native-incall-manager").default;
    /* eslint-enable @typescript-eslint/no-require-imports */
    return { webrtc, inCall };
  } catch {
    return null;
  }
}

async function hasMicPermission(): Promise<boolean> {
  if (Platform.OS !== "android") return true; // iOS asks on first use.
  const result = await PermissionsAndroid.request(
    PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
  );
  return result === PermissionsAndroid.RESULTS.GRANTED;
}

/** The status route, read through its guard (the Coach chat's button too). */
export async function fetchVoiceStatus(): Promise<VoiceStatus> {
  const res = await apiRequest("GET", COACH_VOICE_STATUS_KEY[0]);
  return parseVoiceStatus(await res.json());
}

/** Everything one call holds; `finish` releases it once. */
interface CallRun {
  /** The chat the call was placed for (fixed for the call's life). */
  conversationId: number;
  ended: boolean;
  sessionId: string | null;
  endSent: boolean;
  pc: PeerConnection | null;
  stream: MediaStream | null;
  channel: DataChannel | null;
  inCall: InCall | null;
  unsubscribe: (() => void)[];
  minuteTimer: ReturnType<typeof setInterval> | null;
}

function newRun(conversationId: number): CallRun {
  return {
    conversationId,
    ended: false,
    sessionId: null,
    endSent: false,
    pc: null,
    stream: null,
    channel: null,
    inCall: null,
    unsubscribe: [],
    minuteTimer: null,
  };
}

/** Hangs the user's call up at the server, once per run. Never throws. */
function sendEnd(run: CallRun): void {
  if (run.endSent || run.sessionId === null) return;
  run.endSent = true;
  apiRequest("POST", voiceEndPath(run.sessionId)).catch(() => {
    // The server's own clock and caps end a call it does not hear end.
  });
}

function releaseRun(run: CallRun): void {
  for (const off of run.unsubscribe.splice(0)) {
    try {
      off();
    } catch {
      // A listener already gone.
    }
  }
  if (run.minuteTimer !== null) {
    clearInterval(run.minuteTimer);
    run.minuteTimer = null;
  }
  try {
    run.channel?.close();
  } catch {
    // Already closed.
  }
  run.channel = null;
  run.stream?.getTracks().forEach((track) => track.stop());
  run.stream = null;
  try {
    run.pc?.close();
  } catch {
    // Already closed.
  }
  run.pc = null;
  try {
    run.inCall?.stop();
  } catch {
    // Not started.
  }
  run.inCall = null;
}

interface ConnectContext {
  cardCapability: VoiceCardCapability;
  readStatus: () => Promise<VoiceStatus>;
  finish: (reason: VoiceEndReason) => void;
  onFrame: (frame: unknown) => void;
  onLive: (minutesLeftToday: number) => void;
}

/**
 * Places one call. Outside the hook so React Compiler can compile the hook
 * (it does not yet handle conditionals inside a try/catch). Every early exit
 * checks `run.ended`: an end that landed while a step awaited wins.
 */
async function connectCall(
  run: CallRun,
  { webrtc, inCall }: NativeModules,
  ctx: ConnectContext,
): Promise<void> {
  try {
    const status = await ctx.readStatus();
    if (run.ended) return;
    if (!status.available || status.minutesLeftToday <= 0) {
      ctx.finish("unavailable");
      return;
    }

    const permitted = await hasMicPermission();
    if (run.ended) return;
    if (!permitted) {
      ctx.finish("start_failed");
      return;
    }

    // A call-style audio session: iOS echo cancelling runs only in it.
    run.inCall = inCall;
    inCall.start({ media: "audio" });
    inCall.setForceSpeakerphoneOn(true);
    // Android only: InCallManager reports no focus change on iOS.
    const focus = DeviceEventEmitter.addListener(
      "onAudioFocusChange",
      (data: unknown) => {
        if (isAudioFocusLoss(data)) ctx.finish("audio_focus");
      },
    );
    run.unsubscribe.push(() => focus.remove());

    const pc = new webrtc.RTCPeerConnection();
    run.pc = pc;
    const stream = await webrtc.mediaDevices.getUserMedia({ audio: true });
    if (run.ended) {
      // The end ran before this stream existed: release it here.
      stream.getTracks().forEach((track) => track.stop());
      return;
    }
    run.stream = stream;
    stream.getTracks().forEach((track) => pc.addTrack(track, stream));

    // Armed after the permission prompts, which can background the app.
    if (AppState.currentState === "background") {
      ctx.finish("background");
      return;
    }
    const appState = AppState.addEventListener("change", (next) => {
      if (next === "background") ctx.finish("background");
    });
    run.unsubscribe.push(() => appState.remove());

    const channel = pc.createDataChannel("oai-events");
    run.channel = channel;
    channel.addEventListener("message", (message) => {
      if (run.ended) return;
      let frame: unknown;
      try {
        frame = JSON.parse(String(message.data));
      } catch {
        return; // Not JSON: ignore.
      }
      ctx.onFrame(frame);
    });
    channel.addEventListener("close", () => ctx.finish("channel_closed"));
    pc.addEventListener("connectionstatechange", () => {
      if (pc.connectionState === "failed") {
        ctx.finish("connection_failed");
      } else if (pc.connectionState === "closed") {
        ctx.finish("channel_closed");
      }
    });

    const offer = await pc.createOffer({});
    await pc.setLocalDescription(offer);
    if (run.ended) return;
    if (!offer.sdp) {
      ctx.finish("start_failed");
      return;
    }

    // The server places the call and claims its first minute here. From
    // this answer on the call is live at OpenAI, so an end that landed
    // while it was on its way still hangs it up (sendEnd below).
    const res = await apiRequest(
      "POST",
      VOICE_SESSION_PATH,
      buildVoiceSessionBody(run.conversationId, offer.sdp, ctx.cardCapability),
      { headers: { "X-Timezone": getDeviceTimezone() } },
    );
    const answer = parseVoiceSessionAnswer(await res.json());
    if (!answer) {
      ctx.finish("start_failed");
      return;
    }
    run.sessionId = answer.sessionId;
    if (run.ended) {
      sendEnd(run);
      return;
    }

    await pc.setRemoteDescription({ type: "answer", sdp: answer.sdp });
    if (run.ended) return;
    ctx.onLive(status.minutesLeftToday);
  } catch {
    // Fixed reason only: a provider or server message never reaches the UI.
    ctx.finish("start_failed");
  }
}

export interface UseCoachVoiceCallOptions {
  conversationId: number | null;
  cardCapability: VoiceCardCapability;
  /**
   * The hand-off: send this through the chat's own send path
   * (`handleSend(content, regenerateOf)`). On a refused Regenerate (409),
   * resend it plain: `handoffFallback(send, code)`.
   */
  onHandoff: (send: HandoffSend) => void;
}

export interface UseCoachVoiceCallResult {
  state: VoiceCallState;
  /** False when this build has no WebRTC module: hide the voice button. */
  nativeReady: boolean;
  start: () => Promise<void>;
  stop: () => void;
}

export function useCoachVoiceCall({
  conversationId,
  cardCapability,
  onHandoff,
}: UseCoachVoiceCallOptions): UseCoachVoiceCallResult {
  const queryClient = useQueryClient();
  const [modules] = useState(loadNativeModules);
  const [state, setState] = useState<VoiceCallState>(INITIAL_VOICE_CALL_STATE);
  const stateRef = useRef(state);
  const runRef = useRef<CallRun | null>(null);
  const mountedRef = useRef(true);
  const onHandoffRef = useRef(onHandoff);
  useEffect(() => {
    onHandoffRef.current = onHandoff;
  }, [onHandoff]);

  const commit = useCallback((next: VoiceCallState) => {
    stateRef.current = next;
    if (mountedRef.current) setState(next);
  }, []);

  // While live, the chat re-reads its messages so the spoken turns and the
  // Coach's cards appear. A second observer on the chat's own key (same
  // default fetch, same quiet-error meta as CoachChat's).
  const pollMs = messagesRefetchInterval(state.status);
  useQuery<ChatMessage[]>({
    queryKey: chatMessagesKey(conversationId),
    enabled: pollMs !== false && conversationId !== null,
    refetchInterval: pollMs,
    meta: { silentError: true },
  });

  /** Ends a run once, from any path: release, hang up, show "ended". */
  const finish = useCallback(
    (run: CallRun, reason: VoiceEndReason) => {
      if (run.ended) return;
      run.ended = true;
      releaseRun(run);
      sendEnd(run);
      if (runRef.current !== run) return;
      runRef.current = null;
      commit(endCall(stateRef.current, reason));
      void queryClient.invalidateQueries({ queryKey: COACH_VOICE_STATUS_KEY });
      void queryClient.invalidateQueries({
        queryKey: chatMessagesKey(run.conversationId),
      });
    },
    // Stable on purpose: the unmount cleanup below depends on it, and a
    // dependency that changes mid-call would end the call.
    [commit, queryClient],
  );

  const runEffects = useCallback(
    (run: CallRun, effects: VoiceEffect[]) => {
      for (const effect of effects) {
        if (effect.kind === "clear_audio") {
          if (run.channel?.readyState === "open") {
            run.channel.send(JSON.stringify(CLEAR_AUDIO_FRAME));
          }
        } else if (effect.kind === "refresh") {
          void queryClient.invalidateQueries({
            queryKey: chatMessagesKey(run.conversationId),
          });
        } else {
          onHandoffRef.current(handoffSend(effect));
        }
      }
    },
    [queryClient],
  );

  const stop = useCallback(() => {
    const run = runRef.current;
    if (run) finish(run, "user");
  }, [finish]);

  // Leaving the chat ends the call (and its metering).
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      const run = runRef.current;
      if (run) finish(run, "unmount");
    };
  }, [finish]);

  const start = useCallback(async () => {
    if (!modules || conversationId === null || runRef.current) return;
    const run = newRun(conversationId);
    runRef.current = run;
    commit(callConnecting(stateRef.current));
    await connectCall(run, modules, {
      cardCapability,
      readStatus: () =>
        queryClient.fetchQuery({
          queryKey: COACH_VOICE_STATUS_KEY,
          queryFn: fetchVoiceStatus,
          staleTime: 0,
        }),
      finish: (reason) => finish(run, reason),
      onFrame: (frame) => {
        const result = reduceVoiceEvent(stateRef.current, frame);
        if (result.state !== stateRef.current) commit(result.state);
        runEffects(run, result.effects);
      },
      onLive: (minutesLeftToday) => {
        commit(callLive(stateRef.current, minutesLeftToday));
        run.minuteTimer = setInterval(() => {
          if (!run.ended) commit(tickMinute(stateRef.current));
        }, MINUTE_MS);
      },
    });
  }, [
    modules,
    conversationId,
    cardCapability,
    commit,
    finish,
    queryClient,
    runEffects,
  ]);

  return { state, nativeReady: modules !== null, start, stop };
}
