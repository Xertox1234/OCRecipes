import { createContext, useContext } from "react";
import { useSafeAreaInsets } from "react-native-safe-area-context";

/**
 * Where a page really is while the pill has pushed it down. The page itself is
 * told that nothing is above it (its top inset and header height are 0), which
 * is wrong for what is measured from the top of the window.
 */
export const PagePlaceContext = createContext<{
  /** The status bar's height. */
  windowTop: number;
  /** How much lower a page starts than it thinks. */
  pushed: number;
} | null>(null);

/** The top inset for a window over the page: a modal, or a sheet. */
export function useWindowTopInset(): number {
  const place = useContext(PagePlaceContext);
  const { top } = useSafeAreaInsets();
  return place?.windowTop ?? top;
}

/**
 * To add to a KeyboardAvoidingView's `keyboardVerticalOffset`: it knows its
 * place in the page only, so on a pushed page it would stop too low.
 */
export function useKeyboardPush(): number {
  return useContext(PagePlaceContext)?.pushed ?? 0;
}
