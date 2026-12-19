/**
 * Coach v2 home: what to tell the user when a send fails, picked by the
 * server's machine-readable code and never by its text
 * (docs/rules/client-state.md). Audit 2026-12-19, M1, M3 and M4.
 */
import { ApiError } from "@/lib/api-error";
import {
  CHAT_GENERIC_ERROR,
  chatRequestErrorCopy,
} from "@/lib/chat-error-copy";

export const COACH_STREAM_FALLBACK =
  "The Coach couldn't answer just now. Try again.";

/**
 * A refused or failed typed send. The daily limit gets the upgrade banner
 * and no retry line: trying again cannot work.
 */
export function coachStreamFailure(code: string | undefined): {
  atDailyLimit: boolean;
  message: string | null;
} {
  if (code === "DAILY_LIMIT_REACHED") {
    return { atDailyLimit: true, message: null };
  }
  const copy = chatRequestErrorCopy(code);
  return {
    atDailyLimit: false,
    message: copy === CHAT_GENERIC_ERROR ? COACH_STREAM_FALLBACK : copy,
  };
}

/** Why the main Coach chat (POST /api/chat/main) could not be opened. */
export function mainChatFailureCopy(err: unknown): string {
  if (!(err instanceof ApiError) || err.status === undefined) {
    return "Couldn't start the chat. Check your connection.";
  }
  switch (err.code) {
    case "LIMIT_REACHED":
      return "You have the most chats allowed. Delete some to start the Coach chat.";
    case "RATE_LIMITED":
      return chatRequestErrorCopy(err.code);
    default:
      // The server answered: the connection is not the problem.
      return "Couldn't start the chat. Try again.";
  }
}

/**
 * The message box after a send that did not go: the lost words come back,
 * unless the user has typed something since.
 */
export function keepUnsent(prev: string, lost: string | null): string {
  if (lost === null) return prev;
  return prev.trim() ? prev : lost;
}

/**
 * A send answered "no such chat": the main chat this device remembers was
 * deleted (here in the old chat list, or on another device).
 */
export function mainChatIsGone(code: string | undefined): boolean {
  return code === "NOT_FOUND";
}
