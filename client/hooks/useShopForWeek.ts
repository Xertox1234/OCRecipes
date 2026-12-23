import { useRef, useState } from "react";
import { AccessibilityInfo } from "react-native";
import { onlineManager } from "@tanstack/react-query";

import { useToast } from "@/context/ToastContext";
import {
  useCreateGroceryList,
  useDeleteGroceryList,
} from "@/hooks/useGroceryList";
import { ApiError } from "@/lib/api-error";
import { lastPlanDay } from "@/components/coach/full-week-utils";
import { ErrorCode } from "@shared/constants/error-codes";

export interface WeekShopping {
  /** The list last made here; `meals` says which meals it was made for. */
  list: { id: number; count: number; meals: string; undone: boolean } | null;
  making: boolean;
  undoing: boolean;
  shop: (startDate: string, meals: string) => void;
  open: () => void;
  undo: () => void;
}

/** "12 items" */
export const itemCount = (count: number) =>
  `${count} ${count === 1 ? "item" : "items"}`;

function whyNot(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === ErrorCode.LIMIT_REACHED) {
      return "This week needs too many items for one list. Choose fewer days in Groceries.";
    }
    // How the server refuses a 51st list.
    if (error.status === 400) {
      return "Couldn't make that list. If you have 50 lists, delete one first.";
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
  // Every failure is said here.
  const create = useCreateGroceryList({ silentError: true });
  const remove = useDeleteGroceryList({ silentError: true });
  const [list, setList] = useState<WeekShopping["list"]>(null);
  const [working, setWorking] = useState<"making" | "undoing" | null>(null);
  // A second quick tap comes before the render that disables the button.
  const busy = useRef(false);

  const run = async (kind: "making" | "undoing", work: () => Promise<void>) => {
    if (busy.current) return;
    busy.current = true;
    setWorking(kind);
    await work();
    busy.current = false;
    setWorking(null);
  };

  const make = async (startDate: string, meals: string) => {
    try {
      const made = await create.mutateAsync({
        startDate,
        endDate: lastPlanDay(startDate),
      });
      const count = made.items.length;
      if (count === 0) {
        // The server makes the list all the same.
        await remove.mutateAsync(made.id).catch(() => {});
        toast.info(
          "Nothing to shop for: these meals have no ingredients saved.",
        );
        return;
      }
      setList({ id: made.id, count, meals, undone: false });
      AccessibilityInfo.announceForAccessibility(
        `Grocery list made, ${itemCount(count)}`,
      );
    } catch (error) {
      toast.error(whyNot(error));
    }
  };

  const takeBack = async (id: number) => {
    try {
      await remove.mutateAsync(id);
    } catch (error) {
      // 404: deleted in Groceries already.
      if (!(error instanceof ApiError && error.status === 404)) {
        toast.error("Couldn't undo the grocery list. Try again.");
        return;
      }
    }
    setList((now) => now && { ...now, undone: true });
  };

  // Sent offline, either would wait and run once back online, unasked.
  const online = (what: string) => {
    if (onlineManager.isOnline()) return true;
    toast.error(`You're offline. Connect to ${what} a grocery list.`);
    return false;
  };

  return {
    list,
    making: working === "making",
    undoing: working === "undoing",
    shop: (startDate, meals) => {
      if (online("make")) void run("making", () => make(startDate, meals));
    },
    open: () => {
      if (list) onOpen(list.id);
    },
    undo: () => {
      if (list && online("undo")) void run("undoing", () => takeBack(list.id));
    },
  };
}
