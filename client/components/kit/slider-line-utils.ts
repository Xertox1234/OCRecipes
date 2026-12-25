/** Pure logic for `StringSlider`. The first two run on the UI thread. */

/**
 * How far something held at rest gives when pulled `over` points: about half
 * at first, then less and less, never as far as `room`.
 */
export function rubber(over: number, room = 60): number {
  "worklet";
  if (over === 0) return 0;
  const give = room * (1 - 1 / ((Math.abs(over) * 0.55) / room + 1));
  return over < 0 ? -give : give;
}

/**
 * The line as two halves that meet at the handle, `bend` points off the
 * straight. Its ends stay put, and it lies flat where the handle sits on it.
 */
export function stringPaths(
  x: number,
  bend: number,
  start: number,
  end: number,
  y: number,
): { filled: string; rest: string } {
  "worklet";
  const n = (v: number) => Math.round(v * 100) / 100;
  const top = n(y + bend);
  const left = n((start + x) / 2);
  const right = n((x + end) / 2);
  return {
    filled: `M${n(start)} ${n(y)}C${left} ${n(y)} ${left} ${top} ${n(x)} ${top}`,
    rest: `M${n(x)} ${top}C${right} ${top} ${right} ${n(y)} ${n(end)} ${n(y)}`,
  };
}

/**
 * The number in "1.5" or "1,170"; null when there is anything else in it, or
 * a comma anywhere but between thousands.
 */
export function plainNumber(
  text: string,
): { value: number; decimals: number } | null {
  if (!/^(\d+|\d{1,3}(,\d{3})+)(\.\d+)?$/.test(text)) return null;
  return {
    value: Number(text.replace(/,/g, "")),
    decimals: text.split(".")[1]?.length ?? 0,
  };
}
