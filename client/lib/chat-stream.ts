/**
 * The parts of a chat stream turn that the two streaming clients share: the
 * recipe chat (`useSendMessage`, useChat.ts) and the Coach chat
 * (`useCoachStream`). Each caller keeps its own event reducer, its epoch
 * guards, how it words an outcome for the user, and the behaviour that is
 * deliberately different: recipe/remix turns poll after a cut-off stream
 * (the server keeps generating), and only the Coach stream records the
 * "Coach replied" mark.
 *
 * `queryClient` is always passed in, never imported: the recipe hook uses
 * the provider's client, the Coach hook the app singleton.
 */

import type { QueryClient } from "@tanstack/react-query";
import { getApiUrl, notifyIfStreamSessionExpired } from "@/lib/query-client";
import { chatMessagesKey } from "@/lib/query-keys";
import { getDeviceTimezone } from "@/lib/timezone";
import { parseErrorCode } from "@/lib/chat-error-copy";
import { raiseIfAiSharingRequired } from "@/lib/ai-sharing-events";
import {
  streamSse,
  watchStreamHealth,
  pollUntilTurnSettled,
  type SseOutcome,
  type StreamHealthTrip,
  type StreamSseOptions,
} from "@/lib/sse-xhr";

export interface OpenChatStreamOptions {
  conversationId: number;
  /** The token read for this send; null sends no Authorization header. */
  token: string | null;
  /** The JSON request body, already serialized. */
  body: string;
  timeoutMs: number;
  inactivityMs: number;
  signal: AbortSignal;
  onEvent: StreamSseOptions["onEvent"];
  onClose: (outcome: SseOutcome) => void;
  /** Device went offline, or a resume landed on a dead socket. */
  onHealthTrip: (reason: StreamHealthTrip) => void;
}

/**
 * Sends one chat turn and watches it for going offline or a dead socket.
 * Synchronous up to the request going out (the callers' tests drive the
 * XHR a fixed number of microtasks after the token read). Returns the
 * health guard's `dispose`; call it wherever the stream ends.
 */
export function openChatStream({
  conversationId,
  token,
  body,
  timeoutMs,
  inactivityMs,
  signal,
  onEvent,
  onClose,
  onHealthTrip,
}: OpenChatStreamOptions): () => void {
  // X-Timezone is required, not decorative: the server anchors notebook
  // follow-up dates and the coach's "today" in this zone, and falls back to
  // UTC without it. This raw XHR bypasses `apiRequest`, so every header is
  // set here.
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "X-Timezone": getDeviceTimezone(),
  };
  if (token) headers["Authorization"] = `Bearer ${token}`;

  const health = watchStreamHealth(onHealthTrip);
  try {
    streamSse({
      // Resolved like apiRequest's URLs, so a base with a trailing slash
      // does not double the separator.
      url: new URL(
        `/api/chat/conversations/${conversationId}/messages`,
        getApiUrl(),
      ).href,
      body,
      headers,
      timeoutMs,
      inactivityMs,
      signal,
      onEvent,
      onBytes: health.noteBytes,
      onClose,
    });
  } catch (err) {
    // The caller never receives `dispose` on a throw: release the
    // onlineManager / AppState listeners here.
    health.dispose();
    throw err;
  }
  return health.dispose;
}

/**
 * A stream the server refused (non-2xx). This raw XHR bypasses the
 * apiRequest 401 interceptor, so a dead token must still end the session
 * (with the toast); sending a message is something the user started, so a
 * refusal for AI being off opens the question (privacy audit H3). Returns
 * the machine-readable code — each caller picks its own copy from it, never
 * from the response body.
 */
export function handleChatStreamRefusal(
  status: number,
  responseText: string,
  token: string | null,
): string | undefined {
  void notifyIfStreamSessionExpired(status, responseText, token);
  const code = parseErrorCode(responseText);
  raiseIfAiSharingRequired(code);
  return code;
}

/**
 * After a quiet abort the server may still be saving the turn: poll the
 * conversation's messages until it settles. Returns the cancel function.
 */
export function pollChatTurnSettled(
  queryClient: QueryClient,
  conversationId: number,
): () => void {
  return pollUntilTurnSettled(queryClient, chatMessagesKey(conversationId));
}

/**
 * A turn was cut off on purpose (the screen closed or unmounted mid-reply),
 * and the server settles it after we're gone: a saved reply, a saved
 * partial, or a refunded turn. Mark the conversation and the list stale so
 * the next view refetches instead of serving the pre-settle cache.
 * `refetchType: "none"` defers that refetch to the next observer instead of
 * racing the server's still-in-flight write (#1060).
 */
export function markChatTurnStale(
  queryClient: QueryClient,
  conversationId: number,
): void {
  void queryClient.invalidateQueries({
    queryKey: chatMessagesKey(conversationId),
    refetchType: "none",
  });
  void queryClient.invalidateQueries({
    queryKey: ["/api/chat/conversations"],
    refetchType: "none",
  });
}
