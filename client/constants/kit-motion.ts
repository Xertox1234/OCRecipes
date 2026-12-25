import type {
  WithSpringConfig,
  WithTimingConfig,
} from "react-native-reanimated";

/**
 * Motion and haptics for the Coach v2 parts kit (`client/components/kit/`).
 *
 * Every kit part asks for motion and haptics by name instead of setting its
 * own spring numbers or calling expo-haptics, so the whole kit can be tuned
 * in one place and Reduce Motion is handled once, here. These sit beside
 * today's `theme.ts` and `animations.ts`; they add motion, not a new look.
 *
 * Spec: docs/superpowers/specs/2026-12-16-coach-v2-phase1-kit-design.md
 */

export type KitSpringName = "snappy" | "settle" | "morph" | "string";

/**
 * - snappy: presses, toggles, chips; fast and flat.
 * - settle: cards and sheets landing; calm, no visible bounce.
 * - morph: a preview card growing into its full view. Provisional until the
 *   Samsung morph test (PR #2368) reports; tune here only.
 * - string: the slider's line when the thumb lets go; a quick shiver, and the
 *   one spring allowed to bounce.
 *
 * Every spring states mass: Reanimated 4 fills an omitted mass with 4.
 */
export const KIT_SPRINGS: Record<KitSpringName, WithSpringConfig> = {
  snappy: { damping: 22, stiffness: 300, mass: 0.6 },
  settle: { damping: 26, stiffness: 220, mass: 1 },
  morph: { damping: 22, stiffness: 180, mass: 1 },
  string: { damping: 7, stiffness: 900, mass: 1 },
};

/** Cross-fade length for parts that fade instead of move under Reduce Motion. */
export const REDUCED_FADE_MS = 200;

export type KitMotion =
  | { kind: "spring"; config: WithSpringConfig }
  | { kind: "timing"; config: WithTimingConfig };

/**
 * The animation a kit part should run. Under Reduce Motion every named
 * spring becomes an instant change; a part that wants a gentle fade instead
 * uses REDUCED_FADE_MS on opacity itself.
 */
export function resolveKitMotion(
  name: KitSpringName,
  reducedMotion: boolean,
): KitMotion {
  "worklet";
  if (reducedMotion) return { kind: "timing", config: { duration: 0 } };
  return { kind: "spring", config: KIT_SPRINGS[name] };
}

export type KitHaptic =
  | "tap"
  | "detent"
  | "confirm"
  | "success"
  | "warning"
  | "error";

export type KitHapticFeedback =
  | { kind: "selection" }
  | { kind: "impact"; style: "light" | "medium" }
  | { kind: "notification"; type: "success" | "warning" | "error" };

/**
 * - tap: a light press on a chip or button.
 * - detent: a slider, stepper or ruler crossing a mark.
 * - confirm: committing a choice (Log it, Save).
 * - success / warning / error: the outcome of a write.
 */
export const KIT_HAPTIC_MAP: Record<KitHaptic, KitHapticFeedback> = {
  tap: { kind: "impact", style: "light" },
  detent: { kind: "selection" },
  confirm: { kind: "impact", style: "medium" },
  success: { kind: "notification", type: "success" },
  warning: { kind: "notification", type: "warning" },
  error: { kind: "notification", type: "error" },
};

/**
 * A gate that lets a detent haptic through at most once per `minGapMs`, so
 * a fast ruler drag ticks instead of buzzing. The gap is measured from the
 * last detent that fired.
 */
export function detentGate(minGapMs = 40): (nowMs: number) => boolean {
  let last = Number.NEGATIVE_INFINITY;
  return (nowMs: number) => {
    if (nowMs - last < minGapMs) return false;
    last = nowMs;
    return true;
  };
}
