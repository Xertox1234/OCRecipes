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

/**
 * The room kept at each side of the slide. Android takes a drag from the outer
 * 30 of the screen as "back" and would leave the app; a card starts 16 in.
 */
export function slideSideRoom(os: string): number {
  return os === "android" ? 16 : 0;
}
