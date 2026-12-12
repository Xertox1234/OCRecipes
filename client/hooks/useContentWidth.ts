import { createContext, useContext } from "react";
import { useWindowDimensions } from "react-native";

import { resolveContentWidth } from "@/navigation/content-width-utils";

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
