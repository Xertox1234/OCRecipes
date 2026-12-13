import { MAX_CONTENT_WIDTH } from "@/constants/theme";

/**
 * Root-stack routes that stay full width: the two routes that are whole navigators
 * (their own stacks apply the cap, and `Main` carries the tab bar), and the camera
 * screens, whose preview should fill the device.
 */
export const FULL_BLEED_ROUTES: ReadonlySet<string> = new Set([
  "Main",
  "Onboarding",
  "Scan",
  "ReceiptCapture",
  "CookSessionCapture",
  "CoachBarcodeScan",
  "BatchScan",
]);

export function isFullBleedRoute(name: string): boolean {
  return FULL_BLEED_ROUTES.has(name);
}

/**
 * The width content has to lay out in: the column's own measured width once it has
 * one (a sheet can be narrower than the window), else the window width capped.
 */
export function resolveContentWidth(
  windowWidth: number,
  measuredWidth: number | null,
): number {
  if (measuredWidth != null && measuredWidth > 0) return measuredWidth;
  return Math.min(windowWidth, MAX_CONTENT_WIDTH);
}

/**
 * How far a full-width band reaches past each side of the centred column to
 * touch the window edge (0 on a phone). The band takes `-bleed` side margins
 * and adds `bleed` back as padding, so its content stays in the column.
 */
export function columnBleed(windowWidth: number, columnWidth: number): number {
  return Math.max(0, (windowWidth - columnWidth) / 2);
}

/**
 * Side margin that centres a bottom sheet at MAX_CONTENT_WIDTH (0 on a phone).
 * A sheet is pinned `left: 0; right: 0` by gorhom, so a margin, not
 * `maxWidth` + `alignSelf`, is what moves it off the left edge.
 */
export function sheetSideMargin(windowWidth: number): number {
  return columnBleed(windowWidth, MAX_CONTENT_WIDTH);
}

/** Home and meal-plan recipe carousel card: 85% of the content width. */
export function carouselCardWidth(contentWidth: number): number {
  return Math.round(contentWidth * 0.85);
}

/** Home "curated" carousel card: 72% of the content width. */
export function curatedCardWidth(contentWidth: number): number {
  return Math.round(contentWidth * 0.72);
}
