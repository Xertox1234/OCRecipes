// client/components/coach/blocks/useLivingCards.ts
/**
 * The reads behind the living cards (Coach roadmap T3), shared by the full
 * card and its pinned strip (M1) so the two can never disagree. Each reads
 * the same queries Home reads, so a log anywhere in the app updates both.
 */
import { useEffect, useMemo } from "react";
import { AccessibilityInfo } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { useDailySummary } from "@/hooks/useDailySummary";
import { useDayLog } from "@/hooks/useDayLog";
import { useGroceryListDetail } from "@/hooks/useGroceryList";
import { useWeekPlan } from "@/hooks/useWeekPlan";
import { useWeekCalories } from "@/hooks/useWeekCalories";
import { GOALS_QUERY_KEY } from "@/hooks/useCalorieGoal";
import { useLocalToday } from "@/hooks/useLocalToday";
import { weekCardDays } from "./week-plan-utils";
import { ApiError } from "@/lib/api-error";
import { ErrorCode } from "@shared/constants/error-codes";
import type {
  DayLogBlock,
  DayProgressBlock,
  GroceryListBlock,
  WeekPlanBlock,
  WeekProgressBlock,
} from "@shared/schemas/coach-blocks";
import type { GroceryListItem } from "@shared/schema";
import type { GoalsResponse } from "@/types/api";
import {
  dayProgressRows,
  dayProgressTitle,
  liveGoals,
  liveTotals,
  type DayProgressRow,
} from "./day-progress-utils";
import {
  liveGroceryHead,
  savedGroceryHead,
  type GroceryHead,
} from "./grocery-list-utils";
import { datesTo, liveWeek } from "./week-progress-utils";

export interface DayProgressView {
  title: string;
  rows: DayProgressRow[];
  /** False: the reply's numbers, all of them, so "As of" is true. */
  live: boolean;
}

export function useDayProgress(block: DayProgressBlock): DayProgressView {
  const summary = useDailySummary(block.date);
  const goalsQuery = useQuery<GoalsResponse>({ queryKey: GOALS_QUERY_KEY });
  const today = useLocalToday();

  const totals = liveTotals(summary.data);
  const goals = liveGoals(goalsQuery.data);
  // Live only when both reads came back and the latest of each worked;
  // otherwise the reply's numbers, all of them, so the caption is true.
  const live = !!totals && !!goals && !summary.isError && !goalsQuery.isError;
  const rows =
    live && totals && goals
      ? dayProgressRows(totals, goals)
      : dayProgressRows(block.snapshot.totals, block.snapshot.goals);
  return { title: dayProgressTitle(block.date, today), rows, live };
}

export interface DayLogView {
  title: string;
  /** Null while there is nothing to show (`loading`, `failed`). */
  day: DayLogBlock["snapshot"] | null;
  /** "stale": a refresh failed, so the last numbers that loaded. "reply": the
   *  numbers saved with the Coach's reply, all of them. */
  status: "live" | "stale" | "reply" | "loading" | "failed";
  /** A read failed: offer `retry`. */
  failed: boolean;
  retry: () => void;
}

/**
 * A day's totals, goals and meals as they are now. Live only when the latest
 * of all three reads worked; after a failed refresh the totals may be from
 * another moment than the meals, so only a live day may be changed.
 */
export function useDayLogView(
  date: string,
  snapshot?: DayLogBlock["snapshot"],
): DayLogView {
  const summary = useDailySummary(date);
  const goalsQuery = useQuery<GoalsResponse>({ queryKey: GOALS_QUERY_KEY });
  const log = useDayLog(date);
  const today = useLocalToday();
  const title = dayProgressTitle(date, today);
  const reads = [summary, goalsQuery, log];
  const retry = () => reads.forEach((read) => void read.refetch());

  const totals = liveTotals(summary.data);
  const goals = liveGoals(goalsQuery.data);
  const failed = reads.some((read) => read.isError);
  if (totals && goals && log.data) {
    const { items, planned } = log.data;
    return {
      title,
      day: { totals, goals, items, planned },
      status: failed ? "stale" : "live",
      failed,
      retry,
    };
  }
  if (snapshot) {
    return { title, day: snapshot, status: "reply", failed, retry };
  }
  // Offline with nothing saved, the first read waits: not a load to watch.
  const waiting = reads.some((r) => r.isPending && r.fetchStatus === "paused");
  return {
    title,
    day: null,
    status: failed || waiting ? "failed" : "loading",
    failed: failed || waiting,
    retry,
  };
}

/** Tells a screen reader why a card has nothing to show, on both platforms. */
export function useSayFailed(
  status: DayLogView["status"] | "deleted",
  message: string,
) {
  useEffect(() => {
    if (status === "failed" || status === "deleted")
      AccessibilityInfo.announceForAccessibility(message);
  }, [status, message]);
}

export interface WeekPlanView {
  /** Null while there is nothing to show (`loading`, `failed`). */
  meals: WeekPlanBlock["snapshot"]["meals"] | null;
  /** As in `DayLogView`. */
  status: DayLogView["status"];
  failed: boolean;
  retry: () => void;
}

/**
 * The week's planned meals as they are now, else as the reply saved them.
 * Saved meals that are all past or eaten say nothing about the days ahead, so
 * they don't stand in for the read.
 */
export function useWeekPlanView(
  startDate: string,
  snapshot?: WeekPlanBlock["snapshot"],
): WeekPlanView {
  const read = useWeekPlan(startDate);
  const retry = () => void read.refetch();
  // Offline with nothing saved, the first read waits: not a load to watch.
  const failed =
    read.isError || (read.isPending && read.fetchStatus === "paused");
  if (read.data) {
    const status = failed ? "stale" : "live";
    return { meals: read.data.meals, status, failed, retry };
  }
  if (snapshot && weekCardDays(snapshot.meals, startDate).summary) {
    return { meals: snapshot.meals, status: "reply", failed, retry };
  }
  return { meals: null, status: failed ? "failed" : "loading", failed, retry };
}

export interface GroceryListView {
  /** Null while there is nothing to show (`loading`, `failed`, `deleted`). */
  head: GroceryHead | null;
  /** The loaded items, which may be changed; null for the reply's. */
  items: GroceryListItem[] | null;
  /** As in `DayLogView`, or the list is no longer there. */
  status: DayLogView["status"] | "deleted";
  failed: boolean;
  retry: () => void;
}

/** One grocery list as it is now, else as the reply saved it. */
export function useGroceryListView(
  listId: number,
  snapshot?: GroceryListBlock["snapshot"],
): GroceryListView {
  const read = useGroceryListDetail(listId);
  const none = { head: null, items: null };
  const retry = () => void read.refetch();
  // Before the items: a failed refresh keeps the last ones that loaded.
  if (
    read.error instanceof ApiError &&
    read.error.code === ErrorCode.NOT_FOUND
  ) {
    return { ...none, status: "deleted", failed: false, retry };
  }
  // Offline with nothing saved, the first read waits: not a load to watch.
  const failed =
    read.isError || (read.isPending && read.fetchStatus === "paused");
  if (read.data) {
    const status = failed ? "stale" : "live";
    const { items } = read.data;
    return { head: liveGroceryHead(read.data), items, status, failed, retry };
  }
  if (snapshot) {
    const head = savedGroceryHead(snapshot);
    return { head, items: null, status: "reply", failed, retry };
  }
  return { ...none, status: failed ? "failed" : "loading", failed, retry };
}

export interface WeekProgressView {
  /** The phone's day. */
  today: string;
  /** The seven days, oldest first, with each one's calories. */
  dates: string[];
  calories: number[];
  goal: number;
  /** Null without one, or until the goals load: the reply has none. */
  proteinGoal: number | null;
  live: boolean;
  /** The latest read didn't work, so these are the reply's numbers. */
  failed: boolean;
}

export function useWeekProgress(block: WeekProgressBlock): WeekProgressView {
  const dates = useMemo(() => datesTo(block.endDate, 7), [block.endDate]);
  const week = useWeekCalories(block.endDate);
  const goalsQuery = useQuery<GoalsResponse>({ queryKey: GOALS_QUERY_KEY });
  const today = useLocalToday();

  const calories = liveWeek(week.data, week.isError, block.endDate);
  const goals = liveGoals(goalsQuery.data);
  // Offline with nothing saved, a first read waits: not a load to watch.
  const failed = [week, goalsQuery].some(
    (read) => read.isError || (read.isPending && read.fetchStatus === "paused"),
  );
  const rest = { today, dates, proteinGoal: goals?.protein || null, failed };
  // Live only when both reads came back and the latest of each worked;
  // otherwise the reply's week, all of it, so the caption is true.
  return calories && goals && !failed
    ? { ...rest, calories, goal: goals.calories, live: true }
    : {
        ...rest,
        calories: block.snapshot.calories,
        goal: block.snapshot.calorieGoal,
        live: false,
      };
}
