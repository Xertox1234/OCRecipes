/**
 * Coach v2 one continuous chat (Phase 2, PR 4): turning the server's
 * timeline pages into list rows with a divider for each day.
 * Spec: docs/superpowers/specs/2026-12-16-coach-v2-phase2-home-design.md
 */
export interface TimelineMessage {
  id: number;
  /** The chat it was sent in: the timeline joins them all. */
  conversationId: number;
  role: "user" | "assistant" | "system";
  content: string;
  createdAt: string;
  metadata?: unknown;
}

export type TimelineRow =
  | { kind: "day"; key: string; day: string; label: string }
  | { kind: "message"; key: string; day: string; message: TimelineMessage };

/** "yyyy-mm-dd" of an instant in the given zone. */
export function dayKey(instant: string | Date, tz: string): string {
  // en-CA formats a date as yyyy-mm-dd.
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(instant));
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Whole days from `a` to `b`, both "yyyy-mm-dd". */
function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(b) - Date.parse(a)) / DAY_MS);
}

/** Today, Yesterday, a weekday within the week, else a short date. */
export function dayLabel(day: string, now: Date, tz: string): string {
  const today = dayKey(now, tz);
  const ago = daysBetween(day, today);
  if (ago === 0) return "Today";
  if (ago === 1) return "Yesterday";
  // Noon UTC on that calendar day: formatted in UTC it is the same day.
  const noon = new Date(`${day}T12:00:00Z`);
  if (ago > 1 && ago < 7) {
    return new Intl.DateTimeFormat("en-US", {
      timeZone: "UTC",
      weekday: "long",
    }).format(noon);
  }
  const sameYear = day.slice(0, 4) === today.slice(0, 4);
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    weekday: "short",
    month: "short",
    day: "numeric",
    ...(sameYear ? {} : { year: "numeric" }),
  }).format(noon);
}

/**
 * Newest-first pages (as the server sends them, newest page first) to
 * oldest-first rows, a day divider before each day's first message.
 */
export function buildTimelineRows(
  pages: readonly (readonly TimelineMessage[])[],
  now: Date,
  tz: string,
): TimelineRow[] {
  const seen = new Set<number>();
  const messages: TimelineMessage[] = [];
  for (const page of pages) {
    for (const m of page) {
      if (seen.has(m.id)) continue;
      seen.add(m.id);
      messages.push(m);
    }
  }
  messages.reverse();

  const rows: TimelineRow[] = [];
  let lastDay: string | null = null;
  for (const message of messages) {
    const day = dayKey(message.createdAt, tz);
    if (day !== lastDay) {
      rows.push({
        kind: "day",
        key: `day-${day}`,
        day,
        label: dayLabel(day, now, tz),
      });
      lastDay = day;
    }
    rows.push({ kind: "message", key: `msg-${message.id}`, day, message });
  }
  return rows;
}

export interface TimelinePage {
  /** Newest first. */
  messages: TimelineMessage[];
  hasMore: boolean;
  /** Newer messages wait; an older server doesn't say. */
  hasNewer?: boolean;
}

/** Where a look at the past opens: around a message, or from a day on. */
export type PastAnchor = { around: number } | { from: string };

/** The `before` cursor for the next older page, or undefined at the start. */
export function olderPageCursor(page: TimelinePage): number | undefined {
  if (!page.hasMore || page.messages.length === 0) return undefined;
  return page.messages[page.messages.length - 1].id;
}

/** The `after` cursor for the next newer page, or undefined at the end. */
export function newerPageCursor(page: TimelinePage): number | undefined {
  return page.hasNewer ? page.messages[0]?.id : undefined;
}

/**
 * The row a look at the past opens at: the day's divider (or the next day
 * with messages), or the message (or, with it gone, the one before it).
 */
export function pastStartIndex(
  rows: readonly (TimelineRow | { kind: "notice"; day: string })[],
  anchor: PastAnchor,
): number {
  if ("from" in anchor) {
    return Math.max(
      0,
      rows.findIndex((r) => r.kind === "day" && r.day >= anchor.from),
    );
  }
  return Math.max(
    0,
    rows.findLastIndex(
      (r) => r.kind === "message" && r.message.id <= anchor.around,
    ),
  );
}

/**
 * The loaded pages with a freshly fetched newest page folded in, so a new
 * reply costs one request however far back the user has scrolled. New
 * messages go in front and the fresh copy of a message wins. When the fresh
 * page does not reach the newest message already loaded (a gap, or that
 * message is gone), the list starts over from the fresh page.
 */
export function mergeNewestPage(
  pages: readonly TimelinePage[],
  fresh: TimelinePage,
): TimelinePage[] {
  const first = pages[0];
  const freshIds = new Set(fresh.messages.map((m) => m.id));
  if (!first || first.messages.length === 0) return [fresh];
  if (!freshIds.has(first.messages[0].id)) return [fresh];
  const kept = first.messages.filter((m) => !freshIds.has(m.id));
  return [
    { messages: [...fresh.messages, ...kept], hasMore: first.hasMore },
    ...pages.slice(1),
  ];
}

/** Scrolled back from the newest message by more than a third of a screen. */
export function isAwayFromEnd(e: {
  contentOffset: { y: number };
  contentSize: { height: number };
  layoutMeasurement: { height: number };
}): boolean {
  const fromEnd =
    e.contentSize.height - e.layoutMeasurement.height - e.contentOffset.y;
  return fromEnd > e.layoutMeasurement.height / 3;
}

/** At the very end, give or take a rounding. */
export function isAtEnd(e: Parameters<typeof isAwayFromEnd>[0]): boolean {
  return (
    e.contentSize.height - e.layoutMeasurement.height - e.contentOffset.y <= 4
  );
}

/** The calendar day of the topmost visible row, for the day pill; null when
 *  that row has none, as a first question on its way. */
export function topVisibleDay(
  visible: readonly { index: number; item: { day: string } }[],
): string | null {
  let top: { index: number; item: { day: string } } | null = null;
  for (const v of visible) if (!top || v.index < top.index) top = v;
  return top?.item.day || null;
}

/** The messages on screen, by id. */
export function visibleMessageIds(
  visible: readonly { item: TimelineRow | { kind: "notice" | "live" } }[],
): ReadonlySet<number> {
  const ids = new Set<number>();
  for (const { item } of visible) {
    if (item.kind === "message") ids.add(item.message.id);
  }
  return ids;
}

/** The newest message id in the loaded timeline, or null when empty. */
export function newestMessageId(
  pages: readonly (readonly TimelineMessage[])[],
): number | null {
  return pages[0]?.[0]?.id ?? null;
}

/**
 * The exchange just sent is in the timeline: the stream is over and a
 * message newer than the newest one at send time has arrived. Until then
 * the screen keeps drawing it itself, so it never flashes away or twice.
 */
export function liveExchangeSaved(a: {
  newestId: number | null;
  idAtSend: number | null;
  streaming: boolean;
}): boolean {
  if (a.streaming || a.newestId === null) return false;
  return a.idAtSend === null || a.newestId > a.idAtSend;
}

/**
 * A question newer than `after` is in the loaded timeline. The chat can be
 * read again while the Coach answers (a card was saved), which brings the
 * question before its answer.
 */
export function questionSavedAfter(
  pages: readonly (readonly TimelineMessage[])[],
  after: number | null,
): boolean {
  return pages.some((page) =>
    page.some((m) => m.role === "user" && (after === null || m.id > after)),
  );
}

/**
 * A Coach reply newer than `after` is in the loaded timeline (`after` null:
 * any reply). A photo's question is saved before its answer, so the newest
 * message alone does not say the answer is there.
 */
export function replySavedAfter(
  pages: readonly (readonly TimelineMessage[])[],
  after: number | null,
): boolean {
  for (const page of pages) {
    for (const m of page) {
      // Newest first: the first reply met is the newest one.
      if (m.role === "assistant") return after === null || m.id > after;
    }
  }
  return false;
}

export type TimelineBody = "list" | "empty" | "error";

/**
 * What the home shows in place of the timeline. A failed first page gets an
 * error with Retry, never the new-user greeting (the timeline query mutes the
 * global error toast, so this is the only sign the history didn't load).
 */
export function timelineBody(state: {
  rowCount: number;
  sending: boolean;
  isPending: boolean;
  isError: boolean;
}): TimelineBody {
  if (state.rowCount > 0 || state.sending || state.isPending) return "list";
  return state.isError ? "error" : "empty";
}
