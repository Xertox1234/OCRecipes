/**
 * Coach v2: the line that says the Coach is AI (Phase 5, step 1; owner ruling
 * 2026-12-24, for Washington's HB 2225). Worked out on the phone, with no AI.
 * Spec: docs/superpowers/specs/2026-12-24-coach-v2-phase5-compose-remember-design.md
 */
import type { ShownAiNotice } from "@/lib/ai-notice-log";
import { type TimelineRow, dayKey, dayLabel } from "./timeline-utils";

export const AI_NOTICE_TEXT = "Your Coach is AI, not a person.";

const HOUR_MS = 60 * 60 * 1000;

/** Three hours, or one when the app knows the person is under 18. */
export function aiNoticeEveryMs(under18: boolean | undefined): number {
  return under18 ? HOUR_MS : 3 * HOUR_MS;
}

/** How long until the next notice; 0 when it is due. */
export function msUntilAiNotice(
  shown: readonly ShownAiNotice[],
  now: number,
  everyMs: number,
): number {
  const last = shown.at(-1);
  // A last notice in the future: the phone's clock was set back.
  if (!last || last.at > now) return 0;
  return Math.max(0, last.at + everyMs - now);
}

/** What the list draws: the chat's rows, with the notices put in. */
export type TimelineListRow =
  | { kind: "notice"; key: string; day: string }
  | TimelineRow;

/**
 * The notices this phone showed, each where it was: after the message that
 * was the newest then, and before whatever came next. One that belongs above
 * the loaded messages (`hasOlder`) or below them (`hasNewer`) is left out
 * until they load.
 */
export function withAiNotices(
  rows: readonly TimelineRow[],
  shown: readonly ShownAiNotice[],
  hasOlder: boolean,
  now: Date,
  tz: string,
  hasNewer = false,
): TimelineListRow[] {
  const out: TimelineListRow[] = [];
  const waiting = [...shown];
  let before: number | null = null;
  for (const row of rows) {
    if (row.kind === "message") {
      const { id } = row.message;
      let here: ShownAiNotice | null = null;
      // Ids only grow. By id and not "right after it", as a message can be
      // gone since: a reply made again gets a new one.
      while (waiting.length > 0 && (waiting[0].after ?? 0) < id) {
        here = waiting.shift() ?? null;
      }
      if (here && !(before === null && hasOlder)) {
        out.push({ kind: "notice", key: noticeKey(here), day: row.day });
      }
      before = id;
    }
    out.push(row);
  }

  const last = waiting.at(-1);
  if (last && !hasNewer) {
    const lastDay = rows.at(-1)?.day ?? "";
    const shownOn = dayKey(new Date(last.at), tz);
    // This phone's clock can be behind the server's: never go back a day.
    const day = shownOn > lastDay ? shownOn : lastDay;
    if (day !== lastDay) {
      const label = dayLabel(day, now, tz);
      out.push({ kind: "day", key: `day-${day}`, day, label });
    }
    out.push({ kind: "notice", key: noticeKey(last), day });
  }
  return out;
}

const noticeKey = (n: ShownAiNotice): string =>
  `ai-after-${n.after ?? "start"}`;
