/**
 * Pure logic for the kit's input parts (Slider, Stepper, PortionRuler).
 * These run inside gesture worklets on the UI thread, so each carries the
 * "worklet" directive and uses no closures.
 */

function tidy(n: number): number {
  "worklet";
  return Math.round(n * 1e9) / 1e9;
}

/** Nearest step counted from `min`, kept inside [min, max]. */
export function snapToStep(
  value: number,
  min: number,
  max: number,
  step: number,
): number {
  "worklet";
  let v = value;
  if (step > 0) v = min + Math.round((value - min) / step) * step;
  return tidy(Math.min(Math.max(v, min), max));
}

/** Slider: a touch `x` pixels along a `width` track to a snapped value. */
export function valueFromPosition(
  x: number,
  width: number,
  min: number,
  max: number,
  step: number,
): number {
  "worklet";
  if (width <= 0) return min;
  const t = Math.min(Math.max(x / width, 0), 1);
  return snapToStep(min + t * (max - min), min, max, step);
}

/** Slider: where on a `width` track a value sits. */
export function positionFromValue(
  value: number,
  width: number,
  min: number,
  max: number,
): number {
  "worklet";
  if (width <= 0 || max <= min) return 0;
  const t = Math.min(Math.max((value - min) / (max - min), 0), 1);
  return t * width;
}

/** Stepper and screen-reader increment: `steps` whole steps, clamped. */
export function stepBy(
  value: number,
  steps: number,
  min: number,
  max: number,
  step: number,
): number {
  "worklet";
  return snapToStep(value + steps * step, min, max, step);
}

/**
 * Decimal places a step needs, e.g. 0.25 → 2. Reads exponent form too:
 * String(1e-7) is "1e-7", with no "." to split on.
 */
export function stepDecimals(step: number): number {
  if (!Number.isFinite(step) || step % 1 === 0) return 0;
  const [mantissa, exponent = "0"] = String(step).split("e");
  const fraction = mantissa.split(".")[1]?.length ?? 0;
  return Math.max(fraction - Number(exponent), 0);
}

export interface RulerTick {
  value: number;
  major: boolean;
}

/** Every tick on a ruler; every `majorEvery`th one is major (labelled). */
export function rulerTicks(
  min: number,
  max: number,
  step: number,
  majorEvery: number,
): RulerTick[] {
  if (!(step > 0) || max < min) return [];
  const count = Math.round((max - min) / step);
  const ticks: RulerTick[] = [];
  for (let i = 0; i <= count; i++) {
    ticks.push({ value: tidy(min + i * step), major: i % majorEvery === 0 });
  }
  return ticks;
}

/**
 * PortionRuler: the ruler slides under a fixed needle, so dragging left
 * brings bigger values to the needle. One step per `tickGap` pixels.
 */
export function valueFromRulerDrag(
  startValue: number,
  translationX: number,
  tickGap: number,
  min: number,
  max: number,
  step: number,
): number {
  "worklet";
  if (tickGap <= 0) return snapToStep(startValue, min, max, step);
  return snapToStep(
    startValue - (translationX / tickGap) * step,
    min,
    max,
    step,
  );
}
