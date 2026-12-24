// Mock react-native-reanimated for component render tests.
// Returns static values so components render without native animation runtime.
import React from "react";
import { vi } from "vitest";
import { ariaHiddenProps, ariaModalProps, flattenStyle } from "./react-native";

// `get`/`set` mirror Reanimated 4's React-Compiler-safe accessors (writing
// `.value` directly makes the compiler bail out of the file).
export const useSharedValue = (init: number) => {
  const sv = {
    value: init,
    get: () => sv.value,
    set: (next: number) => {
      sv.value = next;
    },
  };
  return sv;
};
export const useAnimatedStyle = (fn: () => Record<string, unknown>) => fn();
// Same shape as useAnimatedStyle — SVG components (e.g. CalorieRing.tsx) pass
// animated numeric props (strokeDashoffset, etc.) this way instead of style.
export const useAnimatedProps = (fn: () => Record<string, unknown>) => fn();
export const withSpring = (val: number) => val;
export const withTiming = (
  val: number,
  _config?: unknown,
  callback?: (finished: boolean) => void,
) => {
  if (callback) callback(true);
  return val;
};
export const withRepeat = (val: number) => val;
export const withDelay = (_delay: number, val: number) => val;
export const withSequence = (...vals: number[]) => vals[vals.length - 1];
export const cancelAnimation = () => {};
export const interpolate = (val: number) => val;
// Static stub — real interpolateColor blends across inputRange/outputRange;
// tests here only need a render-safe color string, not a faithful blend.
export const interpolateColor = (
  _value: number,
  _inputRange: number[],
  outputRange: string[],
) => outputRange[outputRange.length - 1];
// vi.fn() so tests can `vi.spyOn(Reanimated, "useReducedMotion").mockReturnValue(true)`.
// Default impl preserves the historical "always false" behaviour.
// NOTE: useSharedValue is intentionally NOT a vi.fn() — a ref-backed implementation
// requires React's render context (useRef can only be called inside a component).
// Tests that need ref-backed shared values (e.g. useScrollLinkedHeader,
// useCollapsibleHeight) must inline-mock with React.useRef. See
// docs/legacy-patterns/testing.md → "Stateful Animation Mock Pattern".
export const useReducedMotion = vi.fn((): boolean => false);
export const runOnJS = (fn: (...args: unknown[]) => unknown) => fn;
export const runOnUI = (fn: (...args: unknown[]) => unknown) => fn;
// react-native-worklets' scheduleOnRN/scheduleOnUI take the worklet AND its
// args in one call (not curried like the deprecated runOnJS/runOnUI above).
// vitest.config.mts aliases "react-native-worklets" to this same mock file,
// so these exports also satisfy that import.
export const scheduleOnRN = (
  fn: (...args: unknown[]) => unknown,
  ...args: unknown[]
) => fn(...args);
export const scheduleOnUI = (
  fn: (...args: unknown[]) => unknown,
  ...args: unknown[]
) => fn(...args);
export const useAnimatedRef = () => ({ current: null });
// Nothing is laid out and no frame runs: a test that needs either mocks these.
export const measure = (_ref: unknown) => null;
export const scrollTo = () => {};
export const useFrameCallback = (_fn: unknown, _autostart?: boolean) => ({
  setActive: () => {},
  isActive: false,
  callbackId: 0,
});
export const useDerivedValue = (fn: () => unknown) => ({ value: fn() });

// Easing functions (used by animations.ts)
const identity = (v: number) => v;
export const Easing = {
  linear: identity,
  ease: identity,
  quad: identity,
  cubic: identity,
  poly: () => identity,
  sin: identity,
  circle: identity,
  exp: identity,
  elastic: () => identity,
  back: () => identity,
  bounce: identity,
  bezier: () => identity,
  in: (_fn: (v: number) => number) => identity,
  out: (_fn: (v: number) => number) => identity,
  inOut: (_fn: (v: number) => number) => identity,
};

// Type exports used as interfaces by animations.ts
export type WithSpringConfig = Record<string, unknown>;
export type WithTimingConfig = Record<string, unknown>;

// Layout animation helper — creates a chainable mock that supports all modifiers.
// Each invocation produces a uniquely-identifiable object (via __animationName)
// so tests can distinguish e.g. SlideInRight from SlideOutLeft if needed. The
// chainable methods still return the same instance so fluent calls like
// SlideInRight.duration(250).springify() work.
function createLayoutAnimation(name: string): Record<string, unknown> {
  const anim: Record<string, unknown> = { __animationName: name };
  const methods = [
    "delay",
    "duration",
    "springify",
    "damping",
    "stiffness",
    "mass",
    "withInitialValues",
    "withCallback",
    "easing",
    "reduceMotion",
  ];
  for (const method of methods) {
    anim[method] = () => anim;
  }
  return anim;
}

export const ReduceMotion = {
  System: "system",
  Always: "always",
  Never: "never",
} as const;

// Layout animations — return chainable mocks
export const FadeIn = createLayoutAnimation("FadeIn");
export const FadeInDown = createLayoutAnimation("FadeInDown");
export const FadeOut = createLayoutAnimation("FadeOut");
export const FadeInUp = createLayoutAnimation("FadeInUp");
export const SlideInRight = createLayoutAnimation("SlideInRight");
export const SlideInLeft = createLayoutAnimation("SlideInLeft");
export const SlideOutRight = createLayoutAnimation("SlideOutRight");
export const SlideOutLeft = createLayoutAnimation("SlideOutLeft");
export const SlideInUp = createLayoutAnimation("SlideInUp");
export const SlideOutUp = createLayoutAnimation("SlideOutUp");
export const SlideOutDown = createLayoutAnimation("SlideOutDown");
export const LinearTransition = createLayoutAnimation("LinearTransition");
export const ZoomIn = createLayoutAnimation("ZoomIn");

/** Map RN accessibility props to DOM aria attributes, stripping unknown DOM props. */
function mapA11yProps(props: Record<string, unknown>) {
  const {
    accessible: _accessible,
    accessibilityRole,
    accessibilityLabel,
    accessibilityHint,
    accessibilityState,
    accessibilityLiveRegion,
    accessibilityValue: _av,
    accessibilityElementsHidden,
    importantForAccessibility,
    accessibilityViewIsModal,
    entering: _entering,
    exiting: _exiting,
    layout: _layout,
    testID,
    style,
    ...domSafe
  } = props;
  return {
    ...domSafe,
    // An RN style array would throw on a DOM node; see `flattenStyle`.
    style: flattenStyle(style),
    ...(testID ? { "data-testid": testID } : {}),
    ...(accessibilityRole ? { role: accessibilityRole as string } : {}),
    ...(accessibilityLabel
      ? { "aria-label": accessibilityLabel as string }
      : {}),
    ...(accessibilityHint ? { "aria-hint": accessibilityHint as string } : {}),
    ...((accessibilityState as Record<string, unknown> | undefined)?.disabled !=
      null && {
      "aria-disabled": (accessibilityState as Record<string, unknown>).disabled,
    }),
    ...((accessibilityState as Record<string, unknown> | undefined)?.selected !=
      null && {
      "aria-selected": (accessibilityState as Record<string, unknown>).selected,
    }),
    ...((accessibilityState as Record<string, unknown> | undefined)?.busy !=
      null && {
      "aria-busy": (accessibilityState as Record<string, unknown>).busy,
    }),
    ...(accessibilityLiveRegion
      ? { "aria-live": accessibilityLiveRegion as string }
      : {}),
    // The hiding pair → `aria-hidden`, via the shared `ariaHiddenProps` helper.
    // Spread last, like the rest of the translations: when the pair says
    // "hidden" it wins over a literal `aria-hidden` left in `domSafe`.
    ...ariaHiddenProps(accessibilityElementsHidden, importantForAccessibility),
    // `accessibilityViewIsModal` → `aria-modal` via the shared `ariaModalProps`
    // helper, as `mockComponent` does.
    ...ariaModalProps(accessibilityViewIsModal),
  };
}

/** Helper — wraps component so Animated.View etc. render as normal elements. */
function createAnimatedComponent(
  Component: React.ComponentType<Record<string, unknown>>,
) {
  const Wrapper = React.forwardRef<unknown, Record<string, unknown>>(
    (props, ref) => React.createElement(Component, { ...props, ref }),
  );
  Wrapper.displayName = `Animated(${(Component as { displayName?: string }).displayName || "Component"})`;
  return Wrapper;
}

/** Renders its children; exposes the skip flags so tests can assert them. */
export const LayoutAnimationConfig = ({
  children,
  skipEntering,
  skipExiting,
}: {
  children?: React.ReactNode;
  skipEntering?: boolean;
  skipExiting?: boolean;
}) =>
  React.createElement(
    "div",
    {
      "data-testid": "layout-animation-config",
      "data-skip-entering": String(!!skipEntering),
      "data-skip-exiting": String(!!skipExiting),
    },
    children,
  );

/** Animated namespace */
const AnimatedView = React.forwardRef<unknown, Record<string, unknown>>(
  ({ children, ...rest }, ref) =>
    React.createElement(
      "div",
      { ...mapA11yProps(rest), ref },
      children as React.ReactNode,
    ),
);
AnimatedView.displayName = "Animated.View";

const AnimatedText = React.forwardRef<unknown, Record<string, unknown>>(
  ({ children, ...rest }, ref) =>
    React.createElement(
      "span",
      { ...mapA11yProps(rest), ref },
      children as React.ReactNode,
    ),
);
AnimatedText.displayName = "Animated.Text";

const Animated = {
  View: AnimatedView,
  Text: AnimatedText,
  createAnimatedComponent,
};

export default Animated;
