import { describe, expect, it } from "vitest";
import {
  splitFinished,
  startCookTimer,
  timerSecondsLeft,
  toggleCookTimer,
} from "../chat-cook-timers";

const T0 = 1_000_000;
const start = () =>
  startCookTimer("3:0", { seconds: 480, label: "8 min" }, 3, T0);

describe("chat cook timers", () => {
  it("counts down from the clock", () => {
    const timer = start();
    expect(timerSecondsLeft(timer, T0)).toBe(480);
    expect(timerSecondsLeft(timer, T0 + 78_000)).toBe(402);
    expect(timerSecondsLeft(timer, T0 + 999_000)).toBe(0);
  });

  it("stands still while paused, and carries on from there", () => {
    const paused = toggleCookTimer(start(), T0 + 78_000);
    expect(timerSecondsLeft(paused, T0 + 500_000)).toBe(402);
    const running = toggleCookTimer(paused, T0 + 500_000);
    expect(timerSecondsLeft(running, T0 + 500_000)).toBe(402);
    expect(timerSecondsLeft(running, T0 + 502_000)).toBe(400);
  });

  it("loses no time over many quick pauses", () => {
    let timer = start();
    for (let i = 0; i < 20; i++) timer = toggleCookTimer(timer, T0 + 400);
    expect(timerSecondsLeft(timer, T0 + 400)).toBe(480);
    expect(timerSecondsLeft(timer, T0 + 1_000)).toBe(479);
  });

  it("does not pause one that has already ended", () => {
    const timer = start();
    expect(toggleCookTimer(timer, T0 + 480_000)).toBe(timer);
  });

  it("splits off the ended ones, and never a paused one", () => {
    const ended = start();
    const paused = { ...toggleCookTimer(start(), T0 + 1_000), id: "4:0" };
    const later = startCookTimer(
      "5:0",
      { seconds: 3600, label: "1 hr" },
      5,
      T0,
    );
    expect(splitFinished([ended, paused, later], T0 + 480_000)).toEqual({
      finished: [ended],
      left: [paused, later],
    });
  });
});
