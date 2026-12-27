// Pure decisions behind the Coach sheet (docs/superpowers/specs/
// 2026-12-15-coach-chat-sheet-design.md): the Coach is a tab, dressed as a
// full-height sheet that slides up over the tab it was opened from.

/** The tab drawn as a sheet instead of a plain tab. */
export const SHEET_ROUTE = "CoachTab";

/** The tab shown under the sheet: the last ordinary tab that had focus. */
export function nextUnderTab(current: string, focused: string): string {
  return focused === SHEET_ROUTE ? current : focused;
}

/**
 * The tab to fade out when focus moves from `from` to `to`, or null. Only
 * ordinary tab switches fade (owner ruling 2026-10-19, off under reduced
 * motion); the sheet's own slide covers opening the Coach.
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
