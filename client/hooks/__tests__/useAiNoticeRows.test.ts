// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { AccessibilityInfo, AppState } from "react-native";

import { buildTimelineRows } from "@/components/coach/timeline-utils";
import * as log from "@/lib/ai-notice-log";
import { useAiNoticeRows } from "../useAiNoticeRows";

const HOUR = 60 * 60 * 1000;
const tz = "America/Edmonton";
const start = Date.parse("2026-12-16T17:00:00Z");
/** A chat of `count` messages, as the server stamped them. */
const chat = (count: number) =>
  buildTimelineRows(
    [
      Array.from({ length: count }, (_, i) => ({
        id: count - i,
        conversationId: 7,
        role: "user" as const,
        content: "hi",
        createdAt: new Date(start).toISOString(),
      })),
    ],
    new Date(start),
    tz,
  );
const base = {
  rows: chat(1),
  loaded: true,
  hasOlder: false,
  sending: false,
  visible: true,
  quiet: false,
  everyMs: 3 * HOUR,
  now: new Date(start),
  tz,
  past: null as Parameters<typeof useAiNoticeRows>[0]["past"],
};
const say = vi.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions");
const read = vi.spyOn(log, "readAiNotices");
const save = vi.spyOn(log, "saveAiNotices").mockImplementation(() => {});

async function open(props: Partial<typeof base> = {}) {
  const hook = renderHook((p: typeof base) => useAiNoticeRows(p), {
    initialProps: { ...base, ...props },
  });
  // The log is read, then the notice is due.
  await pass(0);
  await pass(0);
  return { ...hook, keys: () => hook.result.current.rows.map((r) => r.key) };
}
const pass = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

beforeEach(() => {
  vi.useFakeTimers({ now: start });
  say.mockClear();
  save.mockClear();
  read.mockResolvedValue([{ after: null, at: start }]);
});
afterEach(() => {
  vi.useRealTimers();
});

describe("useAiNoticeRows", () => {
  it("shows, says and writes down the first one on opening", async () => {
    read.mockResolvedValue([]);
    const { keys } = await open();
    expect(keys().at(-1)).toBe("ai-after-1");
    expect(save).toHaveBeenCalledWith([{ after: 1, at: start }]);
    expect(say).toHaveBeenCalledTimes(1);
    expect(say).toHaveBeenCalledWith("Your Coach is AI, not a person.", {
      queue: true,
    });
  });

  it("shows the next when its time comes, once for a chat left open", async () => {
    const { keys } = await open();
    await pass(3 * HOUR - 1);
    expect(keys()).not.toContain("ai-after-1");
    await pass(1);
    expect(keys().at(-1)).toBe("ai-after-1");
    await pass(7 * HOUR);
    expect(keys().filter((k) => k === "ai-after-1")).toHaveLength(1);
    expect(say).toHaveBeenCalledTimes(1);
  });

  it("is on time in a busy chat whose loaded part moves on", async () => {
    const { keys, rerender } = await open({ hasOlder: true });
    for (let n = 2; n <= 7; n++) {
      await pass(HOUR / 2 - 1000);
      // Only the newest message is still loaded.
      const rows = chat(n).slice(-1);
      rerender({ ...base, hasOlder: true, rows });
    }
    expect(keys()).toEqual(["msg-7"]);
    await pass(10_000);
    expect(keys()).toEqual(["msg-7", "ai-after-7"]);
  });

  it("holds it while a question is on its way, also when the app comes back", async () => {
    const heard = vi.spyOn(AppState, "addEventListener");
    const { keys, rerender } = await open({ sending: true });
    await pass(3 * HOUR);
    act(() => heard.mock.calls.forEach(([, hear]) => hear("active")));
    expect(keys()).not.toContain("ai-after-1");
    rerender({ ...base, rows: chat(3) });
    await pass(0);
    expect(keys().at(-1)).toBe("ai-after-3");
    heard.mockRestore();
  });

  it("stays put once a question follows, whatever the server's clock says", async () => {
    read.mockResolvedValue([]);
    const { keys, rerender } = await open();
    rerender({ ...base, rows: chat(2) });
    await pass(0);
    expect(keys().slice(-3)).toEqual(["msg-1", "ai-after-1", "msg-2"]);
  });

  it("catches up when the app comes back", async () => {
    const heard = vi.spyOn(AppState, "addEventListener");
    const { keys } = await open();
    // The phone slept: the clock moved on and the timers did not.
    vi.setSystemTime(start + 5 * HOUR);
    act(() => heard.mock.calls.forEach(([, hear]) => hear("active")));
    expect(keys().at(-1)).toBe("ai-after-1");
    heard.mockRestore();
  });

  it("does not count one nobody could see", async () => {
    read.mockResolvedValue([]);
    const { keys, rerender } = await open({ visible: false });
    expect(keys()).toEqual(["day-2026-12-16", "msg-1"]);
    expect(save).not.toHaveBeenCalled();
    rerender(base);
    await pass(0);
    expect(keys().at(-1)).toBe("ai-after-1");
  });

  it("does not count one that came due with the app in the background", async () => {
    Object.assign(AppState, { currentState: "background" });
    read.mockResolvedValue([]);
    await open();
    expect(save).not.toHaveBeenCalled();
    Object.assign(AppState, { currentState: "active" });
  });

  it("waits for the chat to load", async () => {
    read.mockResolvedValue([]);
    const { keys } = await open({ rows: [], loaded: false });
    expect(keys()).toEqual([]);
    expect(save).not.toHaveBeenCalled();
  });

  it("says nothing into the microphone, only after it", async () => {
    read.mockResolvedValue([]);
    const { keys, rerender } = await open({ quiet: true });
    expect(keys().at(-1)).toBe("ai-after-1");
    expect(say).not.toHaveBeenCalled();
    rerender(base);
    expect(say).toHaveBeenCalledTimes(1);
  });
});

describe("useAiNoticeRows in the past", () => {
  it("draws the past with its notices, and one due now outside the rows", async () => {
    read.mockResolvedValue([{ after: 1, at: start - 2 * HOUR }]);
    const past = { rows: chat(2), hasOlder: false, hasNewer: true };
    const hook = await open({ rows: chat(60), past });
    const drawn = ["day-2026-12-16", "msg-1", "ai-after-1", "msg-2"];
    expect(hook.keys()).toEqual(drawn);
    expect(hook.result.current.dueInPast).toBe(false);

    await pass(HOUR);
    expect(hook.keys()).toEqual(drawn);
    expect(hook.result.current.dueInPast).toBe(true);
    expect(say).toHaveBeenCalledTimes(1);
    // Written down where the chat stood: after the newest message.
    expect(save.mock.calls[0][0].at(-1)).toMatchObject({ after: 60 });

    hook.rerender({ ...base, rows: chat(60), past: null });
    await pass(0);
    expect(hook.result.current.dueInPast).toBe(false);
    expect(hook.keys().at(-1)).toBe("ai-after-60");
    // The next look at the past starts without it.
    hook.rerender({ ...base, rows: chat(60), past });
    expect(hook.result.current.dueInPast).toBe(false);
  });

  it("doesn't show the same one twice at the end of the past", async () => {
    read.mockResolvedValue([{ after: 2, at: start - 3 * HOUR }]);
    const past = { rows: chat(2), hasOlder: false, hasNewer: false };
    const hook = await open({ rows: chat(2), past });
    expect(hook.result.current.dueInPast).toBe(true);
    expect(hook.keys()).not.toContain("ai-after-2");
    hook.rerender({ ...base, rows: chat(2), past: null });
    expect(hook.keys().at(-1)).toBe("ai-after-2");
  });

  it("says it again when today's end already has one", async () => {
    read.mockResolvedValue([{ after: 60, at: start - 3 * HOUR }]);
    const past = { rows: chat(2), hasOlder: false, hasNewer: true };
    const hook = await open({ rows: chat(60), past });
    expect(hook.result.current.dueInPast).toBe(true);
    expect(say).toHaveBeenCalledTimes(1);
  });
});
