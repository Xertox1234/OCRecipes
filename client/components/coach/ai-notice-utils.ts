/**
 * Coach v2: the line that says the Coach is AI (Phase 5, step 1; owner ruling
 * 2026-12-24, for Washington's HB 2225). Worked out on the phone, with no AI.
 * Spec: docs/superpowers/specs/2026-12-24-coach-v2-phase5-compose-remember-design.md
 */
import { type TimelineRow, dayKey, dayLabel } from "./timeline-utils";

export const AI_NOTICE_TEXT = "Your Coach is AI, not a person.";

const HOUR_MS = 60 * 60 * 1000;

/** Three hours, or one when the app knows the person is under 18. */
export function aiNoticeEveryMs(under18: boolean | undefined): number {
  return under18 ? HOUR_MS : 3 * HOUR_MS;
}

/** What the list draws: the chat's rows, with the notices put in. */
export type TimelineListRow =
  | { kind: "notice"; key: string; day: string }
  | TimelineRow;

/** Named for the message before it, so it keeps its key once one follows. */
const noticeRow = (after: number | null, day: string): TimelineListRow => ({
  kind: "notice",
  key: `ai-after-${after ?? "start"}`,
  day,
});

/**
 * A notice before the first message, and before each question sent `everyMs`
 * or more after the last notice. That covers a new sitting too: after a gap
 * that long, the last notice is at least as old. Never between a question
 * and its answer. With older messages still to load (`hasOlder`), the first
 * one here is not where the chat starts, so nothing is drawn above it.
 *
 * When one would come before a question sent `now`, it is `due` and waits at
 * the end of the chat. Otherwise `nextAt` is when that will happen.
 */
export function withAiNotices(
  rows: readonly TimelineRow[],
  now: Date,
  everyMs: number,
  tz: string,
  hasOlder: boolean,
): { rows: TimelineListRow[]; due: boolean; nextAt: number | null } {
  const out: TimelineListRow[] = [];
  let noticeAt: number | null = null;
  let after: number | null = null;
  for (const row of rows) {
    if (row.kind === "message") {
      const at = Date.parse(row.message.createdAt);
      if (
        noticeAt === null ||
        (row.message.role === "user" && at - noticeAt >= everyMs)
      ) {
        if (noticeAt !== null || !hasOlder) out.push(noticeRow(after, row.day));
        noticeAt = at;
      }
      after = row.message.id;
    }
    out.push(row);
  }

  const nextAt = noticeAt === null ? null : noticeAt + everyMs;
  if (nextAt !== null && now.getTime() < nextAt) {
    return { rows: out, due: false, nextAt };
  }
  const day = dayKey(now, tz);
  if (rows.at(-1)?.day !== day) {
    out.push({
      kind: "day",
      key: `day-${day}`,
      day,
      label: dayLabel(day, now, tz),
    });
  }
  out.push(noticeRow(after, day));
  return { rows: out, due: true, nextAt: null };
}
