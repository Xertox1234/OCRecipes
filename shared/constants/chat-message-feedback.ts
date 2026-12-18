/**
 * Thumbs on a saved Coach reply (Coach v2 step 1). A rating is stored on the
 * reply itself as `metadata.feedback`: up or down, for a down an optional
 * reason from this fixed list, and when. Never free text, which would collect
 * more health data (the same rule as reply reports, chat-message-report.ts).
 */
export const CHAT_MESSAGE_FEEDBACK_REASONS = [
  { id: "wrong_info", label: "Wrong information" },
  { id: "not_helpful", label: "Didn't help" },
  { id: "ignored_my_profile", label: "Ignored my profile" },
  { id: "unsafe", label: "Unsafe" },
  { id: "other", label: "Something else" },
] as const;

export type ChatMessageFeedbackReason =
  (typeof CHAT_MESSAGE_FEEDBACK_REASONS)[number]["id"];

export const CHAT_MESSAGE_FEEDBACK_REASON_IDS =
  CHAT_MESSAGE_FEEDBACK_REASONS.map((r) => r.id) as [
    ChatMessageFeedbackReason,
    ...ChatMessageFeedbackReason[],
  ];

export type ChatMessageFeedbackRating = "up" | "down";

/** `metadata.feedback` on a saved assistant message; `at` is set by the server. */
export interface ChatMessageFeedback {
  rating: ChatMessageFeedbackRating;
  reason?: ChatMessageFeedbackReason;
  at: string;
}

export function isChatMessageFeedbackReason(
  x: unknown,
): x is ChatMessageFeedbackReason {
  return (CHAT_MESSAGE_FEEDBACK_REASON_IDS as readonly unknown[]).includes(x);
}

/** The rating saved on a message, or null when it has none (or a bad one). */
export function readChatMessageFeedback(
  metadata: unknown,
): ChatMessageFeedback | null {
  if (typeof metadata !== "object" || metadata === null) return null;
  const fb = (metadata as { feedback?: unknown }).feedback;
  if (typeof fb !== "object" || fb === null) return null;
  const { rating, reason, at } = fb as Record<string, unknown>;
  if (rating !== "up" && rating !== "down") return null;
  if (typeof at !== "string") return null;
  return {
    rating,
    ...(rating === "down" && isChatMessageFeedbackReason(reason) && { reason }),
    at,
  };
}
