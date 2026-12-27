export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** How far the words go, from the line to where they land. */
export function liftPath(from: Rect, to: Rect): { x: number; y: number } {
  return { x: to.x - from.x, y: to.y - from.y };
}

/** Two looks at the message a frame apart: it is laid out and holds still. */
export function samePlace(before: Rect | null, now: Rect): boolean {
  return (
    before !== null &&
    now.width > 0 &&
    now.height > 0 &&
    (["x", "y", "width", "height"] as const).every(
      (side) => Math.abs(before[side] - now[side]) < 0.5,
    )
  );
}
