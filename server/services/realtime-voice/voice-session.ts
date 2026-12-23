/**
 * Coach realtime voice (roadmap V3): one call's sideband session. The server
 * joins the call's WebSocket (`?call_id=rtc_…`) and is the only side that may
 * ask the model for a reply (`create_response` is off). This object:
 * - guards the call: a reply the server did not ask for (proved by a one-time
 *   mark only the server knows), a settings change from the session the
 *   route built, or an item only a client adds hangs the call up (plan Review
 *   Focus 2);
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
  RealtimeSessionCreateRequest,
  ResponseAudioTranscriptDeltaEvent,
  ResponseCreatedEvent,
  ResponseDoneEvent,
  ResponseFunctionCallArgumentsDoneEvent,
} from "openai/resources/realtime/realtime";
import { randomUUID } from "node:crypto";
import { logger } from "../../lib/logger";
import type { ExecuteToolOptions } from "../coach-tools/types";
import { SESSION_MAX_MINUTES, VOICE_LINES } from "./config";
import {
  TRANSCRIPT_WAIT_MS,
  noteSpeechCleared,
  noteSpeechStarted,
  noteTurnCommitted,
} from "./user-turn-state";
import { getVoiceCardState, noteReplyStarted } from "./voice-card-state";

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
  /** A committed turn had no transcript or failure in TRANSCRIPT_WAIT_MS. */
  onTranscriptTimeout?(
    session: VoiceSession,
    event: { item_id: string },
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
  /** A reply the server asked for has started (`session.replyKind` says which). */
  onResponseCreated?(
    session: VoiceSession,
    event: ResponseCreatedEvent,
  ): MaybePromise;
  /** The call ended (once). `end()` waits for it. */
  onEnd?(session: VoiceSession): MaybePromise;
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
  /**
   * Minutes left today after the route's claim of minute 1; null when the
   * count could not be read (no "last minute today" warning then). 0 means
   * this call starts on today's last minute: it is said at once.
   */
  minutesLeftToday: number | null;
  /**
   * The session the route built for the call. A settings update that differs
   * from it (instructions, tool names, create_response, text output) hangs up; without it
   * every settings update does (fails closed).
   */
  expectedSession?: RealtimeSessionCreateRequest;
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

/** A `response.done` frame's reply id, read through a guard (provider frame). */
export function responseDoneId(event: unknown): string | undefined {
  if (typeof event !== "object" || event === null) return undefined;
  const response = (event as { response?: unknown }).response;
  if (typeof response !== "object" || response === null) return undefined;
  const id = (response as { id?: unknown }).id;
  return typeof id === "string" ? id : undefined;
}

/** A content part's type, read loosely: a client may send any. */
function partTypes(item: { content?: unknown }): string[] {
  return Array.isArray(item.content)
    ? item.content.map((part) => String((part as { type?: unknown })?.type))
    : [];
}

/**
 * An item only a client adds: any system message (the server never adds
 * one), a user message carrying typed text or an image, an assistant message
 * carrying text (the model speaks: its own parts are `output_audio`), or a
 * tool result for a call the server did not answer itself. Spoken turns,
 * the model's speech and its tool calls pass.
 */
function isForeignItem(
  item: ConversationItem | undefined,
  sentCallIds: ReadonlySet<string>,
): boolean {
  if (!item) return false;
  if (item.type === "function_call_output") {
    return !sentCallIds.has(item.call_id);
  }
  if (item.type !== "message") return false;
  if (item.role === "system") return true;
  const types = partTypes(item);
  if (item.role === "user") {
    return types.some((t) => t === "input_text" || t === "input_image");
  }
  return types.some((t) => t === "text" || t === "output_text");
}

/**
 * The parts of a session a settings change may not touch. Text output is one:
 * only the spoken reply's transcript is screened and stored. The route does
 * not send `output_modalities`, and OpenAI echoes its default (["audio"]), so
 * the digest asks only whether text is on.
 */
function sessionDigest(session: unknown): string {
  const s = (session ?? {}) as {
    instructions?: unknown;
    tools?: unknown;
    output_modalities?: unknown;
    audio?: {
      input?: { turn_detection?: { create_response?: unknown } | null };
    };
  };
  const tools = Array.isArray(s.tools)
    ? s.tools.map((t) => String((t as { name?: unknown })?.name)).sort()
    : [];
  return JSON.stringify([
    s.instructions ?? null,
    tools,
    s.audio?.input?.turn_detection?.create_response ?? null,
    Array.isArray(s.output_modalities) && s.output_modalities.includes("text"),
  ]);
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
  /** One wait per committed turn for its transcript (one-shots). */
  private readonly transcriptTimers = new Set<IntervalHandle>();
  /** Connected minutes claimed: the route claimed the first. */
  private minutesClaimed = 1;
  private minutesLeftToday: number;
  private capEnding = false;
  private pendingCapReason: VoiceEndReason = "session_cap";
  private readonly expectedDigest: string | null;
  /**
   * One-time marks of replies asked for and not yet started → their kind, and
   * the write card live when each was asked for (voice-card-state.ts).
   */
  private readonly pendingReplies = new Map<
    string,
    { kind: string | null; cardId: string | null }
  >();
  /** Replies started with a valid mark → their kind (null: not scripted). */
  private readonly replyKinds = new Map<string, string | null>();
  /** Tool calls the server sent a result for. */
  private readonly sentCallIds = new Set<string>();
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
    this.minutesLeftToday = opts.minutesLeftToday ?? 0;
    this.expectedDigest = opts.expectedSession
      ? sessionDigest(opts.expectedSession)
      : null;
    this.startedAt = opts.now();
    this.socket.on("message", (d) => this.onMessage(d));
    this.socket.on("close", () => void this.end("socket_closed"));
    this.clock = opts.setInterval(() => void this.onTick(), MINUTE_MS);
    // The call starts on today's last minute (the count was read: 0 left).
    if (opts.minutesLeftToday === 0) {
      this.speakLine(VOICE_LINES.lastMinuteToday, { ocr_kind: "warning" });
    }
  }

  /**
   * The kind of a reply the server asked for, from its own record (never the
   * echo): the `ocr_kind` it was asked with, null for an unscripted reply,
   * undefined for a reply it does not know.
   */
  replyKind(responseId: string): string | null | undefined {
    return this.replyKinds.get(responseId);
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
    const item = event as {
      type?: unknown;
      item?: { type?: unknown; call_id?: unknown };
    };
    if (
      item.type === "conversation.item.create" &&
      item.item?.type === "function_call_output" &&
      typeof item.item.call_id === "string"
    ) {
      this.sentCallIds.add(item.item.call_id);
    }
    this.socket.send(JSON.stringify(event));
  }

  /**
   * Deletes a user turn from the model's conversation, so no later reply can
   * answer it. For a turn handed to the written Coach or not caught: the
   * model has its audio either way (owner ruling, 2026-12-23).
   */
  forgetUserTurn(itemId: string | undefined): void {
    if (itemId === undefined) return;
    this.send({ type: "conversation.item.delete", item_id: itemId });
  }

  /**
   * Asks the model for a reply. Each carries a one-time mark (`ocr_nonce`)
   * the server records with the reply's kind: only a reply started with a
   * recorded mark is the server's.
   */
  requestReply(extra: RealtimeResponseCreateParams = {}): void {
    if (this.isEnded) return;
    const nonce = randomUUID();
    this.pendingReplies.set(nonce, {
      kind: extra.metadata?.ocr_kind ?? null,
      cardId: getVoiceCardState(this).liveCardId,
    });
    this.send({
      type: "response.create",
      response: {
        ...extra,
        metadata: {
          ...(extra.metadata ?? {}),
          ocr_origin: "server",
          ocr_nonce: nonce,
        },
      },
    });
  }

  /**
   * Speaks one fixed line as an out-of-band reply (Ruling 3): it is not added
   * to the conversation, is made from an empty context and can call no tools.
   */
  speakLine(line: string, meta: Record<string, string> = {}): void {
    this.requestReply({
      conversation: "none",
      // An empty context: the line is made from its instruction alone and
      // never sees the conversation (e.g. the request before a hand-off).
      // Scripted lines skip the backstop, so they must not draw on it.
      input: [],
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
    this.ending = Promise.all([this.hangUp(), this.runEndHandler()]).then(
      () => undefined,
    );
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

  private async hangUp(): Promise<void> {
    try {
      await this.opts.hangup(this.callId);
    } catch (error) {
      logger.warn(
        { sessionId: this.sessionId, kind: errorKind(error) },
        "coach voice hangup failed",
      );
    }
  }

  private async runEndHandler(): Promise<void> {
    try {
      await this.handlers.onEnd?.(this);
    } catch (error) {
      logger.warn(
        { sessionId: this.sessionId, kind: errorKind(error) },
        "coach voice end handler failed",
      );
    }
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
    for (const handle of this.transcriptTimers) this.opts.clearInterval(handle);
    this.transcriptTimers.clear();
  }

  /**
   * Waits TRANSCRIPT_WAIT_MS for a committed turn's transcript. A one-shot on
   * the injected clock (as capEnd's), so tests stay deterministic.
   */
  private waitForTranscript(itemId: unknown): void {
    if (typeof itemId !== "string" || !this.handlers.onTranscriptTimeout) {
      return;
    }
    const handle = this.opts.setInterval(() => {
      this.opts.clearInterval(handle);
      this.transcriptTimers.delete(handle);
      if (this.isEnded) return;
      this.callHandler("onTranscriptTimeout", { item_id: itemId });
    }, TRANSCRIPT_WAIT_MS);
    this.transcriptTimers.add(handle);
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
        // The call's own setup echoes the session the route built; anything
        // else is a change the server did not make.
        if (
          this.expectedDigest === null ||
          sessionDigest((event as { session?: unknown }).session) !==
            this.expectedDigest
        ) {
          void this.end("tamper");
        }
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
        const nonce = response?.metadata?.ocr_nonce;
        const asked =
          typeof nonce === "string"
            ? this.pendingReplies.get(nonce)
            : undefined;
        if (asked === undefined || !response?.id) {
          this.socket.send(
            JSON.stringify({
              type: "response.cancel",
              response_id: response?.id,
            }),
          );
          void this.end("tamper");
          return;
        }
        // A mark is good once.
        this.pendingReplies.delete(nonce as string);
        this.replyKinds.set(response.id, asked.kind);
        if (asked.kind === null) {
          noteReplyStarted(this, response.id, asked.cardId);
        }
        this.callHandler("onResponseCreated", event);
        return;
      }
      case "conversation.item.created":
      case "conversation.item.added":
        if (
          isForeignItem(
            (event as { item?: ConversationItem }).item,
            this.sentCallIds,
          )
        ) {
          void this.end("tamper");
        }
        return;
      case "input_audio_buffer.speech_started":
        noteSpeechStarted(this);
        return;
      case "input_audio_buffer.cleared":
        noteSpeechCleared(this);
        return;
      case "input_audio_buffer.committed":
        noteTurnCommitted(this, event.item_id);
        this.waitForTranscript(event.item_id);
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
        this.callHandler("onResponseDone", event);
        const doneId = responseDoneId(event);
        if (
          this.capEnding &&
          doneId !== undefined &&
          this.replyKinds.get(doneId) === CAP_END_KIND
        ) {
          void this.end(this.pendingCapReason);
        }
        return;
      }
      default:
        return;
    }
  }

  private callHandler(
    name: Exclude<keyof TurnHandlers, "onEnd">,
    event: object,
  ): void {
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
