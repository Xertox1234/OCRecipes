import { createContext, type RefObject } from "react";
import type { ViewInstance } from "react-native";

import type { GroceryRemovals } from "@/hooks/useGroceryRemoval";

/**
 * What the new Coach home gives its grocery lists, on the card and in the full
 * list. `open` shows one list in full; `opener` is the button pressed, which a
 * screen reader goes back to. `removal` holds Undo for both, as the timeline
 * unmounts a card that is scrolled away. Null outside the home.
 */
export const CoachGroceryContext = createContext<{
  open: (listId: number, opener: RefObject<ViewInstance | null>) => void;
  removal: GroceryRemovals;
} | null>(null);
