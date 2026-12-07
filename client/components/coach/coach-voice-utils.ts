/**
 * Coach realtime voice (roadmap V3), the phone's side: the pure part of a
 * call, so Vitest can cover it. `useCoachVoiceCall` is the thin hook around it.
 *
 * The phone reads OpenAI's frames from the call's data channel only to drive
 * its own screen (clear the speaker, refresh the chat, show the minutes). It
 * never sends a turn, a setting or a reply request: the server is the only
 * side that may, and its guard hangs up on anything else.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { ErrorCode } from "@shared/constants/error-codes";
import { EXTRA_CARD_KINDS } from "@/lib/coach-stream-body";

export type VoiceCallStatus =
  | "idle"
  | "connecting"
  | "live"
  | "ending"
  | "ended";

/**
 * Why a call ended. "cap" is the server's cap line followed by its hangup
 * (the session's ten minutes or today's last one; the status route tells
 * which). "channel_closed" and "connection_failed" are drops.
 */
export type VoiceEndReason =
  | "user"
  | "cap"
  | "channel_closed"
  | "connection_failed"
  | "background"
  | "audio_focus"
  | "unavailable"
  | "start_failed"
  | "unmount";

export interface VoiceCallState {
  status: VoiceCallStatus;
  endReason?: VoiceEndReason;
  /** Minutes left in this call (an estimate counted on the phone). */
  minutesLeft: number;
  /** The server spoke a cap line: the hangup that follows is the cap. */
  capEnding?: boolean;
}

export interface VoiceHandoffEffect {
  kind: "handoff";
  text: string;
  /** The stored spoken line, which the written question replaces. */
  messageId?: number;
}

export type VoiceEffect =
  | { kind: "clear_audio" }
  | { kind: "refresh" }
  | VoiceHandoffEffect;

/** One send through the chat's send path. */
export interface HandoffSend {
  content: string;
  regenerateOf?: number;
}

export const INITIAL_VOICE_CALL_STATE: VoiceCallState = {
  status: "idle",
  minutesLeft: 0,
};

/** One call never runs longer than this (server SESSION_MAX_MINUTES). */
export const VOICE_SESSION_MAX_MINUTES = 10;

/** How often the chat re-reads its messages while a call is live. */
export const VOICE_MESSAGES_POLL_MS = 2000;

/** The status route's query key (shared with the Coach chat's button). */
export const COACH_VOICE_STATUS_KEY = ["/api/coach/voice/status"] as const;

export const VOICE_SESSION_PATH = "/api/coach/voice/session";

/** The only frame the phone sends: stop playing what was already sent. */
export const CLEAR_AUDIO_FRAME = { type: "output_audio_buffer.clear" } as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** A positive integer id from the metadata's string; anything else is none. */
function parseMessageId(raw: unknown): number | undefined {
  if (typeof raw !== "string" || !/^[1-9]\d*$/.test(raw)) return undefined;
  const id = Number(raw);
  return Number.isSafeInteger(id) ? id : undefined;
}

function readResponse(frame: Record<string, unknown>): {
  status?: unknown;
  metadata: Record<string, unknown> | null;
} {
  const response = isRecord(frame.response) ? frame.response : {};
  return {
    status: response.status,
    metadata: isRecord(response.metadata) ? response.metadata : null,
  };
}

/** Reads one data-channel frame from OpenAI. Unknown frames change nothing. */
export function reduceVoiceEvent(
  state: VoiceCallState,
  e: unknown,
): { state: VoiceCallState; effects: VoiceEffect[] } {
  const none = { state, effects: [] as VoiceEffect[] };
  if (state.status === "ended" || !isRecord(e)) return none;
  switch (e.type) {
    case "response.created": {
      const { metadata } = readResponse(e);
      const kind = metadata?.ocr_kind;
      if (kind === "handoff") {
        const text = metadata?.ocr_text;
        if (typeof text !== "string" || text.trim() === "") return none;
        const messageId = parseMessageId(metadata?.ocr_message_id);
        return {
          state,
          effects: [
            {
              kind: "handoff",
              text,
              ...(messageId !== undefined && { messageId }),
            },
          ],
        };
      }
      if (kind === "warning") {
        return {
          state: { ...state, minutesLeft: Math.min(state.minutesLeft, 1) },
          effects: [],
        };
      }
      if (kind === "cap_end") {
        return { state: { ...state, capEnding: true }, effects: [] };
      }
      return none;
    }
    case "response.done": {
      const { status } = readResponse(e);
      return {
        state,
        effects:
          status === "cancelled"
            ? [{ kind: "clear_audio" }, { kind: "refresh" }]
            : [{ kind: "refresh" }],
      };
    }
    default:
      return none;
  }
}

/** A new call: nothing of the last one's end is kept. */
export function callConnecting(_state: VoiceCallState): VoiceCallState {
  return { status: "connecting", minutesLeft: 0 };
}

export function callLive(
  state: VoiceCallState,
  minutesLeftToday: number,
): VoiceCallState {
  return {
    ...state,
    status: "live",
    minutesLeft: Math.max(
      0,
      Math.min(minutesLeftToday, VOICE_SESSION_MAX_MINUTES),
    ),
  };
}

/**
 * Ends the call once: the first reason is kept. After a cap line, the
 * server's hangup (the channel or connection going) reads as the cap.
 */
export function endCall(
  state: VoiceCallState,
  reason: VoiceEndReason,
): VoiceCallState {
  if (state.status === "ended") return state;
  const hungUp = reason === "channel_closed" || reason === "connection_failed";
  return {
    status: "ended",
    endReason: state.capEnding && hungUp ? "cap" : reason,
    minutesLeft: state.minutesLeft,
  };
}

/** One connected minute gone. */
export function tickMinute(state: VoiceCallState): VoiceCallState {
  if (state.status !== "live") return state;
  return { ...state, minutesLeft: Math.max(0, state.minutesLeft - 1) };
}

/**
 * The hand-off as a send. With the spoken line's id it is a Regenerate of
 * that line: the server swaps the spoken question and the cut-off reply for
 * the written question and a full written answer.
 */
export function handoffSend(effect: VoiceHandoffEffect): HandoffSend {
  return {
    content: effect.text,
    ...(effect.messageId !== undefined && { regenerateOf: effect.messageId }),
  };
}

/**
 * A refused Regenerate (409: the user spoke again, or the text was cut) is
 * sent again as a plain message. Any other failure is not retried.
 */
export function handoffFallback(
  failed: HandoffSend,
  code?: string,
): HandoffSend | null {
  if (failed.regenerateOf === undefined || code !== ErrorCode.CONFLICT) {
    return null;
  }
  return { content: failed.content };
}

/**
 * Android's audio focus (InCallManager `onAudioFocusChange`): a lasting or
 * call-style loss ends the call; a duck (a notification ping) does not.
 */
export function isAudioFocusLoss(data: unknown): boolean {
  if (!isRecord(data)) return false;
  return (
    data.eventText === "AUDIOFOCUS_LOSS" ||
    data.eventText === "AUDIOFOCUS_LOSS_TRANSIENT"
  );
}

export function messagesRefetchInterval(
  status: VoiceCallStatus,
): number | false {
  return status === "live" ? VOICE_MESSAGES_POLL_MS : false;
}

export interface VoiceStatus {
  available: boolean;
  minutesLeftToday: number;
}

/** The status route's answer; anything unexpected reads as unavailable. */
export function parseVoiceStatus(body: unknown): VoiceStatus {
  const off = { available: false, minutesLeftToday: 0 };
  if (!isRecord(body) || typeof body.available !== "boolean") return off;
  const minutes = body.minutesLeftToday;
  if (typeof minutes !== "number" || !Number.isFinite(minutes) || minutes < 0) {
    return off;
  }
  return { available: body.available, minutesLeftToday: minutes };
}

/** `POST /api/coach/voice/session`'s 201 answer, or null. */
export function parseVoiceSessionAnswer(
  body: unknown,
): { sdp: string; sessionId: string } | null {
  if (!isRecord(body)) return null;
  const { sdp, sessionId } = body;
  if (typeof sdp !== "string" || sdp === "") return null;
  if (typeof sessionId !== "string" || sessionId === "") return null;
  return { sdp, sessionId };
}

/** What this build can draw, as the chat says it (`buildCoachStreamBody`). */
export interface VoiceCardCapability {
  writeCards: boolean;
}

/**
 * `POST /api/coach/voice/session`'s body: the offer, and the same card list
 * the chat sends, so the call's tools match what the screen can draw.
 */
export function buildVoiceSessionBody(
  conversationId: number,
  sdp: string,
  cardCapability: VoiceCardCapability,
): Record<string, unknown> {
  return {
    conversationId,
    sdp,
    ...(cardCapability.writeCards && {
      writeCards: true,
      cardKinds: [...EXTRA_CARD_KINDS],
    }),
  };
}

export function voiceEndPath(sessionId: string): string {
  return `${VOICE_SESSION_PATH}/${encodeURIComponent(sessionId)}/end`;
}

/**
 * The Coach chat's voice-call button. Hidden unless the status route says
 * voice is available, no screen reader is on (V2's rule: a second voice and
 * an open microphone on top of it cannot be followed), this build has the
 * WebRTC module, and the chat has a conversation to call into.
 */
export function voiceButtonVisible({
  status,
  screenReaderEnabled,
  nativeReady,
  conversationId,
}: {
  status: VoiceStatus | undefined;
  screenReaderEnabled: boolean;
  nativeReady: boolean;
  conversationId: number | null;
}): boolean {
  return (
    status?.available === true &&
    !screenReaderEnabled &&
    nativeReady &&
    conversationId !== null
  );
}

const END_LINE = {
  ended: "Voice call ended.",
  usedUp: "Voice call ended: today's voice time is used up.",
  dropped: "Voice call ended: the connection dropped.",
} as const;

/**
 * Whether the end line depends on today's minutes: "cap" is either the
 * call's ten minutes or the day's last one, and "unavailable" is a call
 * refused at its start (the day used up, or voice off).
 */
export function endLineNeedsStatus(reason: VoiceEndReason): boolean {
  return reason === "cap" || reason === "unavailable";
}

/**
 * The chat's one line when a call ends. `status` is the status route's
 * answer read after the call ended (absent when it could not be read).
 * Only an available status with 0 minutes left means the day is used up: a
 * refusal (switch off, no consent) and a malformed read also say 0.
 * Leaving the chat shows nothing.
 */
export function endLineFor(
  reason: VoiceEndReason,
  { status }: { status?: VoiceStatus },
): string | null {
  switch (reason) {
    case "unmount":
      return null;
    case "channel_closed":
    case "connection_failed":
      return END_LINE.dropped;
    case "cap":
    case "unavailable":
      return status?.available === true && status.minutesLeftToday === 0
        ? END_LINE.usedUp
        : END_LINE.ended;
    case "user":
    case "background":
    case "audio_focus":
    case "start_failed":
      return END_LINE.ended;
  }
}

/**
 * What the chat does when a turn fails. `handoff` is the voice hand-off that
 * turn carried (null for a typed turn). A refused Regenerate goes again plain
 * and quietly: the user's question is never lost (a duplicate line is
 * acceptable). A hand-off never puts its text back in the message box.
 */
export function handoffErrorPlan(
  handoff: HandoffSend | null,
  code?: string,
): { resend: HandoffSend | null; showError: boolean; restoreDraft: boolean } {
  if (handoff === null) {
    return { resend: null, showError: true, restoreDraft: true };
  }
  const resend = handoffFallback(handoff, code);
  return { resend, showError: resend === null, restoreDraft: false };
}

/** AsyncStorage: the first-call notice was accepted on this device. */
export const VOICE_NOTICE_SEEN_KEY = "coachVoiceNoticeSeen";

/**
 * Forgets the notice was seen, so the next account on this phone is told
 * who hears its voice. Called from the sign-out sweep
 * (clearDurableLocalState). Never throws; `false` means the removal failed.
 */
export async function clearVoiceNoticeSeen(): Promise<boolean> {
  try {
    await AsyncStorage.removeItem(VOICE_NOTICE_SEEN_KEY);
    return true;
  } catch {
    return false;
  }
}

/** The notice before the first call (who hears the user's voice). */
export const VOICE_NOTICE = {
  title: "Voice calls use OpenAI",
  message:
    "Your voice goes to OpenAI as audio so Coach can hear and answer you, with what Coach knows about you. We keep the words in this chat, never the audio.",
  confirmLabel: "Start call",
  cancelLabel: "Not now",
} as const;
