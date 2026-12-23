/**
 * The docked "Today" line of the new Coach home (Coach v2 Phase 4, step 3).
 * Spec: docs/superpowers/specs/2026-12-22-coach-v2-phase4-mini-apps-design.md
 */
import type { CoachBlock, DayTotals } from "@shared/schemas/coach-blocks";
import { dayLogHead } from "./blocks/day-log-utils";

export interface TodayLine {
  /** "1,155 / 2,100 cal" */
  amount: string;
  /** How full the bar is, 0 to 1; null without a goal: no bar. */
  fraction: number | null;
  spoken: string;
}

export function todayLine(totals: DayTotals, goals: DayTotals): TodayLine {
  // The day log's own figures, so the line and the card cannot disagree.
  const { calories, goal, fraction, spoken } = dayLogHead(totals, goals);
  return {
    amount: goal
      ? `${calories} / ${goal.replace(/^of /, "")} cal`
      : `${calories} cal`,
    fraction: goal ? fraction : null,
    spoken: `Today, ${spoken}`,
  };
}

/** The day could not be read: still the way in, where Try again is. */
export const TODAY_LINE_FAILED: TodayLine = {
  amount: "Couldn't load",
  fraction: null,
  spoken: "Today, couldn't load",
};

/**
 * The reply that draws today's day log in full: the newest one, if it holds
 * it. Older replies fold theirs to a receipt.
 */
export function todayLogReply(
  liveReplyId: number | null,
  blocks: ReadonlyMap<number, readonly CoachBlock[]>,
  today: string,
): number | null {
  if (liveReplyId === null) return null;
  const has = blocks
    .get(liveReplyId)
    ?.some((block) => block.type === "day_log" && block.date === today);
  return has ? liveReplyId : null;
}

/**
 * Hidden while today's day log is on screen: both say the same. At the end of
 * the chat the newest reply is on screen, known before the list reports it,
 * so the line does not flash on first. Not while a turn runs: that is drawn
 * below the newest reply and pushes it up. While the chat loads, nobody knows
 * yet.
 */
export function todayLineHidden(state: {
  loading: boolean;
  /** A recipe is being cooked: its bar has that place. */
  cooking: boolean;
  /** The reply that draws today's day log (`todayLogReply`). */
  dayLogReplyId: number | null;
  awayFromEnd: boolean;
  /** A question is out and its answer not yet in the timeline. */
  turnLive: boolean;
  /** The list reports that reply on screen. */
  dayLogVisible: boolean;
}): boolean {
  if (state.loading || state.cooking) return true;
  if (state.dayLogReplyId === null) return false;
  const atNewestReply = !state.awayFromEnd && !state.turnLive;
  return atNewestReply || state.dayLogVisible;
}
