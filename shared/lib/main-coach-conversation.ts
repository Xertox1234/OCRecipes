/**
 * Coach v2 one continuous chat: the user's one main coach conversation is
 * marked `metadata.main = true` (spec 2026-12-16 coach-v2 phase 2).
 */
export function isMainCoachConversation(conversation: {
  type: string;
  metadata?: Record<string, unknown> | null;
}): boolean {
  return conversation.type === "coach" && conversation.metadata?.main === true;
}
