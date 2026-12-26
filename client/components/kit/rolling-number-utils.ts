/** Pure logic for `RollingNumber`: a row of digits that turn like a counter. */

export interface RollingDigit {
  digit: number;
  /** How far it has turned toward the next digit, 0 to 1. */
  shift: number;
}

/** One place of `value`: 0 is the ones, 1 the tens. */
export function rollingDigit(value: number, place: number): RollingDigit {
  "worklet";
  const v = Math.max(0, value);
  const whole = Math.floor(v);
  const unit = Math.pow(10, place);
  // A place turns only while every smaller one passes from 9 to 0.
  const turning = whole % unit === unit - 1;
  return {
    digit: Math.floor(whole / unit) % 10,
    shift: turning ? v - whole : 0,
  };
}

/**
 * How open a place's column is, 0 to 1. The front of "0042" is shut, and
 * opens as its first digit rolls in. The 0 of "0.5" is always there.
 */
export function openPlace(
  value: number,
  place: number,
  decimals: number,
): number {
  "worklet";
  return place > decimals && value < Math.pow(10, place)
    ? rollingDigit(value, place).shift
    : 1;
}

/**
 * How many digits a number of `units` needs, where the last `decimals` of
 * them come after the point: 5 units with one decimal is "0.5", so two.
 */
export function countPlaces(units: number, decimals: number): number {
  return Math.max(decimals + 1, String(Math.max(0, Math.round(units))).length);
}
