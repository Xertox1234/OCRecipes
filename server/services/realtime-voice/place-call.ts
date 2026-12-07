/**
 * Coach realtime voice (roadmap V3): place the phone's call with OpenAI. The
 * phone sends its WebRTC offer here; the server posts it with our key, so the
 * phone never holds one, and hands back the answer.
 */
import { randomUUID } from "node:crypto";
import { fetch, FormData } from "undici";
import type { ExecuteToolOptions } from "../coach-tools/types";

const CALLS_URL = "https://api.openai.com/v1/realtime/calls";

type FetchImpl = (
  url: string,
  init: { method: "POST"; headers: Record<string, string>; body: FormData },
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
  const res = await fetchImpl(CALLS_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.AI_INTEGRATIONS_OPENAI_API_KEY ?? ""}`,
    },
    body: form,
  });
  if (!res.ok) throw new Error(`realtime call refused: ${res.status}`);
  const callId = res.headers.get("location")?.split("/").pop() ?? "";
  if (!/^rtc_/.test(callId)) {
    throw new Error("realtime call: no rtc_ id in the Location header");
  }
  return { answerSdp: await res.text(), callId };
}

/** What the sideband needs to run the call (Task 4 may add fields). */
export interface SidebandContext {
  userId: string;
  conversationId: number;
  tz: string;
  toolOpts: ExecuteToolOptions;
}

/**
 * TASK 4 HAND-OVER POINT. Task 4 replaces this stub: it joins the call's
 * sideband WebSocket, builds the VoiceSession, registers it and returns its
 * id. Until then it only mints the id.
 */
export function startSideband(_callId: string, _ctx: SidebandContext): string {
  return randomUUID();
}

/**
 * TASK 4 HAND-OVER POINT. Ends the user's own call: Task 4 looks the session
 * up by id AND user (registry `get(sessionId, userId)`) and ends it, so
 * another user's id finds nothing. Idempotent: an unknown or ended session is
 * a no-op. Until the registry lands there is nothing to end.
 */
export function endSideband(_sessionId: string, _userId: string): void {}
