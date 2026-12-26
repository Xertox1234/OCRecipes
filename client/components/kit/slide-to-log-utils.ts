/** How far ahead a throw carries, in seconds of its own speed. */
const THROW_S = 0.18;

/**
 * Whether letting go here finishes the slide: past halfway, or thrown hard
 * enough to get there. A throw back the other way counts against it.
 */
export function slideFinishes(
  x: number,
  velocityX: number,
  travel: number,
): boolean {
  "worklet";
  return travel > 0 && x + velocityX * THROW_S > travel / 2;
}
