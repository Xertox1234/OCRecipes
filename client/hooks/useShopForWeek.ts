import { useRef, useState } from "react";
import { AccessibilityInfo } from "react-native";
import { onlineManager, useQueryClient } from "@tanstack/react-query";

import { useToast } from "@/context/ToastContext";
import {
  useCreateGroceryList,
  useDeleteGroceryList,
  useGroceryListDetail,
  useGroceryLists,
} from "@/hooks/useGroceryList";
import { ApiError } from "@/lib/api-error";
import { apiRequest } from "@/lib/query-client";
import { lastPlanDay } from "@/components/coach/full-week-utils";
import { ErrorCode } from "@shared/constants/error-codes";
import type { GroceryListItem } from "@shared/schema";

export interface WeekShopping {
  /** The list last made here; null once it is deleted in Groceries. */
  list: {
    id: number;
    count: number;
    /** The meals it was made for (`shoppingKey`). */
    meals: string;
    undone: boolean;
    /** Seen on its own screen, where it can be changed. */
    opened: boolean;
  } | null;
  making: boolean;
  undoing: boolean;
  shop: (startDate: string, meals: string) => void;
  open: () => void;
  /** False when it did not begin (offline, or busy). */
  undo: () => boolean;
}

/** "12 items" */
export const itemCount = (count: number) =>
  `${count} ${count === 1 ? "item" : "items"}`;

/** What a list holds, whatever the order: Undo is only for one untouched. */
const contents = (items: readonly GroceryListItem[]) =>
  items
    .map((i) => [i.id, i.quantity, i.count, i.isChecked].join(":"))
    .sort()
    .join();

function whyNot(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === ErrorCode.LIMIT_REACHED) {
      return "This week needs too many items for one list. Choose fewer days in Groceries.";
    }
    if (error.code === ErrorCode.GROCERY_LISTS_FULL) {
      return "You have 50 grocery lists, the most you can keep. Delete one in Groceries first.";
    }
  }
  return "Couldn't make the grocery list. Try again.";
}

/**
 * "Shop for it" on the week card (Coach v2 Phase 4): makes a grocery list from
 * the seven days and can undo it. For the Coach home, not the card: the
 * timeline unmounts a card that is scrolled away, and Undo with it.
 */
export function useShopForWeek(onOpen: (listId: number) => void): WeekShopping {
  const toast = useToast();
  const queryClient = useQueryClient();
  // Every failure is said here.
  const create = useCreateGroceryList({ silentError: true });
  const remove = useDeleteGroceryList({ silentError: true });
  const [made, setMade] = useState<{
    id: number;
    count: number;
    meals: string;
    undone: boolean;
    at: number;
    contents: string;
  } | null>(null);
  const lists = useGroceryLists({ enabled: !!made && !made.undone });
  const opened = useGroceryListDetail(made?.id ?? 0, { enabled: false });
  // Lists read before this one was made don't have it either.
  const deleted =
    !!made &&
    !made.undone &&
    lists.dataUpdatedAt > made.at &&
    !lists.data?.some(({ id }) => id === made.id);
  const list: WeekShopping["list"] =
    made && !deleted
      ? {
          id: made.id,
          count: made.count,
          meals: made.meals,
          undone: made.undone,
          opened: opened.data !== undefined,
        }
      : null;
  const [working, setWorking] = useState<"making" | "undoing" | null>(null);
  // A second quick tap comes before the render that disables the button.
  const busy = useRef(false);

  const run = async (kind: "making" | "undoing", work: () => Promise<void>) => {
    busy.current = true;
    setWorking(kind);
    AccessibilityInfo.announceForAccessibility(
      kind === "making"
        ? "Making your grocery list"
        : "Undoing the grocery list",
    );
    await work();
    busy.current = false;
    setWorking(null);
  };

  const make = async (startDate: string, meals: string) => {
    try {
      const created = await create.mutateAsync({
        startDate,
        endDate: lastPlanDay(startDate),
        skipEaten: true,
      });
      const count = created.items.length;
      if (count === 0) {
        // The server makes the list all the same.
        await remove.mutateAsync(created.id).catch(() => {});
        toast.info(
          "Nothing to shop for: these meals have no ingredients saved.",
        );
        return;
      }
      setMade({
        id: created.id,
        count,
        meals,
        undone: false,
        at: Date.now(),
        contents: contents(created.items),
      });
      AccessibilityInfo.announceForAccessibility(
        `Grocery list made, ${itemCount(count)}`,
      );
    } catch (error) {
      toast.error(whyNot(error));
    }
  };

  const takeBack = async (id: number, untouched: string) => {
    try {
      // The Coach or a recipe can have added to it without opening it.
      const res = await apiRequest("GET", `/api/meal-plan/grocery-lists/${id}`);
      const current = await res.json();
      if (contents(current.items) !== untouched) {
        // Now it counts as opened, so Undo goes.
        queryClient.setQueryData(["/api/meal-plan/grocery-lists", id], current);
        toast.info(
          "This list has changed since, so it was kept. You can delete it in Groceries.",
        );
        return;
      }
      await remove.mutateAsync(id);
    } catch (error) {
      // 404: deleted in Groceries already.
      if (!(error instanceof ApiError && error.status === 404)) {
        toast.error("Couldn't undo the grocery list. Try again.");
        return;
      }
    }
    setMade((now) => now && { ...now, undone: true });
  };

  // Sent offline, either would wait and run once back online, unasked.
  const free = (what: string) => {
    if (busy.current) return false;
    if (onlineManager.isOnline()) return true;
    toast.error(`You're offline. Connect to ${what} a grocery list.`);
    return false;
  };

  return {
    list,
    making: working === "making",
    undoing: working === "undoing",
    shop: (startDate, meals) => {
      if (free("make")) void run("making", () => make(startDate, meals));
    },
    open: () => {
      if (list) onOpen(list.id);
    },
    undo: () => {
      if (!made || !free("undo")) return false;
      void run("undoing", () => takeBack(made.id, made.contents));
      return true;
    },
  };
}
