import { useCallback } from "react";
import { AccessibilityInfo } from "react-native";
import * as Haptics from "expo-haptics";
import { useQueryClient } from "@tanstack/react-query";

import {
  spokenGroceryAmount,
  type GroceryAmountChoice,
} from "@/components/grocery-amount-utils";
import { useToast } from "@/context/ToastContext";
import {
  groceryListKey,
  useUpdateGroceryItemAmount,
} from "@/hooks/useGroceryList";
import { useHaptics } from "@/hooks/useHaptics";
import { MAX_GROCERY_AMOUNT } from "@shared/constants/grocery";
import {
  stepGroceryAmount,
  type GroceryAmountFields,
} from "@shared/lib/grocery-amount";
import type { GroceryListItem } from "@shared/schema";

/** Whether a step lands within what the list can hold. */
function withinGroceryCap(amount: { quantity: number; count: number }) {
  return (
    amount.quantity <= MAX_GROCERY_AMOUNT && amount.count <= MAX_GROCERY_AMOUNT
  );
}

/** Which of − and + a row's amount can take; neither without an amount. */
export function groceryStepsFrom(item: GroceryAmountFields) {
  const quantity = parseFloat(String(item.quantity ?? ""));
  if (!(quantity > 0)) return { less: false, more: false };
  // − stops at 1 (or at a smaller generated amount): nothing to take off.
  const less = stepGroceryAmount(item, -1);
  return {
    less: less.count !== (item.count ?? 1) || less.quantity !== quantity,
    more: withinGroceryCap(stepGroceryAmount(item, 1)),
  };
}

type Item = Pick<GroceryListItem, "id" | "name"> & GroceryAmountFields;

/** − / + and the Amount picker for one list's rows, felt and read out. */
export function useGroceryAmounts(listId: number) {
  const queryClient = useQueryClient();
  const haptics = useHaptics();
  const toast = useToast();
  const { mutate: update } = useUpdateGroceryItemAmount({
    onFailed: () => toast.error("Couldn't change the amount. Try again."),
  });

  const say = (name: string, amount: GroceryAmountFields) =>
    AccessibilityInfo.announceForAccessibility(
      `${name}, ${spokenGroceryAmount(amount) ?? ""}`,
    );

  const step = useCallback(
    (item: Item, direction: 1 | -1) => {
      // Step from the cache, which holds every earlier tap's amount, not
      // from the row as last drawn: quick taps can land before a re-render.
      const latest =
        queryClient
          .getQueryData<{ items: GroceryListItem[] }>(groceryListKey(listId))
          ?.items.find((i) => i.id === item.id) ?? item;
      const next = stepGroceryAmount(latest, direction);
      if (!withinGroceryCap(next)) return;
      haptics.selection();
      update({ listId, itemId: item.id, ...next });
      say(item.name, next);
    },
    [haptics, listId, queryClient, update],
  );

  /** A pick is also the item's usual amount (owner ruling E). */
  const pick = useCallback(
    (item: Item, amount: GroceryAmountChoice) => {
      haptics.impact(Haptics.ImpactFeedbackStyle.Light);
      update({ listId, itemId: item.id, ...amount, remember: true });
      say(item.name, amount);
    },
    [haptics, listId, update],
  );

  return { step, pick };
}
