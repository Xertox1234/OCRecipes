/**
 * How far the chat must scroll to show a part that opens under its heading:
 * just enough, and never so far that the heading leaves the top. Negative
 * brings back a heading that is above it.
 */
export function scrollToShow({
  headingTop,
  partBottom,
  viewTop,
  viewHeight,
}: {
  headingTop: number;
  partBottom: number;
  viewTop: number;
  viewHeight: number;
}): number {
  const below = Math.max(0, partBottom - (viewTop + viewHeight));
  return Math.min(below, headingTop - viewTop);
}
