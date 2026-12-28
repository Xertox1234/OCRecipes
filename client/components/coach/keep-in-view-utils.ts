/**
 * How far the chat must scroll to show a part that opens under its heading:
 * just enough, and never so far that the heading goes under what lies over
 * the top (`topClear`). Negative brings back a heading that is above it.
 */
export function scrollToShow({
  headingTop,
  partBottom,
  viewTop,
  viewHeight,
  topClear,
}: {
  headingTop: number;
  partBottom: number;
  viewTop: number;
  viewHeight: number;
  topClear: number;
}): number {
  "worklet";
  const below = Math.max(0, partBottom - (viewTop + viewHeight));
  const above = headingTop - viewTop;
  return above < 0 ? above : Math.min(below, Math.max(0, above - topClear));
}
