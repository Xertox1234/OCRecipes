/**
 * Coach v2 one continuous chat (Phase 2): the main conversation never ends,
 * so the model reads only the current sitting. A sitting starts after a
 * quiet gap of three hours or more; older context comes from the notebook
 * (and, in Phase 5, the history search tool).
 * The history passed in is already capped (20 rows), so a gap older than
 * that is not seen and the model reads all 20, as before.
 * Spec: docs/superpowers/specs/2026-12-16-coach-v2-phase2-home-design.md
 */
export const RECENT_WINDOW_GAP_MS = 3 * 60 * 60 * 1000;

/** The messages (oldest first) since the last gap of `gapMs` or more. */
export function recentWindow<T extends { createdAt: Date }>(
  history: readonly T[],
  gapMs: number = RECENT_WINDOW_GAP_MS,
): T[] {
  for (let i = history.length - 1; i > 0; i--) {
    const gap =
      history[i].createdAt.getTime() - history[i - 1].createdAt.getTime();
    if (gap >= gapMs) return history.slice(i);
  }
  return [...history];
}
