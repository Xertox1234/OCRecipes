import { type RefObject, useCallback, useEffect, useRef } from "react";
import type { ViewInstance } from "react-native";
import type { LegendListRef } from "@legendapp/list/react-native";
import {
  measure,
  scrollTo,
  useAnimatedRef,
  useFrameCallback,
  useSharedValue,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { scrollToShow } from "./keep-in-view-utils";

/** The day's pill floats over the top of the chat. */
const TOP_CLEAR = 52;
/** Under a part, what comes next shows too: a heading, or the card's buttons. */
const NEXT_ROW = 60;
/** Frames with nothing moving before it stops looking: a long part takes a
 * while to be drawn before it opens. */
const STILL_FRAMES = 60;

/**
 * Keeps a pressed heading where it is while its part opens or closes, and
 * scrolls only as far as the part needs. It follows what is laid out, frame by
 * frame: a part above can close by as much as this one opens, which changes no
 * height the list would report. On the UI thread, where those spaces move: a
 * few frames late, the heading would shoot up and drift back. A part that
 * loads later goes on from `resume`. The user's own scroll ends it (`stop`).
 */
export function useKeepInView(list: RefObject<LegendListRef | null>) {
  const heading = useAnimatedRef<ViewInstance>();
  /** What opens: its bottom is what must be seen. */
  const part = useAnimatedRef<ViewInstance>();
  const view = useAnimatedRef<ViewInstance>();
  const content = useAnimatedRef<ViewInstance>();
  /** Where in the chat's window the heading was pressed. */
  const pressedAt = useSharedValue(0);
  /** The frame before, to tell when nothing moves any more. */
  const before = useSharedValue({ place: 0, height: 0 });
  const still = useSharedValue(0);
  const kept = useRef(false);
  /** Counts each start, so word of an older rest can't end a new one. */
  const turn = useSharedValue(0);
  const turnRef = useRef(0);
  const looking = useRef(false);
  const setLooking = useRef<(active: boolean) => void>(() => {});

  const start = useCallback(() => {
    turnRef.current += 1;
    turn.set(turnRef.current);
    still.set(0);
    if (looking.current) return;
    looking.current = true;
    setLooking.current(true);
  }, [still, turn]);

  const end = useCallback(() => {
    looking.current = false;
    setLooking.current(false);
  }, []);

  /** Nothing moves: off, as one that is on wakes the phone every frame. */
  const rest = useCallback(
    (of: number, gone: boolean) => {
      if (of !== turnRef.current) return;
      if (gone) kept.current = false;
      end();
    },
    [end],
  );

  const look = useFrameCallback(() => {
    if (still.get() >= STILL_FRAMES) return;
    const v = measure(view);
    const c = measure(content);
    const h = measure(heading);
    const p = measure(part);
    if (!v || !c || !h || !p) {
      still.set(STILL_FRAMES);
      scheduleOnRN(rest, turn.get(), true);
      return;
    }
    const start = pressedAt.get();
    // In the chat's own space, so a scroll that is not in yet can't count
    // twice.
    const place = h.pageY - c.pageY;
    const partHeight = p.pageY + p.height - h.pageY;
    const shift = scrollToShow({
      headingTop: start,
      partBottom: start + partHeight + NEXT_ROW,
      viewTop: 0,
      viewHeight: v.height,
      topClear: TOP_CLEAR,
    });
    const end = Math.max(0, c.height - v.height);
    const to = Math.min(end, Math.max(0, place - (start - shift)));
    // Against where the chat is, not what was sent last: the list scrolls by
    // itself too, to make room for a row that grew.
    if (Math.abs(to - (v.pageY - c.pageY)) >= 0.5) scrollTo(view, 0, to, false);
    const last = before.get();
    const rests =
      Math.abs(place - last.place) < 0.5 &&
      Math.abs(partHeight - last.height) < 0.5;
    still.set(rests ? still.get() + 1 : 0);
    before.set({ place, height: partHeight });
    if (still.get() >= STILL_FRAMES) scheduleOnRN(rest, turn.get(), false);
  }, false);
  useEffect(() => {
    setLooking.current = look.setActive;
  }, [look]);

  const stop = useCallback(() => {
    kept.current = false;
    end();
  }, [end]);

  const resume = useCallback(() => {
    if (kept.current) start();
  }, [start]);

  const keep = useCallback(
    (pressed: ViewInstance, space: ViewInstance) => {
      const scroller = list.current?.getNativeScrollRef();
      const inner = scroller?.getInnerViewRef();
      if (!scroller || !inner) return;
      heading(pressed);
      part(space);
      view(scroller);
      content(inner);
      // Now, as by the first frame it may have moved.
      pressedAt.set(
        pressed.getBoundingClientRect().top -
          scroller.getBoundingClientRect().top,
      );
      kept.current = true;
      start();
    },
    [content, heading, list, part, pressedAt, start, view],
  );

  return { keep, resume, stop };
}
