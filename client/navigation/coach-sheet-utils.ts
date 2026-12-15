// Pure decisions behind the Coach sheet (docs/superpowers/specs/
// 2026-12-15-coach-chat-sheet-design.md): the Coach stays a tab, dressed as a
// full-height sheet over the tab it was opened from. Worklet-safe where the
// gesture calls them on the UI thread.

/** The tab drawn as a sheet instead of a plain tab. */
export const SHEET_ROUTE = "CoachTab";

/** Released below this progress (dragged past a quarter of the screen), it closes. */
const CLOSE_PROGRESS = 0.75;
/** A downward flick this fast (pt/s) closes it, however short. */
const CLOSE_VELOCITY = 900;
/** An upward flick this fast keeps it open, however far it was dragged. */
const KEEP_OPEN_VELOCITY = -300;

/** Whether a released drag closes the sheet. `progress` 1 = fully open. */
export function shouldCloseSheet({
  progress,
  velocityY,
}: {
  progress: number;
  velocityY: number;
}): boolean {
  "worklet";
  if (velocityY < KEEP_OPEN_VELOCITY) return false;
  return velocityY > CLOSE_VELOCITY || progress < CLOSE_PROGRESS;
}

/**
 * Sheet progress while a finger drags it. `startProgress` is where the sheet
 * was when the drag began, so a drag can take over a sheet still sliding up.
 */
export function progressFromDrag({
  startProgress,
  translationY,
  height,
}: {
  startProgress: number;
  translationY: number;
  height: number;
}): number {
  "worklet";
  const next = startProgress - translationY / height;
  return Math.min(1, Math.max(0, next));
}

/** The tab shown under the sheet: the last ordinary tab that had focus. */
export function nextUnderTab(current: string, focused: string): string {
  return focused === SHEET_ROUTE ? current : focused;
}

/**
 * The tab to fade out when focus moves from `from` to `to`, or null. Only
 * ordinary tab switches fade (owner ruling 2026-10-19, off under reduced
 * motion); the sheet's own slide covers opening and closing the Coach.
 */
export function fadeOutFrom(
  from: string,
  to: string,
  animation: string | undefined,
): string | null {
  if (animation !== "fade" || from === to) return null;
  if (from === SHEET_ROUTE || to === SHEET_ROUTE) return null;
  return from;
}

export type SceneRole = "focused" | "under" | "fading" | "hidden";

/** How a tab's scene is drawn right now. Only "focused" takes touches. */
export function sceneRole(
  name: string,
  {
    focused,
    under,
    fadingOut,
  }: { focused: string; under: string; fadingOut: string | null },
): SceneRole {
  if (name === focused) return "focused";
  if (focused === SHEET_ROUTE && name === under) return "under";
  if (name === fadingOut) return "fading";
  return "hidden";
}
