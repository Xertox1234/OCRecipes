import { useEffect, useMemo, useRef, useState } from "react";
import { AccessibilityInfo, AppState } from "react-native";

import {
  AI_NOTICE_TEXT,
  type TimelineListRow,
  msUntilAiNotice,
  withAiNotices,
} from "@/components/coach/ai-notice-utils";
import type { TimelineRow } from "@/components/coach/timeline-utils";
import {
  type ShownAiNotice,
  readAiNotices,
  saveAiNotices,
  withShownNotice,
} from "@/lib/ai-notice-log";

/**
 * The chat's rows with the "Coach is AI" notices in them. One is shown, and
 * written down, when it is due and the chat can be seen: on opening, after
 * the app comes back, or with the chat simply left open.
 */
export function useAiNoticeRows({
  rows,
  loaded,
  hasOlder,
  sending,
  visible,
  quiet,
  everyMs,
  now,
  tz,
  past,
}: {
  rows: TimelineRow[];
  /** The chat was read. */
  loaded: boolean;
  /** Older messages are still to load. */
  hasOlder: boolean;
  /** A question is on its way: a notice must not land before its answer. */
  sending: boolean;
  /** Nothing covers the chat. */
  visible: boolean;
  /** The microphone is on: say nothing into it. */
  quiet: boolean;
  everyMs: number;
  /** For the day labels. */
  now: Date;
  tz: string;
  /**
   * The stretch of the past on screen instead, drawn with the notices shown
   * there. One due now goes after the newest message, so not in these rows.
   */
  past: {
    rows: TimelineRow[];
    hasOlder: boolean;
    hasNewer: boolean;
  } | null;
}): {
  rows: TimelineListRow[];
  /** One came due while in the past: draw it outside the rows. */
  dueInPast: boolean;
} {
  // Null until read from the phone.
  const [shown, setShown] = useState<readonly ShownAiNotice[] | null>(null);
  useEffect(() => {
    let gone = false;
    void readAiNotices().then((read) => {
      if (!gone) setShown(read);
    });
    return () => {
      gone = true;
    };
  }, []);

  const lastRow = rows.at(-1);
  const newestId = lastRow?.kind === "message" ? lastRow.message.id : null;
  const ready = loaded && visible && !sending;
  const inPast = past !== null;
  const [dueInPast, setDueInPast] = useState(false);
  if (dueInPast && !inPast) setDueInPast(false);
  const unsaid = useRef(false);
  useEffect(() => {
    if (shown === null || !ready) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const check = () => {
      clearTimeout(timer);
      const at = Date.now();
      const wait = msUntilAiNotice(shown, at, everyMs);
      if (wait > 0) {
        timer = setTimeout(check, wait);
        return;
      }
      // Coming back to the front checks again.
      if (AppState.currentState === "background") return;
      const next = withShownNotice(shown, { after: newestId, at });
      // Still the last thing in a chat left open: nothing new to say.
      if (
        shown.at(-1)?.after !== newestId ||
        shown.length === 0 ||
        (inPast && !dueInPast)
      ) {
        unsaid.current = true;
      }
      if (inPast) setDueInPast(true);
      setShown(next);
      saveAiNotices(next);
    };
    timer = setTimeout(check, 0);
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") check();
    });
    return () => {
      clearTimeout(timer);
      sub.remove();
    };
  }, [shown, ready, newestId, everyMs, inPast, dueInPast]);

  // It appears on a chat already open, so say it out loud too, after
  // anything being read now, such as the reply it waited for.
  useEffect(() => {
    if (!unsaid.current || quiet) return;
    unsaid.current = false;
    AccessibilityInfo.announceForAccessibilityWithOptions(AI_NOTICE_TEXT, {
      queue: true,
    });
  }, [shown, quiet]);

  const drawn = useMemo(() => {
    if (past) {
      // The one drawn outside the rows is not drawn at their end as well.
      return shown
        ? withAiNotices(
            past.rows,
            shown,
            past.hasOlder,
            now,
            tz,
            past.hasNewer || dueInPast,
          )
        : past.rows;
    }
    return shown && loaded
      ? withAiNotices(rows, shown, hasOlder, now, tz)
      : rows;
  }, [rows, shown, loaded, hasOlder, now, tz, past, dueInPast]);
  return { rows: drawn, dueInPast: dueInPast && inPast };
}
