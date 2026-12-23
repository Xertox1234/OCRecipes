import { createContext, type RefObject } from "react";
import type { ViewInstance } from "react-native";

/**
 * Opens the full week over the new Coach home, which provides it. `opener` is
 * the button pressed: a screen reader goes back to it once the week has
 * closed. A context, as the week card sits deep in the timeline's rows; null
 * where there is no full week to open.
 */
export const OpenWeekContext = createContext<
  ((opener: RefObject<ViewInstance | null>) => void) | null
>(null);
