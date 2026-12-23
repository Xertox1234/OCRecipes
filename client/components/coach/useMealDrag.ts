/**
 * Dragging a meal to another day of the full week (Coach v2 Phase 4, step 5):
 * hold to lift it, drag it over a day, let go. The week scrolls by itself near
 * its edges. CoachWeekSheet leaves it out for Reduce Motion, screen readers and
 * the largest text sizes, where tapping a meal does the same.
 */
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from "react";
import type { LayoutChangeEvent } from "react-native";
import Animated, {
  measure,
  scrollTo,
  useAnimatedStyle,
  useFrameCallback,
  useSharedValue,
  type AnimatedRef,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { usePanGesture } from "react-native-gesture-handler";

import { useKitHaptics } from "@/components/kit";
import { kitAnimate } from "@/components/kit/motion";
import { Spacing } from "@/constants/theme";
import {
  dayAt,
  edgeSpeed,
  type DayRow,
  type FullWeekMeal,
} from "./full-week-utils";

/** Long enough that a slow start of a scroll does not lift a meal. */
const HOLD_MS = 300;
/** How fast the week scrolls at its very edge, in points a second. */
const EDGE_POINTS_PER_SECOND = 600;
/** So far a finger must move before the week scrolls: not at the lift. */
const EDGE_SLOP = 8;
/** After a hold ends, how long a press is still the end of that hold. */
const HOLD_TAIL_MS = 300;
/** Smaller while lifted, so that it does not hide the day under it. */
const LIFTED_SCALE = 0.7;

export type WeekScrollRef = AnimatedRef<Animated.ScrollView>;
export type OnDrop = (meal: FullWeekMeal, to: string) => void;

/** What the meals of one week share while one of them is dragged. */
export function useWeekDrag(
  weekRef: AnimatedRef<Animated.View>,
  scrollRef: WeekScrollRef,
  onDrop: OnDrop,
) {
  const rows = useSharedValue<(DayRow | undefined)[]>([]);
  /** The meal that is up. One at a time: a second finger lifts nothing. */
  const taken = useSharedValue<number | null>(null);
  const [target, setTarget] = useState<string | null>(null);

  const layOutDay = useCallback(
    (index: number, date: string, e: LayoutChangeEvent) => {
      const { y, height } = e.nativeEvent.layout;
      // Seven of these arrive at once: queued, so that none is lost.
      rows.modify((days) => {
        "worklet";
        days[index] = { date, top: y, height };
        return days;
      });
    },
    [rows],
  );
  return {
    scrollRef,
    weekRef,
    rows,
    taken,
    target,
    setTarget,
    layOutDay,
    onDrop,
  };
}
export type WeekDrag = ReturnType<typeof useWeekDrag>;

/** One meal's gesture, and how it looks while it is lifted. */
export function useMealDrag(
  meal: FullWeekMeal,
  week: WeekDrag,
  enabled: boolean,
) {
  const { scrollRef, weekRef, rows, taken, setTarget, onDrop } = week;
  const haptic = useKitHaptics();
  // Held by the meal, not the week: on its new day it is a new card, which
  // starts at rest.
  const lifted = useSharedValue(false);
  const lift = useSharedValue(0);
  const grip = useSharedValue({ x: 0, y: 0 });
  const dx = useSharedValue(0);
  const dy = useSharedValue(0);
  const finger = useSharedValue(0);
  // Measured once, at the lift: only this gesture scrolls the week meanwhile.
  const view = useSharedValue({ top: 0, height: 0, end: 0, from: 0 });
  const scrolls = useSharedValue(false);
  const offset = useSharedValue(0);
  const grabbedAt = useSharedValue(0);
  const over = useSharedValue<string | null>(null);

  /** The day under the finger, unless it is the meal's own. */
  const dayUnder = (absoluteY: number) => {
    "worklet";
    const { top, height } = view.get();
    const y = absoluteY - top;
    // Past the list's edge the finger is on no day.
    const day =
      y >= 0 && y <= height ? dayAt(rows.get(), y + offset.get()) : null;
    return day === meal.date ? null : day;
  };
  const onOver = (to: string | null) => {
    setTarget(to);
    if (to) haptic("detent");
  };
  const frame = useFrameCallback(({ timeSincePreviousFrame }) => {
    if (!lifted.get()) return;
    const { top, height, end, from } = view.get();
    const y = finger.get() - top;
    if (Math.abs(finger.get() - from) > EDGE_SLOP) scrolls.set(true);
    const speed = scrolls.get() ? edgeSpeed(y, height) : 0;
    const step =
      speed * EDGE_POINTS_PER_SECOND * ((timeSincePreviousFrame ?? 0) / 1000);
    const next = Math.min(Math.max(offset.get() + step, 0), end);
    if (next !== offset.get()) {
      offset.set(next);
      scrollTo(scrollRef, 0, next, false);
    }
    dy.set(y + next - grabbedAt.get());
    const to = dayUnder(finger.get());
    if (to !== over.get()) {
      over.set(to);
      scheduleOnRN(onOver, to);
    }
  }, false);

  // The press that ends a hold is not a tap. By time, as Voice Control and
  // Switch Control press without the touch that would clear a flag.
  const tapsFrom = useRef(0);
  const onLift = () => {
    tapsFrom.current = Infinity;
    frame.setActive(true);
    haptic("confirm");
  };
  const onEnd = (to: string | null) => {
    tapsFrom.current = Date.now() + HOLD_TAIL_MS;
    frame.setActive(false);
    setTarget(null);
    if (to) onDrop(meal, to);
  };
  // Gone, or no longer movable, while it was dragged: the plan was read again.
  // The gesture may go with the card and never say that it ended.
  const release = useEffectEvent(() => {
    if (taken.get() !== meal.id) return;
    taken.set(null);
    lifted.set(false);
    dx.set(0);
    dy.set(0);
    lift.set(0);
    onEnd(null);
  });
  useEffect(() => {
    if (enabled) return () => release();
  }, [enabled]);

  const pan = usePanGesture({
    enabled,
    activateAfterLongPress: HOLD_MS,
    onActivate: (e) => {
      if (taken.get() !== null) return;
      const list = measure(scrollRef);
      const days = measure(weekRef);
      if (!list || !days) return;
      taken.set(meal.id);
      lifted.set(true);
      const scrolled = list.pageY - days.pageY;
      view.set({
        top: list.pageY,
        height: list.height,
        from: e.absoluteY,
        end: Math.max(0, scrolled, days.height + Spacing.xl - list.height),
      });
      offset.set(scrolled);
      scrolls.set(false);
      finger.set(e.absoluteY);
      grabbedAt.set(e.absoluteY - days.pageY);
      over.set(null);
      grip.set({ x: e.x, y: e.y });
      lift.set(kitAnimate(1, "snappy", false));
      scheduleOnRN(onLift);
    },
    onUpdate: (e) => {
      if (!lifted.get()) return;
      finger.set(e.absoluteY);
      dx.set(e.translationX);
    },
    // iOS ends a drag twice, finished and then canceled: the first one counts.
    onDeactivate: (e) => {
      if (!lifted.get()) return;
      lifted.set(false);
      taken.set(null);
      scheduleOnRN(onEnd, e.canceled ? null : dayUnder(e.absoluteY));
      dx.set(kitAnimate(0, "settle", false));
      dy.set(kitAnimate(0, "settle", false));
      lift.set(kitAnimate(0, "settle", false));
    },
  });

  const style = useAnimatedStyle(() => {
    const up = lift.get();
    const { x, y } = grip.get();
    return {
      zIndex: lifted.get() || up > 0.01 ? 1 : 0,
      shadowOpacity: 0.25 * up,
      elevation: 8 * up,
      // It shrinks towards the finger, which so stays on it.
      transformOrigin: [x, y, 0],
      transform: [
        { translateX: dx.get() },
        { translateY: dy.get() },
        { scale: 1 - (1 - LIFTED_SCALE) * up },
        { rotate: `${-2 * up}deg` },
      ],
    };
  });
  const onPressIn = () => {
    tapsFrom.current = 0;
  };
  /** Whether a press is a tap: not the end of a hold, nor beside a drag. */
  const isTap = () => Date.now() >= tapsFrom.current && taken.get() === null;
  return { pan, style, onPressIn, isTap };
}
