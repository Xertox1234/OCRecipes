import {
  FadeIn,
  FadeInDown,
  FadeInUp,
  FadeOut,
  LinearTransition,
  ReduceMotion,
  useReducedMotion,
  withSpring,
  withTiming,
  type AnimationCallback,
  type WithSpringConfig,
} from "react-native-reanimated";

import {
  KIT_SPRINGS,
  REDUCED_FADE_MS,
  resolveKitMotion,
  type KitSpringName,
} from "@/constants/kit-motion";

/**
 * Animates toward `target` with a named kit spring, or jumps there under
 * Reduce Motion. Use inside `sharedValue.set(...)`; safe on the UI thread.
 */
export function kitAnimate(
  target: number,
  name: KitSpringName,
  reducedMotion: boolean,
  done?: AnimationCallback,
): number {
  "worklet";
  const motion = resolveKitMotion(name, reducedMotion);
  return motion.kind === "spring"
    ? withSpring(target, motion.config, done)
    : withTiming(target, motion.config, done);
}

/**
 * The kit's one place that reads Reduce Motion. Parts pass the result to
 * `kitAnimate(target, "settle", reducedMotion)` and never pick spring
 * numbers themselves. (A plain value, not a worklet closure, so it is safe
 * to capture in useAnimatedStyle and gesture callbacks.)
 */
export function useKitMotion(): { reducedMotion: boolean } {
  return { reducedMotion: useReducedMotion() ?? false };
}

/** How long the outgoing stage fades and how long the incoming one waits. */
const MORPH_FADE_OUT_MS = 120;
const MORPH_FADE_IN_MS = 180;

function buildMorphTransitions(reducedMotion: boolean) {
  const { damping, stiffness, mass } = KIT_SPRINGS.morph as Required<
    Pick<WithSpringConfig, "damping" | "stiffness" | "mass">
  >;
  const fadeIn = reducedMotion ? REDUCED_FADE_MS : MORPH_FADE_IN_MS;
  const fadeOut = reducedMotion ? REDUCED_FADE_MS : MORPH_FADE_OUT_MS;
  return {
    layout: reducedMotion
      ? undefined
      : LinearTransition.springify()
          .damping(damping)
          .stiffness(stiffness)
          .mass(mass),
    entering: FadeIn.duration(fadeIn)
      .delay(reducedMotion ? 0 : MORPH_FADE_OUT_MS / 2)
      .reduceMotion(ReduceMotion.Never),
    exiting: FadeOut.duration(fadeOut).reduceMotion(ReduceMotion.Never),
  };
}

// Built once so Reanimated gets stable builders on every render.
const MORPH_FULL = buildMorphTransitions(false);
const MORPH_REDUCED = buildMorphTransitions(true);

/**
 * The layout animations for a preview growing into its full view (`Morph`):
 * the box grows with the `morph` spring while the old content fades out and
 * the new one fades in. Under Reduce Motion the box jumps to its new size
 * and the content only cross-fades. The fades opt out of Reanimated's own
 * Reduce Motion skip (`ReduceMotion.Never`) because a cross-fade is the
 * reduced version. Put `layout` on the container too, so the views below a
 * morph travel with it instead of jumping.
 */
export function morphTransitions(reducedMotion: boolean) {
  return reducedMotion ? MORPH_REDUCED : MORPH_FULL;
}

const DOCK_EXIT = FadeOut.duration(MORPH_FADE_OUT_MS).reduceMotion(
  ReduceMotion.Never,
);
const DOCK_FULL = {
  entering: FadeInDown.duration(MORPH_FADE_IN_MS),
  exiting: DOCK_EXIT,
};
const DOCK_REDUCED = {
  entering: FadeIn.duration(REDUCED_FADE_MS).reduceMotion(ReduceMotion.Never),
  exiting: DOCK_EXIT,
};

/**
 * A line docked above the message box coming and going: it slides up into
 * place, or only fades under Reduce Motion (`ReduceMotion.Never` as in
 * `morphTransitions`: the fade is the reduced version).
 */
export function dockTransitions(reducedMotion: boolean) {
  return reducedMotion ? DOCK_REDUCED : DOCK_FULL;
}

const DROP_FULL = {
  entering: FadeInUp.duration(MORPH_FADE_IN_MS),
  exiting: DOCK_EXIT,
};

/**
 * A panel dropping from the header over what is below it, or only fading
 * under Reduce Motion, as in `dockTransitions`.
 */
export function dropTransitions(reducedMotion: boolean) {
  return reducedMotion ? DOCK_REDUCED : DROP_FULL;
}

const ROW_GAP_MS = 34;
/** Past this many, rows land together: a long list must not keep you waiting. */
const MAX_LANDING_ROWS = 12;

const { damping, stiffness, mass } = KIT_SPRINGS.settle as Required<
  Pick<WithSpringConfig, "damping" | "stiffness" | "mass">
>;
const EXPAND_LAYOUT = LinearTransition.springify()
  .damping(damping)
  .stiffness(stiffness)
  .mass(mass);
const EXPAND_ROWS = Array.from({ length: MAX_LANDING_ROWS }, (_, i) =>
  FadeInDown.springify()
    .damping(damping)
    .stiffness(stiffness)
    .mass(mass)
    .delay(i * ROW_GAP_MS),
);

/**
 * A card opening a part (`ExpandCard`): the outline grows with `settle` and
 * the part's rows land one after another. Nothing under Reduce Motion.
 */
export function expandTransitions(reducedMotion: boolean) {
  return {
    layout: reducedMotion ? undefined : EXPAND_LAYOUT,
    row: (index: number) =>
      reducedMotion
        ? undefined
        : EXPAND_ROWS[Math.min(index, MAX_LANDING_ROWS - 1)],
  };
}
