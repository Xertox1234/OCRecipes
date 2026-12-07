/**
 * Coach realtime voice (roadmap V3): one call's sideband session. The server
 * joins the call's WebSocket (`?call_id=rtc_…`) and is the only side that may
 * ask the model for a reply (`create_response` is off). This object:
 * - guards the call: a reply, a settings change or a text item the server did
 *   not make hangs the call up (plan Review Focus 2);
 * - meters it: one daily-cap claim per connected minute (Ruling 1), warns a
 *   minute before either cap, and ends at either cap;
 * - ends it once: hangup, socket close, registry removal.
 * The turn work (transcripts, tools, the safety screen) is in TurnHandlers,
 * which Tasks 5–7 fill in; every handler defaults to a no-op.
 */
import type {
  ConversationItem,
  ConversationItemInputAudioTranscriptionCompletedEvent,
  ConversationItemInputAudioTranscriptionFailedEvent,
  RealtimeResponseCreateParams,
  ResponseAudioTranscriptDeltaEvent,
  ResponseCreatedEvent,
  ResponseDoneEvent,
  ResponseFunctionCallArgumentsDoneEvent,
} from "openai/resources/realtime/realtime";
import { logger } from "../../lib/logger";
import type { ExecuteToolOptions } from "../coach-tools/types";
import { SESSION_MAX_MINUTES, VOICE_LINES } from "./config";

/** The call's sideband, as the session sees it (a fake in tests). */
export interface SidebandSocket {
  send(data: string): void;
  close(): void;
  on(ev: "message" | "close", fn: (d?: unknown) => void): void;
}

export type VoiceEndReason =
  | "user"
  | "daily_cap"
  | "session_cap"
  | "tamper"
  | "socket_closed"
  | "shutdown";

type MaybePromise = void | Promise<void>;

/**
 * The turn work. Each gets the session (to reply, speak a line or end) and
 * the event as OpenAI sent it. Events arrive only while the call is live and
 * never for a reply the guard cancelled.
 */
export interface TurnHandlers {
  onUserTranscript?(
    session: VoiceSession,
    event: ConversationItemInputAudioTranscriptionCompletedEvent,
  ): MaybePromise;
  onTranscriptFailed?(
    session: VoiceSession,
    event: ConversationItemInputAudioTranscriptionFailedEvent,
  ): MaybePromise;
  onToolCall?(
    session: VoiceSession,
    event: ResponseFunctionCallArgumentsDoneEvent,
  ): MaybePromise;
  onAssistantTranscriptDelta?(
    session: VoiceSession,
    event: ResponseAudioTranscriptDeltaEvent,
  ): MaybePromise;
  onResponseDone?(
    session: VoiceSession,
    event: ResponseDoneEvent,
  ): MaybePromise;
  /** A reply the server asked for has started (its metadata says which). */
  onResponseCreated?(
    session: VoiceSession,
    event: ResponseCreatedEvent,
  ): MaybePromise;
}

type IntervalHandle = ReturnType<typeof setInterval>;

export interface VoiceSessionOptions {
  sessionId: string;
  socket: SidebandSocket;
  callId: string;
  userId: string;
  conversationId: number;
  tz: string;
  toolOpts: ExecuteToolOptions;
  now: () => number;
  setInterval: (fn: () => void, ms: number) => IntervalHandle;
  clearInterval: (handle: IntervalHandle) => void;
  /** Ends the call at OpenAI. Its errors are logged by kind only. */
  hangup: (callId: string) => Promise<void>;
  /** Claims the next connected minute; false at the daily cap. */
  claimMinute: () => Promise<boolean>;
  /** Minutes left today after the route's claim of minute 1. */
  minutesLeftToday: number;
  /** The app draws the allergy card (it listed `allergy`, with write cards on). */
  allergyCard?: boolean;
  handlers?: TurnHandlers;
}

const MINUTE_MS = 60_000;
/** How long a cap line may play before the call ends regardless. */
const CAP_LINE_GRACE_MS = 8_000;
/** Marks the reply that speaks a cap line, so its own response.done ends the call. */
const CAP_END_KIND = "cap_end";

/** The error's kind only: a provider message can quote the key. */
function errorKind(error: unknown): string {
  return error instanceof Error ? error.name : "unknown";
}

/**
 * A message only a client adds: any system message (the server never adds
 * one), or a user message carrying typed text or an image. Spoken turns
 * arrive as `input_audio` parts and pass.
 */
function isAddedText(item: ConversationItem | undefined): boolean {
  if (!item || item.type !== "message") return false;
  if (item.role === "system") return true;
  if (item.role !== "user") return false;
  return (item.content ?? []).some(
    (part) => part.type === "input_text" || part.type === "input_image",
  );
}

export class VoiceSession {
  readonly sessionId: string;
  readonly callId: string;
  readonly userId: string;
  readonly conversationId: number;
  readonly tz: string;
  readonly toolOpts: ExecuteToolOptions;
  readonly startedAt: number;
  readonly allergyCard: boolean;

  private readonly socket: SidebandSocket;
  private readonly opts: VoiceSessionOptions;
  private readonly handlers: TurnHandlers;
  private clock: IntervalHandle | null;
  private capTimer: IntervalHandle | null = null;
  /** Connected minutes claimed: the route claimed the first. */
  private minutesClaimed = 1;
  private minutesLeftToday: number;
  private capEnding = false;
  private pendingCapReason: VoiceEndReason = "session_cap";
  private sessionUpdates = 0;
  private endListeners: (() => void)[] = [];
  private ending: Promise<void> | null = null;
  private reason: VoiceEndReason | null = null;

  constructor(opts: VoiceSessionOptions) {
    this.opts = opts;
    this.sessionId = opts.sessionId;
    this.socket = opts.socket;
    this.callId = opts.callId;
    this.userId = opts.userId;
    this.conversationId = opts.conversationId;
    this.tz = opts.tz;
    this.toolOpts = opts.toolOpts;
    this.allergyCard = opts.allergyCard ?? false;
    this.handlers = opts.handlers ?? {};
    this.minutesLeftToday = opts.minutesLeftToday;
    this.startedAt = opts.now();
    this.socket.on("message", (d) => this.onMessage(d));
    this.socket.on("close", () => void this.end("socket_closed"));
    this.clock = opts.setInterval(() => void this.onTick(), MINUTE_MS);
  }

  get isEnded(): boolean {
    return this.reason !== null;
  }

  get endReason(): VoiceEndReason | null {
    return this.reason;
  }

  /** Called once when the session ends (the registry removes it). */
  onEnd(fn: () => void): void {
    this.endListeners.push(fn);
  }

  /** Sends one client event on the sideband. Dropped after the end. */
  send(event: object): void {
    if (this.isEnded) return;
    this.socket.send(JSON.stringify(event));
  }

  /** Asks the model for a reply. Every reply the server asks for is marked as its own. */
  requestReply(extra: RealtimeResponseCreateParams = {}): void {
    this.send({
      type: "response.create",
      response: {
        ...extra,
        metadata: { ...(extra.metadata ?? {}), ocr_origin: "server" },
      },
    });
  }

  /**
   * Speaks one fixed line as an out-of-band reply (Ruling 3): it is not added
   * to the conversation and can call no tools.
   */
  speakLine(line: string, meta: Record<string, string> = {}): void {
    this.requestReply({
      conversation: "none",
      tools: [],
      instructions: `Say exactly this, word for word, and nothing else: "${line}"`,
      metadata: meta,
    });
  }

  /** Ends the call once: stops the clock, hangs up, closes the socket. */
  end(reason: VoiceEndReason): Promise<void> {
    if (this.ending) return this.ending;
    this.reason = reason;
    this.stopTimers();
    logger.info(
      { sessionId: this.sessionId, reason },
      "coach voice call ended",
    );
    // Set before the socket closes: its own close event re-enters end().
    this.ending = (async () => {
      try {
        await this.opts.hangup(this.callId);
      } catch (error) {
        logger.warn(
          { sessionId: this.sessionId, kind: errorKind(error) },
          "coach voice hangup failed",
        );
      }
    })();
    try {
      this.socket.close();
    } catch (error) {
      logger.warn(
        { kind: errorKind(error) },
        "coach voice sideband close failed",
      );
    }
    for (const fn of this.endListeners.splice(0)) {
      try {
        fn();
      } catch (error) {
        logger.warn(
          { kind: errorKind(error) },
          "coach voice end listener failed",
        );
      }
    }
    return this.ending;
  }

  private stopTimers(): void {
    if (this.clock !== null) {
      this.opts.clearInterval(this.clock);
      this.clock = null;
    }
    if (this.capTimer !== null) {
      this.opts.clearInterval(this.capTimer);
      this.capTimer = null;
    }
  }

  private onMessage(data: unknown): void {
    if (this.isEnded) return;
    let event: { type?: unknown } & Record<string, unknown>;
    try {
      event = JSON.parse(String(data)) as typeof event;
    } catch {
      return;
    }
    if (!event || typeof event.type !== "string") return;
    this.route(event);
  }

  private route(event: { type?: unknown } & Record<string, unknown>): void {
    switch (event.type) {
      case "session.updated":
        // The first is the call's own setup; the server makes no later ones.
        this.sessionUpdates++;
        if (this.sessionUpdates > 1) void this.end("tamper");
        return;
      case "response.created": {
        const response = (
          event as {
            response?: {
              id?: string;
              metadata?: Record<string, string> | null;
            };
          }
        ).response;
        if (response?.metadata?.ocr_origin !== "server") {
          this.socket.send(
            JSON.stringify({
              type: "response.cancel",
              response_id: response?.id,
            }),
          );
          void this.end("tamper");
          return;
        }
        this.callHandler("onResponseCreated", event);
        return;
      }
      case "conversation.item.created":
      case "conversation.item.added":
        if (isAddedText((event as { item?: ConversationItem }).item)) {
          void this.end("tamper");
        }
        return;
      case "conversation.item.input_audio_transcription.completed":
        this.callHandler("onUserTranscript", event);
        return;
      case "conversation.item.input_audio_transcription.failed":
        this.callHandler("onTranscriptFailed", event);
        return;
      case "response.function_call_arguments.done":
        this.callHandler("onToolCall", event);
        return;
      case "response.output_audio_transcript.delta":
        this.callHandler("onAssistantTranscriptDelta", event);
        return;
      case "response.done": {
        const done = event as unknown as ResponseDoneEvent;
        this.callHandler("onResponseDone", event);
        if (
          this.capEnding &&
          done.response?.metadata?.ocr_kind === CAP_END_KIND
        ) {
          void this.end(this.pendingCapReason);
        }
        return;
      }
      default:
        return;
    }
  }

  private callHandler(name: keyof TurnHandlers, event: object): void {
    const fn = this.handlers[name] as
      | ((session: VoiceSession, event: object) => MaybePromise)
      | undefined;
    if (!fn) return;
    try {
      const result = fn(this, event);
      if (result instanceof Promise) {
        result.catch((error: unknown) => {
          logger.warn(
            { handler: name, kind: errorKind(error) },
            "coach voice handler failed",
          );
        });
      }
    } catch (error) {
      logger.warn(
        { handler: name, kind: errorKind(error) },
        "coach voice handler failed",
      );
    }
  }

  /** One tick per connected minute; minute 1 was claimed by the route. */
  private async onTick(): Promise<void> {
    if (this.isEnded || this.capEnding) return;
    if (this.minutesClaimed >= SESSION_MAX_MINUTES) {
      this.capEnd(VOICE_LINES.sessionCapEnd, "session_cap");
      return;
    }
    let claimed: boolean;
    try {
      claimed = await this.opts.claimMinute();
    } catch (error) {
      // Fails closed: a minute that cannot be counted is not given.
      logger.warn({ kind: errorKind(error) }, "coach voice minute not claimed");
      claimed = false;
    }
    if (this.isEnded || this.capEnding) return;
    if (!claimed) {
      this.capEnd(VOICE_LINES.dailyCapEnd, "daily_cap");
      return;
    }
    this.minutesClaimed++;
    // Warn as today's last minute begins: the claim that just succeeded took
    // the one minute left. Starting from 0 (count unknown) never warns.
    const tookLastMinute = this.minutesLeftToday === 1;
    this.minutesLeftToday = Math.max(0, this.minutesLeftToday - 1);
    if (tookLastMinute) {
      this.speakLine(VOICE_LINES.lastMinuteToday, { ocr_kind: "warning" });
    } else if (this.minutesClaimed === SESSION_MAX_MINUTES) {
      this.speakLine(VOICE_LINES.lastMinuteCall, { ocr_kind: "warning" });
    }
  }

  /** Speaks the cap line, then ends on that reply's response.done or after 8 s. */
  private capEnd(line: string, reason: VoiceEndReason): void {
    this.capEnding = true;
    this.pendingCapReason = reason;
    this.stopTimers();
    this.speakLine(line, { ocr_kind: CAP_END_KIND });
    // A one-shot on the injected clock, so tests stay deterministic.
    this.capTimer = this.opts.setInterval(() => {
      void this.end(reason);
    }, CAP_LINE_GRACE_MS);
  }
}
