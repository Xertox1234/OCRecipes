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
/** How much of the next column shows, so the grid reads as scrollable. */
export const GRID_COLUMN_PEEK = 20;
/** Day columns visible at once on a phone. */
export const GRID_VISIBLE_COLUMNS = 3;
/** Day columns visible at once on a tablet-wide content column. */
export const GRID_VISIBLE_COLUMNS_WIDE = 4;
/** Content width from which the grid shows the wide column count. Keep it under MAX_CONTENT_WIDTH. */
export const GRID_WIDE_MIN_WIDTH = 540;

export interface GridLayout {
  /** Whole day columns beside the labels, before the peek. */
  visibleColumns: number;
  columnWidth: number;
  /** One column plus its gap: the snap interval. */
  stride: number;
  /** Space after the last column. */
  endPadding: number;
}

/**
 * The grid's columns at a given content width: three day columns plus a peek
 * of the next on a phone, four on a tablet. The end padding is the gap, the
 * peek and the rounding left over, so the content's scroll end lands on a
 * whole column: at the end of the week the first visible day sits flush with
 * the labels, with no sliver of the day before it.
 */
export function getGridLayout(width: number): GridLayout {
  const visibleColumns =
    width >= GRID_WIDE_MIN_WIDTH
      ? GRID_VISIBLE_COLUMNS_WIDE
      : GRID_VISIBLE_COLUMNS;
  const available =
    width -
    GRID_LABEL_COLUMN_WIDTH -
    GRID_COLUMN_PEEK -
    GRID_COLUMN_GAP * visibleColumns;
  const columnWidth = Math.floor(available / visibleColumns);
  const remainder = available - columnWidth * visibleColumns;
  return {
    visibleColumns,
    columnWidth,
    stride: columnWidth + GRID_COLUMN_GAP,
    endPadding: GRID_COLUMN_GAP + GRID_COLUMN_PEEK + remainder,
  };
}

/** Width of one day column at a given content width. */
export function getGridColumnWidth(width: number): number {
  return getGridLayout(width).columnWidth;
}

/**
 * Where the grid's sideways scroll opens: today's column first, but never
 * further than the content can scroll. Late in the week the grid opens at its
 * end, which `getGridLayout` puts on a whole column, with today still on
 * screen. A raw `column × stride` would ask for an offset past the end of the
 * content for the last days of the week.
 */
export function getInitialScrollOffset(days: GridDay[], width: number): number {
  const { visibleColumns, stride } = getGridLayout(width);
  const lastFirstColumn = Math.max(0, days.length - visibleColumns);
  return Math.min(getInitialColumnIndex(days), lastFirstColumn) * stride;
}

/**
 * The week header's title: "November 2026", or both months when the week
 * crosses into the next ("Nov – Dec 2026"), and both years across New Year
 * ("Dec 2026 – Jan 2027").
 */
export function getWeekTitle(weekDates: Date[]): string {
  return formatWeekMonths(weekDates, "short", " – ");
}

/** The week title for screen readers: months in full, "to" for the dash. */
export function getWeekTitleLabel(weekDates: Date[]): string {
  return formatWeekMonths(weekDates, "long", " to ");
}

function formatWeekMonths(
  weekDates: Date[],
  rangeMonth: "short" | "long",
  separator: string,
): string {
  const first = weekDates[0];
  const last = weekDates[weekDates.length - 1];
  if (
    first.getMonth() === last.getMonth() &&
    first.getFullYear() === last.getFullYear()
  ) {
    return first.toLocaleDateString("en-US", {
      month: "long",
      year: "numeric",
    });
  }
  const month = (d: Date) =>
    d.toLocaleDateString("en-US", { month: rangeMonth });
  if (first.getFullYear() === last.getFullYear()) {
    return `${month(first)}${separator}${month(last)} ${last.getFullYear()}`;
  }
  return `${month(first)} ${first.getFullYear()}${separator}${month(last)} ${last.getFullYear()}`;
}
