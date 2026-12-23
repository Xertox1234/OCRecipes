import { describe, expect, it } from "vitest";
import type { CoachBlock } from "@shared/schemas/coach-blocks";
import { todayLine, todayLineHidden, todayLogReply } from "../today-line-utils";

const totals = { calories: 1155, protein: 60, carbs: 145, fat: 38 };
const goals = { calories: 2100, protein: 130, carbs: 230, fat: 70 };
const dayLog = (date: string): CoachBlock => ({
  type: "day_log",
  date,
  snapshot: { totals, goals, items: [], planned: [] },
});

describe("todayLine", () => {
  it("gives the calories against the goal", () => {
    expect(todayLine(totals, goals)).toEqual({
      amount: "1,155 / 2,100 cal",
      fraction: 0.55,
      spoken: "Today, 1,155 of 2,100 calories",
    });
  });

  it("fills the bar and no further over the goal", () => {
    const over = todayLine({ ...totals, calories: 2500 }, goals);
    expect(over.amount).toBe("2,500 / 2,100 cal");
    expect(over.fraction).toBe(1);
  });

  it("shows the amount alone without a goal", () => {
    expect(todayLine(totals, { ...goals, calories: 0 })).toEqual({
      amount: "1,155 cal",
      fraction: null,
      spoken: "Today, 1,155 calories",
    });
  });
});

describe("todayLogReply", () => {
  const today = "2026-12-22";
  const blocks = new Map([
    [4, [dayLog(today)]],
    [7, [dayLog("2026-12-21")]],
  ]);

  it("is the newest reply when it holds today's day log", () => {
    expect(todayLogReply(4, blocks, today)).toBe(4);
  });

  it("is nothing for another day's log, no log or no reply", () => {
    expect(todayLogReply(7, blocks, today)).toBeNull();
    expect(todayLogReply(9, blocks, today)).toBeNull();
    expect(todayLogReply(null, blocks, today)).toBeNull();
  });

  // An older reply's log is a one-line receipt. Opened again by hand it is
  // drawn in full, but only its row knows: the line stays, a small overlap.
  it("does not count a day log on an older reply", () => {
    expect(todayLogReply(9, new Map([[4, [dayLog(today)]]]), today)).toBeNull();
  });
});

describe("todayLineHidden", () => {
  const atEnd = {
    loading: false,
    cooking: false,
    dayLogReplyId: 4,
    awayFromEnd: false,
    turnLive: false,
    dayLogVisible: false,
  };

  it("shows in an empty chat, where the list never reports", () => {
    expect(todayLineHidden({ ...atEnd, dayLogReplyId: null })).toBe(false);
  });

  it("makes room for the recipe being cooked", () => {
    const state = { ...atEnd, dayLogReplyId: null };
    expect(todayLineHidden({ ...state, cooking: true })).toBe(true);
  });

  it("stays away on opening to the day log, before the list reports", () => {
    expect(todayLineHidden({ ...atEnd, loading: true })).toBe(true);
    expect(todayLineHidden(atEnd)).toBe(true);
  });

  // The running turn is drawn below the newest saved reply.
  it("follows the day log while a new answer pushes it up", () => {
    const live = { ...atEnd, turnLive: true };
    expect(todayLineHidden({ ...live, dayLogVisible: true })).toBe(true);
    expect(todayLineHidden(live)).toBe(false);
  });

  it("follows the day log once scrolled back", () => {
    const away = { ...atEnd, awayFromEnd: true };
    expect(todayLineHidden({ ...away, dayLogVisible: true })).toBe(true);
    expect(todayLineHidden(away)).toBe(false);
  });
});
