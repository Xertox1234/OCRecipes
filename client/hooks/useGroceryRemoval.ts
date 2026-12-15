import { useCallback, useRef, useState } from "react";
import { AccessibilityInfo, Platform } from "react-native";

import {
  type GroceryRemoval,
  useClearGroceryItems,
  useRemoveGroceryItem,
  useRestoreGroceryItems,
} from "@/hooks/useGroceryList";
import { useToast } from "@/context/ToastContext";
import {
  describeRemoval,
  describeRestore,
} from "@/screens/meal-plan/grocery-remove-utils";
import type { GroceryListItem } from "@shared/schema";

export interface GroceryUndo extends GroceryRemoval {
  /** The Undo bar's text. `items` and `receipt` go back to the server as returned. */
  message: string;
}

/**
 * Removing items from one grocery list, and the Undo for it. The rows are
 * deleted on the server at once; Undo sends back the rows the server
 * returned. The Undo stays until `dismissUndo` (the screen calls it on the
 * next action on the list) or the screen unmounts: no timer.
 */
/**
 * While the Undo bar shows, its polite live region reads the change out on
 * Android, so an announcement there would be heard twice; iOS has no live
 * regions and needs the announcement.
 */
function announceBesideUndoBar(text: string) {
  if (Platform.OS !== "android")
    AccessibilityInfo.announceForAccessibility(text);
}

/*
 * The calls use mutateAsync, not mutate with per-call callbacks: TanStack
 * runs mutate's per-call callbacks for the latest call only, so a second
 * swipe before the first answer would drop the first one's failure toast.
 */
export function useGroceryRemoval(listId: number) {
  const toast = useToast();
  const { mutateAsync: removeAsync } = useRemoveGroceryItem();
  const { mutateAsync: clearAsync } = useClearGroceryItems();
  const { mutateAsync: restoreAsync, isPending: isUndoing } =
    useRestoreGroceryItems();
  const [undo, setUndo] = useState<GroceryUndo | null>(null);
  // Bumped by every list action: an answer that arrives after a newer
  // action leaves the Undo bar to that action (no stale bar, and a slow
  // Undo can't close a newer removal's bar). Failure toasts still show.
  const generation = useRef(0);
  const nextGeneration = () => ++generation.current;
  const isCurrent = (g: number) => g === generation.current;

  const dismissUndo = useCallback(() => {
    nextGeneration();
    setUndo(null);
  }, []);

  const removeItem = useCallback(
    (item: Pick<GroceryListItem, "id" | "name">) => {
      const g = nextGeneration();
      setUndo(null);
      removeAsync({ listId, itemId: item.id }).then(
        ({ items, receipt }) => {
          if (!isCurrent(g)) return;
          const { message, announcement } = describeRemoval(items, "remove");
          setUndo({ message, items, receipt });
          announceBesideUndoBar(announcement);
        },
        () => toast.error(`Couldn't remove ${item.name}. Please try again.`),
      );
    },
    [listId, removeAsync, toast],
  );

  const clearItems = useCallback(
    (which: "checked" | "all") => {
      const g = nextGeneration();
      setUndo(null);
      clearAsync({ listId, which }).then(
        ({ items, receipt }) => {
          if (items.length === 0 || !isCurrent(g)) return;
          const { message, announcement } = describeRemoval(items, which);
          if (which === "checked") {
            setUndo({ message, items, receipt });
            announceBesideUndoBar(announcement);
          } else {
            // Clear all asked first and has no Undo bar: the announcement
            // is the only signal, on both platforms.
            AccessibilityInfo.announceForAccessibility(announcement);
          }
        },
        () => toast.error("Couldn't clear the list. Please try again."),
      );
    },
    [listId, clearAsync, toast],
  );

  const undoRemoval = useCallback(() => {
    if (!undo) return;
    const g = generation.current;
    restoreAsync({ listId, items: undo.items, receipt: undo.receipt }).then(
      ({ items, skipped }) => {
        if (isCurrent(g)) setUndo(null);
        const { announcement, skippedMessage } = describeRestore(
          items,
          skipped,
        );
        // The bar is gone, so no live region speaks for this one.
        if (announcement)
          AccessibilityInfo.announceForAccessibility(announcement);
        if (skippedMessage) toast.info(skippedMessage);
      },
      () => toast.error("Couldn't put it back. Please try again."),
    );
  }, [listId, restoreAsync, toast, undo]);

  return {
    undo,
    dismissUndo,
    removeItem,
    clearItems,
    undoRemoval,
    isUndoing,
  };
}
