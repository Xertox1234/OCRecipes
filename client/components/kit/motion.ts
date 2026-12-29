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
  type LayoutAnimationFunction,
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
/**
 * When the incoming stage is all there, with a few frames to spare. TalkBack
 * can't land on it sooner: Android counts a see-through view as not shown.
 */
export const MORPH_SHOWN_MS = MORPH_FADE_OUT_MS / 2 + MORPH_FADE_IN_MS + 60;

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

/**
 * How the Coach's one line (`OneLine`) moves inside its own box: it settles as
 * it goes from drawing to drawing, and opens with the `morph` spring as it
 * becomes a card's outline. The box itself has no glide, so new words carry the
 * line at once; one glide for both would trail behind the words, over them.
 * The first words push the box down by `lift` as they appear; a line that then
 * leaves the place it waited in (`from`) starts that much higher, where it was
 * seen. Under Reduce Motion it is simply there.
 */
export function lineGlide(
  reducedMotion: boolean,
  { from, lift }: { from: number; lift: number },
): LayoutAnimationFunction | undefined {
  if (reducedMotion) return undefined;
  return (v) => {
    "worklet";
    const opens = v.targetHeight !== v.currentHeight;
    const spring = opens ? KIT_SPRINGS.morph : KIT_SPRINGS.settle;
    // Within a point: places are rounded to the screen's pixels.
    const pushed = v.currentOriginY > from - 1 ? lift : 0;
    return {
      initialValues: {
        originX: v.currentOriginX,
        originY: v.currentOriginY - pushed,
        width: v.currentWidth,
        height: v.currentHeight,
      },
      animations: {
        originX: withSpring(v.targetOriginX, spring),
        originY: withSpring(v.targetOriginY, spring),
        width: withSpring(v.targetWidth, spring),
        height: withSpring(v.targetHeight, spring),
      },
    };
  };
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
const LANDING_ROWS = Array.from({ length: MAX_LANDING_ROWS }, (_, i) =>
  FadeInDown.springify()
    .damping(damping)
    .stiffness(stiffness)
    .mass(mass)
    .delay(i * ROW_GAP_MS),
);

/** A row of a part that just opened (`ExpandCard`), each after the last. */
export function rowLanding(index: number, reducedMotion: boolean) {
  return reducedMotion
    ? undefined
    : LANDING_ROWS[Math.min(index, MAX_LANDING_ROWS - 1)];
}
