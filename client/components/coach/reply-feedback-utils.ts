import type { QueryClient, InfiniteData } from "@tanstack/react-query";

import { chatMessagesKey } from "@/lib/query-keys";
import { COACH_TIMELINE_KEY } from "@/hooks/useCoachTimeline";
import type { TimelinePage } from "@/components/coach/timeline-utils";
import type {
  ChatMessageFeedback,
  ChatMessageFeedbackRating,
} from "@shared/constants/chat-message-feedback";

/**
 * A message's metadata with `feedback` set, or removed (null). As on the
 * server, metadata left empty becomes null.
 */
export function withFeedback(
  metadata: unknown,
  feedback: ChatMessageFeedback | null,
): Record<string, unknown> | null {
  const base =
    typeof metadata === "object" && metadata !== null
      ? { ...(metadata as Record<string, unknown>) }
      : {};
  if (feedback) return { ...base, feedback };
  delete base.feedback;
  return Object.keys(base).length > 0 ? base : null;
}

/** Tapping the thumb already chosen takes the rating back. */
export function nextRatingStep(
  current: ChatMessageFeedbackRating | null,
  tapped: ChatMessageFeedbackRating,
): "set" | "clear" {
  return current === tapped ? "clear" : "set";
}

interface WithMetadata {
  id: number;
  metadata?: unknown;
}

function patchList<T extends WithMetadata>(
  list: T[],
  messageId: number,
  feedback: ChatMessageFeedback | null,
): T[] {
  return list.map((m) =>
    m.id === messageId
      ? { ...m, metadata: withFeedback(m.metadata, feedback) }
      : m,
  );
}

/**
 * Write a reply's new rating into every cache that holds it: the chat's
 * message list and the Coach v2 timeline. A cache not loaded stays unloaded.
 */
export function patchFeedbackInCaches(
  queryClient: QueryClient,
  conversationId: number,
  messageId: number,
  feedback: ChatMessageFeedback | null,
): void {
  queryClient.setQueryData<WithMetadata[]>(
    chatMessagesKey(conversationId),
    (old) => (old ? patchList(old, messageId, feedback) : old),
  );
  // And in a stretch of the past, keyed under it.
  queryClient.setQueriesData<InfiniteData<TimelinePage>>(
    { queryKey: COACH_TIMELINE_KEY },
    (old) =>
      old
        ? {
            ...old,
            pages: old.pages.map((p) => ({
              ...p,
              messages: patchList(p.messages, messageId, feedback),
            })),
          }
        : old,
  );
}
