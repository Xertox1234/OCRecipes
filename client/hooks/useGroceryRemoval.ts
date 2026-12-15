import { useCallback, useState } from "react";
import { AccessibilityInfo } from "react-native";

import {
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

export interface GroceryUndo {
  message: string;
  /** The removed rows as the server returned them, sent back on Undo. */
  items: GroceryListItem[];
}

/**
 * Removing items from one grocery list, and the Undo for it. The rows are
 * deleted on the server at once; Undo sends back the rows the server
 * returned. The Undo stays until `dismissUndo` (the screen calls it on the
 * next action on the list) or the screen unmounts: no timer.
 */
export function useGroceryRemoval(listId: number) {
  const toast = useToast();
  const { mutate: removeMutate } = useRemoveGroceryItem();
  const { mutate: clearMutate } = useClearGroceryItems();
  const { mutate: restoreMutate, isPending: isUndoing } =
    useRestoreGroceryItems();
  const [undo, setUndo] = useState<GroceryUndo | null>(null);

  const dismissUndo = useCallback(() => setUndo(null), []);

  const removeItem = useCallback(
    (item: Pick<GroceryListItem, "id" | "name">) => {
      setUndo(null);
      removeMutate(
        { listId, itemId: item.id },
        {
          onSuccess: (removed) => {
            const { message, announcement } = describeRemoval(
              [removed],
              "remove",
            );
            setUndo({ message, items: [removed] });
            AccessibilityInfo.announceForAccessibility(announcement);
          },
          onError: () =>
            toast.error(`Couldn't remove ${item.name}. Please try again.`),
        },
      );
    },
    [listId, removeMutate, toast],
  );

  const clearItems = useCallback(
    (which: "checked" | "all") => {
      setUndo(null);
      clearMutate(
        { listId, which },
        {
          onSuccess: ({ items }) => {
            if (items.length === 0) return;
            const { message, announcement } = describeRemoval(items, which);
            // Clear all asked first and has no Undo.
            if (which === "checked") setUndo({ message, items });
            AccessibilityInfo.announceForAccessibility(announcement);
          },
          onError: () =>
            toast.error("Couldn't clear the list. Please try again."),
        },
      );
    },
    [listId, clearMutate, toast],
  );

  const undoRemoval = useCallback(() => {
    if (!undo) return;
    restoreMutate(
      { listId, items: undo.items },
      {
        onSuccess: ({ items, skipped }) => {
          setUndo(null);
          const { announcement, skippedMessage } = describeRestore(
            items,
            skipped,
          );
          if (announcement)
            AccessibilityInfo.announceForAccessibility(announcement);
          if (skippedMessage) toast.info(skippedMessage);
        },
        onError: () => toast.error("Couldn't put it back. Please try again."),
      },
    );
  }, [listId, restoreMutate, toast, undo]);

  return {
    undo,
    dismissUndo,
    removeItem,
    clearItems,
    undoRemoval,
    isUndoing,
  };
}
