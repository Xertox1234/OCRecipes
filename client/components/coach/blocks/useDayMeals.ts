import { AccessibilityInfo } from "react-native";

import { useKitHaptics } from "@/components/kit/useKitHaptics";
import { useToast } from "@/context/ToastContext";
import { useLocalToday } from "@/hooks/useLocalToday";
import {
  useConfirmMealPlanItem,
  useUndoConfirmMealPlanItem,
} from "@/hooks/useMealPlan";
import type { DayLogBlock } from "@shared/schemas/coach-blocks";
import { dayLogRows, type DayLogRow } from "./day-log-utils";
import { useDayLogView, useSayFailed } from "./useLivingCards";

export const DAY_FAILED = "Your day didn't load.";

export interface DayMealsOptions {
  /** The local day, `YYYY-MM-DD`. */
  date: string;
  /** The numbers saved with the Coach's reply. */
  snapshot?: DayLogBlock["snapshot"];
  /** May log and undo; even then only on today's. */
  canAct?: boolean;
  /** "Log it" was tapped. */
  onLog?: () => void;
}

/**
 * A day's numbers and meals, and "Log it" and "Undo" for them, which go
 * straight to the server and never call the Coach. For the Today page
 * (`DayLog`) and the Coach's card (`DayCard`).
 */
export function useDayMeals({
  date,
  snapshot,
  canAct = false,
  onLog,
}: DayMealsOptions) {
  const isToday = date === useLocalToday();
  const haptic = useKitHaptics();
  const toast = useToast();
  const view = useDayLogView(date, snapshot);
  useSayFailed(view.status, DAY_FAILED);
  const rows = view.day
    ? dayLogRows(view.day.items, view.day.planned, canAct && isToday)
    : [];
  const sayFailed = (verb: string) => (id: number) => {
    const name = rows.find((row) => row.planItemId === id)?.name;
    haptic("error");
    toast.error(`Couldn't ${verb} ${name ?? "the meal"}. Try again.`);
  };
  const log = useConfirmMealPlanItem({ onError: sayFailed("log") });
  const undo = useUndoConfirmMealPlanItem({ onError: sayFailed("undo") });

  const act = (row: DayLogRow, id: number) => {
    const logging = row.action === "log";
    if (logging) onLog?.();
    (logging ? log : undo).mutate(id, {
      onSuccess: () => {
        haptic("success");
        AccessibilityInfo.announceForAccessibility(
          logging ? `Logged ${row.name}` : `${row.name} is planned again`,
        );
      },
    });
  };

  return {
    ...view,
    isToday,
    rows,
    act,
    // Only on numbers known to be current: the row may be done already.
    disabled: view.status !== "live" || log.isPending || undo.isPending,
  };
}
