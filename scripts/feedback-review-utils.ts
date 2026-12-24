/**
 * Helpers for scripts/feedback-review.ts (Coach v2 step 1): the argument
 * parser, the two local-database checks that gate `--allow-prod`, and the
 * shape of one reviewed reply. Kept apart so tests import them without
 * opening a database pool.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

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
 * True only for a database on this machine: every host the connection could
 * use is a loopback name or a Unix socket path. The host is resolved the way
 * pg resolves it — a `?host=` value wins over the URL's hostname, and with no
 * host at all `PGHOST` decides (unset: the local socket) — so a URL cannot
 * read "localhost" while connecting elsewhere. `hostaddr` is refused outright.
 * Anything else, Railway's proxy or internal host included, counts as
 * production. It reads the URL, not NODE_ENV: `railway run` does not set it.
 */
export function isLocalDatabaseUrl(
  url: string,
  env: Readonly<Record<string, string | undefined>> = process.env,
): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:")
    return false;
  if (parsed.searchParams.has("hostaddr")) return false;
  const host =
    parsed.searchParams.get("host") || parsed.hostname || env.PGHOST || "";
  return host
    .split(",")
    .every((h) => h === "" || h.startsWith("/") || LOCAL_HOSTS.has(h));
}

/**
 * A port-forward to a remote database has a local URL, so the URL alone proves
 * nothing. True only when the server's own `postmaster.pid` (process id, start
 * time, data directory) is the file at that path on this machine. Anything
 * that cannot be proved is false: no answer, an unreadable file, or a database
 * inside a container. Those need `--allow-prod`.
 */
export function isServerOnThisMachine(
  server: { dataDirectory: string; pidFile: string } | null,
): boolean {
  if (!server?.pidFile) return false;
  try {
    const path = join(server.dataDirectory, "postmaster.pid");
    return readFileSync(path, "utf8") === server.pidFile;
  } catch {
    return false;
  }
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
