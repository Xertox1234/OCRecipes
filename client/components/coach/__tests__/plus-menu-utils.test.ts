// @vitest-environment jsdom
// (jsdom supplies requestAnimationFrame for the fake timers to take over.)
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FOLLOW_MS, followFor } from "../plus-menu-utils";

// Owner's Samsung, 2026-12-15: with the keyboard open, a tap on "+" closed
// the keyboard and the menu stayed where the box had been. Android reports
// the keyboard gone before the box has moved, so one measure reads the old
// spot: the menu has to keep measuring while the box settles.
describe("followFor", () => {
  beforeEach(() => {
    vi.useFakeTimers({
      toFake: ["requestAnimationFrame", "cancelAnimationFrame", "Date"],
    });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("measures at once, then on every frame while the box settles", () => {
    const measure = vi.fn();
    followFor(measure);
    expect(measure).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(100);
    expect(measure.mock.calls.length).toBeGreaterThan(3);
  });

  it("stops by itself once the box has had time to settle", () => {
    const measure = vi.fn();
    followFor(measure);
    vi.advanceTimersByTime(FOLLOW_MS + 100);
    const settled = measure.mock.calls.length;
    vi.advanceTimersByTime(1000);
    expect(measure).toHaveBeenCalledTimes(settled);
  });

  it("stops at once when cancelled (the menu closed)", () => {
    const measure = vi.fn();
    const cancel = followFor(measure);
    cancel();
    vi.advanceTimersByTime(FOLLOW_MS);
    expect(measure).toHaveBeenCalledTimes(1);
  });
});
