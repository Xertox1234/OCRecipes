/** A block's vertical extent in scroll-content coordinates. */
export interface ContentBlock {
  top: number;
  bottom: number;
}

/** The scroll view's state: offset, visible height, and how much of its
 *  bottom is covered (a footer fade). */
export interface ScrollViewport {
  offset: number;
  viewport: number;
  bottomInset: number;
}

/**
 * The offset to scroll to so a block that just appeared is fully visible
 * above the covered bottom, or `null` when it already is. A block taller
 * than the visible band is aligned to its top, so its start is never lost.
 */
export function scrollToReveal(
  block: ContentBlock,
  view: ScrollViewport,
  margin = 0,
): number | null {
  const bandHeight = view.viewport - view.bottomInset - margin;
  const visibleEnd = view.offset + bandHeight;
  if (block.bottom <= visibleEnd && block.top >= view.offset) return null;
  const toShowBottom = block.bottom - bandHeight;
  const toShowTop = block.top - margin;
  return Math.max(0, Math.min(toShowBottom, toShowTop));
}
