import {
  type GridDay,
  getInitialColumnIndex,
} from "@shared/lib/meal-plan/grid";

// The grid's logic lives in shared code so the web planner uses the same one.
// What stays here is the phone's own: its week total and its column layout.
export * from "@shared/lib/meal-plan/grid";

/** Seven days by four meals. */
export const SLOTS_PER_WEEK = 28;

/** Width of the fixed meal-label column, including the screen's left gutter. */
export const GRID_LABEL_COLUMN_WIDTH = 76;
/** Space between day columns. */
export const GRID_COLUMN_GAP = 6;
/** How much of the fourth column shows, so the grid reads as scrollable. */
export const GRID_COLUMN_PEEK = 20;
/** Day columns visible at once. */
export const GRID_VISIBLE_COLUMNS = 3;

/** Width of one day column: three fit beside the labels, plus a peek of the next. */
export function getGridColumnWidth(windowWidth: number): number {
  const available =
    windowWidth -
    GRID_LABEL_COLUMN_WIDTH -
    GRID_COLUMN_PEEK -
    GRID_COLUMN_GAP * GRID_VISIBLE_COLUMNS;
  return Math.floor(available / GRID_VISIBLE_COLUMNS);
}

/** Space after the last day column, matching the screen's right gutter. */
export const GRID_END_PADDING = 16;

/**
 * Where the grid's sideways scroll opens: today's column first, but never
 * further than the content can scroll. Late in the week the last column sits
 * flush with the right gutter instead, with today still on screen. A raw
 * `column × stride` would ask for an offset past the end of the content for
 * Thursday to Saturday.
 */
export function getInitialScrollOffset(
  days: GridDay[],
  windowWidth: number,
): number {
  const columnWidth = getGridColumnWidth(windowWidth);
  const stride = columnWidth + GRID_COLUMN_GAP;
  const contentWidth =
    days.length * columnWidth +
    Math.max(0, days.length - 1) * GRID_COLUMN_GAP +
    GRID_END_PADDING;
  const viewportWidth = windowWidth - GRID_LABEL_COLUMN_WIDTH;
  const maxOffset = Math.max(0, contentWidth - viewportWidth);
  return Math.min(getInitialColumnIndex(days) * stride, maxOffset);
}
