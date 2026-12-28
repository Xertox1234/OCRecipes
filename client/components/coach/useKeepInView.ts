import { type RefObject, useCallback, useEffect, useRef } from "react";
import type { ViewInstance } from "react-native";
import type { LegendListRef } from "@legendapp/list/react-native";

import { scrollToShow } from "./keep-in-view-utils";

/** Frames with nothing moving before it stops looking. */
const STILL_FRAMES = 20;

interface Kept {
  heading: ViewInstance;
  /** What opens: its bottom is what must be seen. */
  part: ViewInstance;
  /** Where on the screen the heading was pressed. */
  pressedAt: number;
}

/**
 * Keeps a pressed heading where it is while its part opens or closes, and
 * scrolls only as far as the part needs. It follows what is laid out, frame by
 * frame: a part above can close by as much as this one opens, which changes no
 * height the list would report. A part that loads later goes on from
 * `resume`. The user's own scroll ends it (`stop`).
 */
export function useKeepInView(list: RefObject<LegendListRef | null>) {
  const kept = useRef<Kept | null>(null);
  const frame = useRef<number | null>(null);

  const rest = useCallback(() => {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null;
  }, []);
  const stop = useCallback(() => {
    kept.current = null;
    rest();
  }, [rest]);
  useEffect(() => stop, [stop]);

  const resume = useCallback(() => {
    if (!kept.current || frame.current !== null) return;
    let still = 0;
    let before = "";
    let sent: number | null = null;
    const look = () => {
      frame.current = null;
      const k = kept.current;
      const view = list.current?.getNativeScrollRef();
      if (!k || !view || !k.heading.isConnected || !k.part.isConnected) {
        kept.current = null;
        return;
      }
      const viewTop = view.getBoundingClientRect().top;
      const headingTop = k.heading.getBoundingClientRect().top;
      const partHeight = k.part.getBoundingClientRect().bottom - headingTop;
      const shift = scrollToShow({
        headingTop: k.pressedAt,
        partBottom: k.pressedAt + partHeight,
        viewTop: 0,
        viewHeight: view.clientHeight,
      });
      // In the list's own space, so a scroll that is not in yet can't count
      // twice: both numbers are from the same moment.
      const place = headingTop - viewTop + view.scrollTop;
      const end = Math.max(0, view.scrollHeight - view.clientHeight);
      const to = Math.min(end, Math.max(0, place - (k.pressedAt - shift)));
      if (Math.abs(to - (sent ?? view.scrollTop)) >= 1) {
        sent = to;
        void list.current?.scrollToOffset({ offset: to, animated: false });
      }
      const now = [place, partHeight, end].map(Math.round).join();
      still = now === before ? still + 1 : 0;
      before = now;
      if (still < STILL_FRAMES) frame.current = requestAnimationFrame(look);
    };
    frame.current = requestAnimationFrame(look);
  }, [list]);

  const keep = useCallback(
    (heading: ViewInstance, part: ViewInstance) => {
      const view = list.current?.getNativeScrollRef();
      if (!view) return;
      rest();
      kept.current = {
        heading,
        part,
        pressedAt:
          heading.getBoundingClientRect().top -
          view.getBoundingClientRect().top,
      };
      resume();
    },
    [list, rest, resume],
  );

  return { keep, resume, stop };
}
