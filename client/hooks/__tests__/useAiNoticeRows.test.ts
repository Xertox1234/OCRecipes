// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { AccessibilityInfo, AppState } from "react-native";

import { buildTimelineRows } from "@/components/coach/timeline-utils";
import { useAiNoticeRows } from "../useAiNoticeRows";

const HOUR = 60 * 60 * 1000;
const tz = "America/Edmonton";
const start = Date.parse("2026-12-16T17:00:00Z");
const rows = buildTimelineRows(
  [
    [
      {
        id: 1,
        conversationId: 7,
        role: "user",
        content: "hi",
        createdAt: new Date(start).toISOString(),
      },
    ],
  ],
  new Date(start),
  tz,
);
const base = {
  rows,
  loaded: true,
  hasOlder: false,
  sending: false,
  focused: true,
  everyMs: 3 * HOUR,
  tz,
};
const say = vi.spyOn(AccessibilityInfo, "announceForAccessibility");

function open(props: Partial<typeof base> = {}) {
  const hook = renderHook((p: typeof base) => useAiNoticeRows(p), {
    initialProps: { ...base, ...props },
  });
  return { ...hook, keys: () => hook.result.current.map((r) => r.key) };
}

beforeEach(() => {
  vi.useFakeTimers({ now: start + 60_000 });
  say.mockClear();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("useAiNoticeRows", () => {
  it("shows the next notice when its time comes, and says it once", () => {
    const { keys } = open();
    expect(keys()).not.toContain("ai-after-1");
    act(() => {
      vi.advanceTimersByTime(3 * HOUR - 61_000);
    });
    expect(keys()).not.toContain("ai-after-1");
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(keys().at(-1)).toBe("ai-after-1");
    act(() => {
      vi.advanceTimersByTime(4 * HOUR);
    });
    expect(say).toHaveBeenCalledTimes(1);
    expect(say).toHaveBeenCalledWith("Your Coach is AI, not a person.");
  });

  it("holds it while a question is on its way", () => {
    const { keys, rerender } = open({ sending: true });
    act(() => {
      vi.advanceTimersByTime(3 * HOUR);
    });
    expect(keys()).not.toContain("ai-after-1");
    rerender(base);
    act(() => {
      vi.advanceTimersByTime(0);
    });
    expect(keys().at(-1)).toBe("ai-after-1");
  });

  it("catches up when the app comes back", () => {
    const heard = vi.spyOn(AppState, "addEventListener");
    const { keys } = open();
    // The phone slept: the clock moved on and the timers did not.
    vi.setSystemTime(start + 5 * HOUR);
    act(() => {
      heard.mock.calls.forEach(([, hear]) => hear("active"));
    });
    expect(keys().at(-1)).toBe("ai-after-1");
    heard.mockRestore();
  });

  it("claims nothing until the chat is read", () => {
    const { keys } = open({ rows: [], loaded: false });
    expect(keys()).toEqual([]);
    expect(say).not.toHaveBeenCalled();
  });

  it("does not speak over another screen", () => {
    vi.setSystemTime(start + 5 * HOUR);
    const { keys, rerender } = open({ focused: false });
    expect(keys().at(-1)).toBe("ai-after-1");
    expect(say).not.toHaveBeenCalled();
    rerender(base);
    expect(say).toHaveBeenCalledTimes(1);
  });
});
