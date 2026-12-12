// client/components/coach/blocks/useLivingCards.ts
/**
 * The reads behind the living cards (Coach roadmap T3), shared by the full
 * card and its pinned strip (M1) so the two can never disagree. Each reads
 * the same queries Home reads, so a log anywhere in the app updates both.
 */
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useDailySummary } from "@/hooks/useDailySummary";
import { useWeekCalories } from "@/hooks/useWeekCalories";
import { GOALS_QUERY_KEY } from "@/hooks/useCalorieGoal";
import { useLocalToday } from "@/hooks/useLocalToday";
import type {
  DayProgressBlock,
  WeekProgressBlock,
} from "@shared/schemas/coach-blocks";
import type { GoalsResponse } from "@/types/api";
import {
  dayProgressRows,
  dayProgressTitle,
  liveGoals,
  liveTotals,
  type DayProgressRow,
} from "./day-progress-utils";
import {
  liveWeek,
  weekBars,
  weekDates,
  weekSummary,
  weekTitle,
  type WeekBar,
} from "./week-progress-utils";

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

export interface WeekProgressView {
  title: string;
  bars: WeekBar[];
  summary: { text: string; goalAt: number };
  live: boolean;
}

export function useWeekProgress(block: WeekProgressBlock): WeekProgressView {
  const dates = useMemo(() => weekDates(block.endDate), [block.endDate]);
  const week = useWeekCalories(block.endDate);
  const goalsQuery = useQuery<GoalsResponse>({ queryKey: GOALS_QUERY_KEY });
  const today = useLocalToday();

  const liveCalories = liveWeek(week.data, week.isError, block.endDate);
  const liveGoal = liveGoals(goalsQuery.data)?.calories;
  // Live only when both reads came back and the latest of each worked;
  // otherwise the reply's week, all of it, so the caption is true.
  const live = !!liveCalories && !!liveGoal && !goalsQuery.isError;
  const calories =
    live && liveCalories ? liveCalories : block.snapshot.calories;
  const goal = live && liveGoal ? liveGoal : block.snapshot.calorieGoal;

  return {
    title: weekTitle(block.endDate, today),
    bars: weekBars(calories, goal, dates, today),
    summary: weekSummary(calories, goal, block.endDate === today),
    live,
  };
}
