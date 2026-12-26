/**
 * Coach v2 home: which question "Try again" may ask anew. The server takes
 * the old question and its reply out of the chat, so only the newest typed
 * question of the main chat qualifies. Spec:
 * docs/superpowers/specs/2026-12-26-coach-v2-phase6-finish-design.md, A.
 */
import { isSafetyReplyText } from "@shared/constants/coach-safety-messages";
import { isFinderBlockType } from "@shared/schemas/recipe-finder";
import { isPhotoTurnText } from "./coach-chat-utils";
import type { TimelineMessage, TimelineRow } from "./timeline-utils";

export interface RetryQuestion {
  /** The saved question the new send replaces. */
  messageId: number;
  content: string;
  /** Its reply, which goes too. */
  replyId: number;
}

function hasFinderBlock(metadata: unknown): boolean {
  const blocks = (metadata as { blocks?: unknown } | null | undefined)?.blocks;
  return (
    Array.isArray(blocks) &&
    blocks.some(
      (b: { type?: unknown } | null) =>
        typeof b?.type === "string" && isFinderBlockType(b.type),
    )
  );
}

export function retryQuestion(
  rows: readonly TimelineRow[],
  /** The main chat: the timeline joins others, which a send can't change. */
  conversationId: number | null,
): RetryQuestion | null {
  if (conversationId === null) return null;
  const newest: TimelineMessage[] = [];
  for (let i = rows.length - 1; i >= 0 && newest.length < 2; i--) {
    const row = rows[i];
    if (row.kind === "message") newest.push(row.message);
  }
  const [reply, question] = newest;
  if (reply?.role !== "assistant" || question?.role !== "user") return null;
  if (
    reply.conversationId !== conversationId ||
    question.conversationId !== conversationId
  ) {
    return null;
  }
  const tap = question.metadata as { finderInput?: unknown } | null | undefined;
  if (
    !question.content.trim() ||
    isPhotoTurnText(question.content) ||
    tap?.finderInput === true ||
    hasFinderBlock(reply.metadata) ||
    isSafetyReplyText(reply.content)
  ) {
    return null;
  }
  return {
    messageId: question.id,
    content: question.content,
    replyId: reply.id,
  };
}

/** The exchange being asked again, by message id. */
export interface Replaced {
  from: number;
  to: number;
}

/**
 * The timeline without the exchange being replaced. Hidden, not removed: if
 * the send fails the server still has it, and it is simply shown again.
 */
export function withoutReplaced<P extends readonly TimelineMessage[]>(
  pages: readonly P[],
  replaced: Replaced | null,
): readonly (readonly TimelineMessage[])[] {
  if (!replaced) return pages;
  return pages.map((page) =>
    page.filter((m) => m.id < replaced.from || m.id > replaced.to),
  );
}
