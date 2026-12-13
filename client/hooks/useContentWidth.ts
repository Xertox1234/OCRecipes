import { createContext, useContext, useMemo } from "react";
import {
  useWindowDimensions,
  type StyleProp,
  type ViewStyle,
} from "react-native";

import {
  columnBleed,
  resolveContentWidth,
  sheetSideMargin,
} from "@/navigation/content-width-utils";

/** The screen column's measured width; null until it has laid out (or outside a column). */
export const ContentWidthContext = createContext<number | null>(null);

/**
 * The width a screen's content lays out in. On a phone this is the window width; on a
 * tablet it is the centred column (MAX_CONTENT_WIDTH), or a sheet's own width when that
 * is narrower. Size grids, carousels and full-width images from this, not the window.
 */
export function useContentWidth(): number {
  const measured = useContext(ContentWidthContext);
  const { width } = useWindowDimensions();
  return resolveContentWidth(width, measured);
}

/**
 * Px a full-width band reaches past each side of the screen column (0 on a phone).
 * Give the band `marginHorizontal: -bleed` and add `bleed` to its horizontal padding:
 * the tint runs edge to edge and the content stays in the column. Needs an ancestor
 * chain that doesn't clip (not inside a ScrollView's content).
 */
export function useColumnBleed(): number {
  const measured = useContext(ContentWidthContext);
  const { width } = useWindowDimensions();
  return columnBleed(width, resolveContentWidth(width, measured));
}

const NO_SHEET_STYLE: StyleProp<ViewStyle> = undefined;

/**
 * `style` for a gorhom `BottomSheetModal`: centres the sheet at MAX_CONTENT_WIDTH on a
 * tablet. A sheet is portalled outside the screen column, so it can't inherit the cap.
 * Phones get `undefined`, so nothing changes there.
 */
export function useSheetWidthStyle(): StyleProp<ViewStyle> {
  const { width } = useWindowDimensions();
  const margin = sheetSideMargin(width);
  return useMemo(
    () => (margin > 0 ? { marginHorizontal: margin } : NO_SHEET_STYLE),
    [margin],
  );
}
