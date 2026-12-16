/** Pure logic for the Coach v2 home (Phase 2). */

interface MessageLike {
  id: number;
  role: "user" | "assistant" | "system";
  content: string;
}

export interface Exchange<M extends MessageLike> {
  question: M | null;
  replies: M[];
}

/**
 * What the stage shows: the latest question and the Coach's replies after
 * it. A chat that starts with the Coach (an opening brief) has no question.
 * Empty reply rows are dropped; their cards arrive with the card host.
 */
export function latestExchange<M extends MessageLike>(
  messages: M[] | undefined,
): Exchange<M> {
  const list = (messages ?? []).filter((m) => m.role !== "system");
  let lastUser = -1;
  for (let i = list.length - 1; i >= 0; i--) {
    if (list[i].role === "user") {
      lastUser = i;
      break;
    }
  }
  const replies = list
    .slice(lastUser + 1)
    .filter((m) => m.role === "assistant" && m.content.trim().length > 0);
  return { question: lastUser >= 0 ? list[lastUser] : null, replies };
}

/**
 * Until the server keeps one main conversation (Phase 2, PR 3), the home
 * continues the most recently updated coach conversation.
 */
export function newestConversationId(
  conversations: { id: number; updatedAt: string }[] | undefined,
): number | null {
  let best: { id: number; t: number } | null = null;
  for (const c of conversations ?? []) {
    const t = new Date(c.updatedAt).getTime();
    if (best === null || t > best.t) best = { id: c.id, t };
  }
  return best?.id ?? null;
}
