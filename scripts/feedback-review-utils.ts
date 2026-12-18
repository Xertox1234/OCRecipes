/**
 * Pure helpers for scripts/feedback-review.ts (Coach v2 step 1): the
 * argument parser, the local-database check that gates `--allow-prod`, and
 * the shape of one reviewed reply. Kept apart so tests import them without
 * opening a database pool.
 */
import { readChatMessageFeedback } from "@shared/constants/chat-message-feedback";

export interface FeedbackReviewArgs {
  /** How far back to look, by the rating's time. */
  days: number;
  /** At most this many rated replies, newest first. */
  limit: number;
  /** Earlier messages to include before each reply. */
  context: number;
  allowProd: boolean;
}

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

/**
 * True only for a database on this machine: a localhost/loopback host, or no
 * host at all (a Unix socket). Anything else — Railway's proxy or internal
 * host included — counts as production. It reads the URL, not NODE_ENV:
 * `railway run` does not set NODE_ENV.
 */
export function isLocalDatabaseUrl(url: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:")
    return false;
  return parsed.hostname === "" || LOCAL_HOSTS.has(parsed.hostname);
}

function intFlag(
  value: string | undefined,
  flag: string,
  min: number,
  max: number,
): number {
  const n = Number(value);
  if (value === undefined || !Number.isInteger(n) || n < min || n > max)
    throw new Error(`${flag} takes a whole number from ${min} to ${max}`);
  return n;
}

export function parseFeedbackReviewArgs(
  argv: readonly string[],
): FeedbackReviewArgs {
  const args: FeedbackReviewArgs = {
    days: 7,
    limit: 50,
    context: 6,
    allowProd: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    if (flag === "--allow-prod") args.allowProd = true;
    else if (flag === "--days") args.days = intFlag(argv[++i], flag, 1, 90);
    else if (flag === "--limit") args.limit = intFlag(argv[++i], flag, 1, 500);
    else if (flag === "--context")
      args.context = intFlag(argv[++i], flag, 0, 20);
    else throw new Error(`Unknown argument: ${flag}`);
  }
  return args;
}

export interface FeedbackReviewRow {
  messageId: number;
  conversationId: number;
  createdAt: string;
  feedback: ReturnType<typeof readChatMessageFeedback>;
  /** The saved AI call record (route, model, timing, cost), or null. */
  ai: unknown;
  reply: string;
  /** The messages before the reply, oldest first. */
  before: { id: number; role: string; content: string }[];
}

/** One rated reply and the messages before it, as the report prints it. */
export function shapeFeedbackReviewRow(
  reply: {
    id: number;
    conversationId: number;
    content: string;
    createdAt: Date;
    metadata: unknown;
  },
  earlierNewestFirst: readonly { id: number; role: string; content: string }[],
): FeedbackReviewRow {
  const metadata =
    typeof reply.metadata === "object" && reply.metadata !== null
      ? (reply.metadata as Record<string, unknown>)
      : {};
  return {
    messageId: reply.id,
    conversationId: reply.conversationId,
    createdAt: reply.createdAt.toISOString(),
    feedback: readChatMessageFeedback(metadata),
    ai: metadata.ai ?? null,
    reply: reply.content,
    before: [...earlierNewestFirst].reverse(),
  };
}
