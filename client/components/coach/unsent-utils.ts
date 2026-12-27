/**
 * Which messages reached the Coach. A send that failed on the phone may still
 * have been saved, and even answered: only the chat, read again, says so.
 * Sent again when it did arrive, it would spend a second daily message.
 */
import type { TimelineMessage } from "@/components/coach/timeline-utils";

/** One message sent from this phone since the Coach was opened. */
export interface CoachSend {
  id: string;
  text: string;
  /** The newest saved message when it went out; null in an empty chat. */
  after: number | null;
  /** The chat was on the phone then. Without it, the time has to do. */
  loaded: boolean;
  sentAt: number;
  /** It failed: why, in words for the user. */
  failed: { reason: string; canRetry: boolean } | null;
}

export interface SendFate {
  /** Its question's id in the chat; null when it isn't there. */
  question: number | null;
  answered: boolean;
}

// As the server cleans a message before it saves it (sanitizeUserInput in
// server/lib/ai-safety.ts): cut, control characters out, what looks like an
// attack on the prompt covered.
const SAVED_MAX_CHARS = 2000;

const NOT_SAVED = /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g;
const COVERED = "[filtered]";
/** How far a phone's clock may be ahead of the server's. */
const CLOCK_SLACK_MS = 5 * 60_000;

/** The saved question holds the words that were sent. */
export function sameWords(sent: string, saved: string): boolean {
  const words = sent
    .trim()
    .slice(0, SAVED_MAX_CHARS)
    .replace(NOT_SAVED, "")
    .trim();
  if (words === saved.trim()) return true;
  const parts = saved.trim().split(COVERED);
  if (parts.length === 1) return false;
  const first = parts[0];
  const last = parts[parts.length - 1];
  if (!words.startsWith(first)) return false;
  let at = first.length;
  for (const part of parts.slice(1, -1)) {
    const found = words.indexOf(part, at);
    if (found < 0) return false;
    at = found + part.length;
  }
  return words.length - last.length >= at && words.endsWith(last);
}

/**
 * What became of each send, by the chat as last read (newest first). A saved
 * question counts for one send only: those that didn't fail take theirs
 * first, then the failed ones, each from the oldest.
 */
export function sendFates(
  sends: readonly CoachSend[],
  pages: readonly (readonly TimelineMessage[])[],
): Map<string, SendFate> {
  const rows = pages.flat().sort((a, b) => a.id - b.id);
  const taken = new Set<number>();
  const fates = new Map<string, SendFate>();
  for (const s of [
    ...sends.filter((s) => !s.failed),
    ...sends.filter((s) => s.failed),
  ]) {
    const question = rows.find(
      (m) =>
        m.role === "user" &&
        !taken.has(m.id) &&
        (s.loaded
          ? s.after === null || m.id > s.after
          : Date.parse(m.createdAt) >= s.sentAt - CLOCK_SLACK_MS) &&
        sameWords(s.text, m.content),
    );
    if (!question) {
      fates.set(s.id, { question: null, answered: false });
      continue;
    }
    taken.add(question.id);
    // An answer names no question: it is what comes next in the same chat.
    const next = rows.find(
      (m) => m.id > question.id && m.conversationId === question.conversationId,
    );
    fates.set(s.id, {
      question: question.id,
      answered: next?.role === "assistant",
    });
  }
  return fates;
}

/**
 * Where each message that wasn't sent stands in the chat (`rows`, oldest
 * first): above the first question saved after it, by that message's id, or
 * still waiting at the end. An answer alone may be a late one, to a question
 * from before it.
 */
export function placeUnsent<
  T extends Pick<CoachSend, "after" | "loaded" | "sentAt">,
>(
  unsent: readonly T[],
  rows: readonly (
    | { kind: "message"; message: TimelineMessage }
    | { kind: "day" }
  )[],
): { passed: ReadonlyMap<number, readonly T[]>; waiting: readonly T[] } {
  const passed = new Map<number, T[]>();
  const waiting: T[] = [];
  for (const u of unsent) {
    const next = rows.find(
      (r) =>
        r.kind === "message" &&
        r.message.role === "user" &&
        // No slack for the clocks here: the next message, sent at once, would
        // be taken for one from before.
        (u.loaded
          ? u.after === null || r.message.id > u.after
          : Date.parse(r.message.createdAt) > u.sentAt),
    );
    if (next?.kind !== "message") {
      waiting.push(u);
      continue;
    }
    const { id } = next.message;
    passed.set(id, [...(passed.get(id) ?? []), u]);
  }
  return { passed, waiting };
}
