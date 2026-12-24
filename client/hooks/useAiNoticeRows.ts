import { useEffect, useMemo, useRef, useState } from "react";
import { AccessibilityInfo, AppState } from "react-native";

import {
  AI_NOTICE_TEXT,
  type TimelineListRow,
  withAiNotices,
} from "@/components/coach/ai-notice-utils";
import type { TimelineRow } from "@/components/coach/timeline-utils";

/**
 * The chat's rows with the "Coach is AI" notices in them, kept current while
 * the chat stays open: a notice appears when its time comes, also with
 * nobody typing, and after the app comes back.
 */
export function useAiNoticeRows({
  rows,
  loaded,
  hasOlder,
  sending,
  focused,
  everyMs,
  tz,
}: {
  rows: TimelineRow[];
  /** The chat was read: until then nobody knows when the last notice was. */
  loaded: boolean;
  /** Older messages are still to load. */
  hasOlder: boolean;
  /** A question is on its way: a notice must not land above it. */
  sending: boolean;
  focused: boolean;
  everyMs: number;
  tz: string;
}): TimelineListRow[] {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const sub = AppState.addEventListener("change", (next) => {
      if (next === "active") setNow(new Date());
    });
    return () => sub.remove();
  }, []);

  const noticed = useMemo(
    () =>
      loaded
        ? withAiNotices(rows, now, everyMs, tz, hasOlder)
        : { rows, due: false, nextAt: null },
    [rows, loaded, now, everyMs, tz, hasOlder],
  );
  const { due, nextAt } = noticed;

  useEffect(() => {
    if (nextAt === null || sending) return;
    const timer = setTimeout(
      () => setNow(new Date()),
      Math.max(0, nextAt - Date.now()),
    );
    return () => clearTimeout(timer);
    // `now` too: a timer that fired early set a time still short of nextAt.
  }, [nextAt, sending, now]);

  // It appears on a chat already open, so say it out loud too, once.
  const said = useRef(false);
  useEffect(() => {
    if (!due) said.current = false;
    else if (focused && !said.current) {
      said.current = true;
      AccessibilityInfo.announceForAccessibility(AI_NOTICE_TEXT);
    }
  }, [due, focused]);

  return noticed.rows;
}
