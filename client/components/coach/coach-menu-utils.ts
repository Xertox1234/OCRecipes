/** Pure logic for the Coach header and its slide-in menu (Coach sheet
 * plan 2026-12-15, slice 2). */

/** The small title in the middle of the Coach header. */
export function coachHeaderTitle({
  isDraft,
  title,
}: {
  isDraft: boolean;
  title: string | null | undefined;
}): string {
  if (isDraft) return "New chat";
  const trimmed = title?.trim();
  return trimmed ? trimmed : "Coach";
}

/** How many unpinned threads the menu's Recent list shows. */
const RECENT_UNPINNED = 6;

/** The menu's Recent list: every pinned thread first, then the newest
 * unpinned ones (the list arrives newest first). */
export function recentConversations<T extends { isPinned: boolean }>(
  conversations: readonly T[],
): T[] {
  const pinned = conversations.filter((c) => c.isPinned);
  const unpinned = conversations
    .filter((c) => !c.isPinned)
    .slice(0, RECENT_UNPINNED);
  return [...pinned, ...unpinned];
}

/** The menu panel's width: the mockup's 318pt, but never more than 82% of
 * the chat column, so a strip of the chat always shows beside it (tap to
 * close). */
export function menuPanelWidth(columnWidth: number): number {
  return Math.min(318, Math.round(columnWidth * 0.82));
}
