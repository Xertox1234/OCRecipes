/** Pure logic for `RollingNumber`: a row of digits that turn like a counter. */

export interface RollingDigit {
  digit: number;
  /** The digit that comes after it. */
  next: number;
  /** How far it has turned toward `next`, 0 to 1. */
  shift: number;
  /** A place the number doesn't have: the front of "0042". */
  hidden: boolean;
}

/** One place of `value`: 0 is the ones, 1 the tens. */
export function rollingDigit(value: number, place: number): RollingDigit {
  "worklet";
  const v = Math.max(0, value);
  const whole = Math.floor(v);
  const unit = Math.pow(10, place);
  const digit = Math.floor(whole / unit) % 10;
  // A place turns only while every smaller one passes from 9 to 0.
  const turning = whole % unit === unit - 1;
  const shift = turning ? v - whole : 0;
  return {
    digit,
    next: (digit + 1) % 10,
    shift,
    hidden: place > 0 && whole < unit && shift === 0,
  };
}

/** `value` as `places` digits, most significant first. */
export function rollingDigits(value: number, places: number): RollingDigit[] {
  return Array.from({ length: places }, (_, i) =>
    rollingDigit(value, places - 1 - i),
  );
}

/**
 * How many digits a number of `units` needs, where the last `decimals` of
 * them come after the point: 5 units with one decimal is "0.5", so two.
 */
export function countPlaces(units: number, decimals: number): number {
  return Math.max(decimals + 1, String(Math.max(0, Math.round(units))).length);
}
