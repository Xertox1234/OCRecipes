/** How far each circle behind the mic swells, for a loudness from 0 to 1. */
export function bloomScale(level: number): { inner: number; outer: number } {
  "worklet";
  const loud = Math.max(0, Math.min(1, level));
  return { inner: 1 + 0.5 * loud, outer: 1 + 1.1 * loud };
}
