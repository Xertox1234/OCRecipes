import { createContext } from "react";
import type { ViewInstance } from "react-native";

/**
 * Tells the chat that a card's row or heading was pressed, and what opens or
 * closes with it, so it holds still and shows the part. The Coach home
 * provides it; null where a card is not in the chat.
 */
export const CardPressContext = createContext<
  ((heading: ViewInstance, part: ViewInstance) => void) | null
>(null);
