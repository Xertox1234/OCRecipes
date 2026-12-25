/**
 * Coach realtime voice (roadmap V3): place the phone's call with OpenAI. The
 * phone sends its WebRTC offer here; the server posts it with our key, so the
 * phone never holds one, and hands back the answer.
 */
import { randomUUID } from "node:crypto";
import { fetch, FormData, WebSocket } from "undici";
import type { RealtimeSessionCreateRequest } from "openai/resources/realtime/realtime";
import { AI_DAILY_CAPS } from "@shared/types/premium";
import { logAiSend } from "../../lib/ai-send-log";
import { logger } from "../../lib/logger";
import { storage } from "../../storage";
import type { ExecuteToolOptions } from "../coach-tools/types";
import { get, register } from "./registry";
import { buildTurnHandlers } from "./turn-handlers";
import {
  VoiceSession,
  type SidebandSocket,
  type TurnHandlers,
} from "./voice-session";

const CALLS_URL = "https://api.openai.com/v1/realtime/calls";
const SIDEBAND_URL = "wss://api.openai.com/v1/realtime";
/**
 * Placing or hanging up a call is one short POST; a stuck one must not hold
 * the minute or the shutdown.
 */
const OPENAI_CALL_TIMEOUT_MS = 15_000;

type FetchImpl = (
  url: string,
  init: {
    method: "POST";
    headers: Record<string, string>;
    body?: FormData;
    signal?: AbortSignal;
  },
) => Promise<{
  ok: boolean;
  status: number;
  headers: { get(name: string): string | null };
  text(): Promise<string>;
}>;

/**
 * POST the offer to /v1/realtime/calls. `sdp` and `session` go as plain
 * string form fields: step 0 found that file parts are refused. undici's own
 * fetch and FormData are used together, the pairing step 0 proved.
 *
 * Errors carry fixed text only. A refused call's body can quote the key, so
 * it is never read.
 */
export async function placeCall(
  sdp: string,
  session: object,
  fetchImpl: FetchImpl = fetch,
): Promise<{ answerSdp: string; callId: string }> {
  const form = new FormData();
  form.set("sdp", sdp);
  form.set("session", JSON.stringify(session));
  logAiSend("voice-call", ["openai"]);
  const res = await fetchImpl(CALLS_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.AI_INTEGRATIONS_OPENAI_API_KEY ?? ""}`,
    },
    body: form,
    signal: AbortSignal.timeout(OPENAI_CALL_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`realtime call refused: ${res.status}`);
  const callId = res.headers.get("location")?.split("/").pop() ?? "";
  if (!/^rtc_/.test(callId)) {
    throw new Error("realtime call: no rtc_ id in the Location header");
  }
  return { answerSdp: await res.text(), callId };
}

/** What the sideband needs to run the call. */
export interface SidebandContext {
  userId: string;
  conversationId: number;
  tz: string;
  toolOpts: ExecuteToolOptions;
  /** Minutes left today after the route's claim of minute 1; null if unknown. */
  minutesLeftToday: number | null;
  /** The session placed with the call: settings updates must match it. */
  expectedSession?: RealtimeSessionCreateRequest;
  /** The app draws the allergy card (written record, Task 7). */
  allergyCard?: boolean;
}

/** Collaborators of a sideband session; tests pass fakes. */
export interface SidebandDeps {
  openSocket?: (callId: string) => SidebandSocket;
  hangup?: (callId: string) => Promise<void>;
  claimMinute?: () => Promise<boolean>;
  handlers?: TurnHandlers;
}

/** The error's kind only: a provider message can quote the key. */
function errorKind(error: unknown): string {
  return error instanceof Error ? error.name : "unknown";
}

/**
 * Ends a call at OpenAI: POST /v1/realtime/calls/{id}/hangup, the path the
 * SDK's `realtime.calls.hangup` uses. Sent to api.openai.com like placing
 * the call and the sideband, never to AI_INTEGRATIONS_OPENAI_BASE_URL, so all
 * three reach the same host. Rejects with fixed text; callers log the kind.
 */
export async function hangUpCall(
  callId: string,
  fetchImpl: FetchImpl = fetch,
): Promise<void> {
  const res = await fetchImpl(
    `${CALLS_URL}/${encodeURIComponent(callId)}/hangup`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.AI_INTEGRATIONS_OPENAI_API_KEY ?? ""}`,
      },
      signal: AbortSignal.timeout(OPENAI_CALL_TIMEOUT_MS),
    },
  );
  if (!res.ok) throw new Error(`realtime hangup refused: ${res.status}`);
}

/**
 * Joins the call's sideband with our key (step 0 proved the URL and the
 * header). undici's WebSocket, as for placing the call; it takes the
 * Authorization header and reports failures as events, never a throw.
 * Sends before the join are queued; frames that are not text are dropped.
 */
function openSidebandSocket(callId: string): SidebandSocket {
  const ws = new WebSocket(
    `${SIDEBAND_URL}?call_id=${encodeURIComponent(callId)}`,
    {
      headers: {
        Authorization: `Bearer ${process.env.AI_INTEGRATIONS_OPENAI_API_KEY ?? ""}`,
      },
    },
  );
  const queued: string[] = [];
  ws.addEventListener("open", () => {
    for (const data of queued.splice(0)) ws.send(data);
  });
  ws.addEventListener("error", () => {
    // No detail is logged: the event carries no kind worth keeping, and a
    // refused join is followed by "close", which ends the session.
    logger.warn("coach voice sideband error");
  });
  return {
    send(data) {
      if (ws.readyState === WebSocket.CONNECTING) queued.push(data);
      else if (ws.readyState === WebSocket.OPEN) ws.send(data);
    },
    close() {
      if (ws.readyState !== WebSocket.CLOSED) ws.close();
    },
    on(ev, fn) {
      if (ev === "message") {
        ws.addEventListener("message", (e) => {
          if (typeof e.data === "string") fn(e.data);
        });
      } else {
        ws.addEventListener("close", () => fn());
      }
    },
  };
}

/**
 * Joins the call's sideband, builds its VoiceSession, registers it (ending
 * the user's earlier call) and returns the session id.
 */
export function startSideband(
  callId: string,
  ctx: SidebandContext,
  deps: SidebandDeps = {},
): string {
  const sessionId = randomUUID();
  const session = new VoiceSession({
    sessionId,
    socket: (deps.openSocket ?? openSidebandSocket)(callId),
    callId,
    userId: ctx.userId,
    conversationId: ctx.conversationId,
    tz: ctx.tz,
    toolOpts: ctx.toolOpts,
    now: () => Date.now(),
    setInterval: (fn, ms) => setInterval(fn, ms),
    clearInterval: (handle) => clearInterval(handle),
    hangup: deps.hangup ?? hangUpCall,
    claimMinute:
      deps.claimMinute ??
      (() =>
        storage.claimDailyAiCall(
          ctx.userId,
          "realtimeVoiceMinute",
          AI_DAILY_CAPS.realtimeVoiceMinute,
        )),
    minutesLeftToday: ctx.minutesLeftToday,
    expectedSession: ctx.expectedSession,
    allergyCard: ctx.allergyCard ?? false,
    handlers: deps.handlers ?? buildTurnHandlers(),
  });
  register(session);
  return sessionId;
}

/**
 * Ends the user's own call. Another user's id, an unknown id or an ended
 * call is a no-op.
 */
export function endSideband(sessionId: string, userId: string): void {
  const session = get(sessionId, userId);
  if (!session) return;
  void session.end("user").catch((error: unknown) => {
    logger.warn({ kind: errorKind(error) }, "coach voice end failed");
  });
}
