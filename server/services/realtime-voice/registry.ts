/**
 * Coach realtime voice (roadmap V3): the live calls, in memory. One call per
 * user (Ruling 2): a new call ends the user's earlier one. Railway runs one
 * instance (no replica setting in the repo); if that changes, this registry
 * must move to the database.
 */
import type { VoiceSession } from "./voice-session";

const bySessionId = new Map<string, VoiceSession>();
const byUserId = new Map<string, VoiceSession>();

function remove(session: VoiceSession): void {
  // Only this session's own entries: an old call ending late must not evict
  // the user's new one.
  if (bySessionId.get(session.sessionId) === session) {
    bySessionId.delete(session.sessionId);
  }
  if (byUserId.get(session.userId) === session) {
    byUserId.delete(session.userId);
  }
}

/** Adds a live call, ending this user's earlier call first. */
export function register(session: VoiceSession): void {
  // Its end listeners already ran: stored, it would never be removed.
  if (session.isEnded) return;
  const earlier = byUserId.get(session.userId);
  if (earlier && earlier !== session) void earlier.end("user");
  bySessionId.set(session.sessionId, session);
  byUserId.set(session.userId, session);
  session.onEnd(() => remove(session));
}

/** The user's own live call with this id; another user's id finds nothing. */
export function get(
  sessionId: string,
  userId: string,
): VoiceSession | undefined {
  const session = bySessionId.get(sessionId);
  return session && session.userId === userId ? session : undefined;
}

/**
 * Hangs up every live call (server shutdown). Settles within `timeoutMs`
 * even if a hangup never answers, so shutdown cannot hang on it.
 */
export async function hangUpAll({
  timeoutMs = 3_000,
}: { timeoutMs?: number } = {}): Promise<void> {
  const sessions = [...bySessionId.values()];
  if (sessions.length === 0) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    Promise.allSettled(sessions.map((s) => s.end("shutdown"))),
    new Promise<void>((resolve) => {
      timer = setTimeout(resolve, timeoutMs);
    }),
  ]);
  clearTimeout(timer);
}
