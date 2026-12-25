import { createContext, type RefObject } from "react";
import type { ViewInstance } from "react-native";
import type { COMPOSED_VIEWS } from "@shared/schemas/composed-card";

type Opener = RefObject<ViewInstance | null>;

/**
 * What a composed card's buttons open over the new Coach home, which provides
 * it. `opener` is the button pressed: a screen reader goes back to it. A
 * context, as OpenWeekContext; null where there is nothing to open.
 */
export const ComposedOpenContext = createContext<{
  view: (view: (typeof COMPOSED_VIEWS)[number], opener: Opener) => void;
  day: (date: string, opener: Opener) => void;
} | null>(null);
