/**
 * How long the "+" menu keeps re-measuring its button after the keyboard
 * moves: long enough for the message box to finish settling.
 */
export const FOLLOW_MS = 500;

/**
 * Measures now and on every frame for FOLLOW_MS, so the "+" menu follows the
 * message box as it settles. Android reports the keyboard gone before the
 * box has moved, so a single measure read the box's old, raised spot and
 * left the menu stranded mid-screen (owner's Samsung, 2026-12-15).
 * Returns a cancel for when the menu closes.
 */
export function followFor(measure: () => void): () => void {
  const end = Date.now() + FOLLOW_MS;
  let frame: number | null = null;
  let stopped = false;
  const step = () => {
    if (stopped) return;
    measure();
    frame = Date.now() < end ? requestAnimationFrame(step) : null;
  };
  step();
  return () => {
    stopped = true;
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
  };
}
