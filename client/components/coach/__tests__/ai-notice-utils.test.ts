import { describe, expect, it } from "vitest";

import type { ShownAiNotice } from "@/lib/ai-notice-log";
import {
  aiNoticeEveryMs,
  msUntilAiNotice,
  withAiNotices,
} from "../ai-notice-utils";
import { type TimelineMessage, buildTimelineRows } from "../timeline-utils";

const HOUR = 60 * 60 * 1000;
const tz = "America/Edmonton";

const msg = (id: number, createdAt: string): TimelineMessage => ({
  id,
  conversationId: 7,
  role: "user",
  content: `m${id}`,
  createdAt,
});
const shownAt = (after: number | null, at: string): ShownAiNotice => ({
  after,
  at: Date.parse(at),
});

/** Messages oldest first, as the chat reads. */
function drawn(
  messages: TimelineMessage[],
  shown: ShownAiNotice[],
  { hasOlder = false, hasNewer = false, now = "2026-12-16T19:00:00Z" } = {},
) {
  const at = new Date(now);
  const rows = buildTimelineRows([[...messages].reverse()], at, tz);
  return withAiNotices(rows, shown, hasOlder, at, tz, hasNewer);
}
const keys = (...args: Parameters<typeof drawn>) =>
  drawn(...args).map((r) => r.key);

describe("aiNoticeEveryMs", () => {
  it("is three hours, and one for a person known to be under 18", () => {
    expect(aiNoticeEveryMs(false)).toBe(3 * HOUR);
    expect(aiNoticeEveryMs(undefined)).toBe(3 * HOUR);
    expect(aiNoticeEveryMs(true)).toBe(HOUR);
  });
});

describe("msUntilAiNotice", () => {
  it("is due with none shown, then counts from the last one", () => {
    expect(msUntilAiNotice([], 5, 3 * HOUR)).toBe(0);
    const shown = [
      { after: null, at: 0 },
      { after: 4, at: HOUR },
    ];
    expect(msUntilAiNotice(shown, 2 * HOUR, 3 * HOUR)).toBe(2 * HOUR);
    expect(msUntilAiNotice(shown, 4 * HOUR, 3 * HOUR)).toBe(0);
    expect(msUntilAiNotice(shown, 9 * HOUR, 3 * HOUR)).toBe(0);
  });

  it("is due when the phone's clock was set back", () => {
    expect(msUntilAiNotice([{ after: 1, at: 9 * HOUR }], HOUR, 3 * HOUR)).toBe(
      0,
    );
  });
});

describe("withAiNotices", () => {
  const two = [msg(3, "2026-12-16T15:00:00Z"), msg(5, "2026-12-16T18:00:00Z")];

  it("puts each one where it was shown", () => {
    const shown = [
      shownAt(null, "2026-12-16T14:59:00Z"),
      shownAt(3, "2026-12-16T17:59:00Z"),
      shownAt(5, "2026-12-16T21:00:00Z"),
    ];
    expect(keys(two, shown)).toEqual([
      "day-2026-12-16",
      "ai-after-start",
      "msg-3",
      "ai-after-3",
      "msg-5",
      "ai-after-5",
    ]);
  });

  it("keeps its place when the message before it is gone", () => {
    expect(keys(two, [shownAt(4, "2026-12-16T17:59:00Z")])).toEqual([
      "day-2026-12-16",
      "msg-3",
      "ai-after-4",
      "msg-5",
    ]);
  });

  it("draws one, not two, between the same messages", () => {
    const shown = [
      shownAt(3, "2026-12-16T16:00:00Z"),
      shownAt(4, "2026-12-16T17:00:00Z"),
    ];
    expect(keys(two, shown)).toEqual([
      "day-2026-12-16",
      "msg-3",
      "ai-after-4",
      "msg-5",
    ]);
  });

  it("leaves out those above the loaded messages while there are older ones", () => {
    const shown = [shownAt(1, "2026-12-15T15:00:00Z")];
    expect(keys(two, shown, { hasOlder: true })).toEqual([
      "day-2026-12-16",
      "msg-3",
      "msg-5",
    ]);
  });

  it("puts one shown on a new day under that day", () => {
    const rows = drawn(
      [msg(1, "2026-12-15T17:00:00Z")],
      [shownAt(1, "2026-12-16T17:00:00Z")],
    );
    expect(rows.slice(-2)).toEqual([
      { kind: "day", key: "day-2026-12-16", day: "2026-12-16", label: "Today" },
      { kind: "notice", key: "ai-after-1", day: "2026-12-16" },
    ]);
  });

  it("stays under the last day when the phone's clock is behind the server's", () => {
    // The message is just past local midnight, the notice just before it.
    const messages = [
      msg(1, "2026-12-15T17:00:00Z"),
      msg(2, "2026-12-16T07:00:30Z"),
    ];
    const rows = drawn(messages, [shownAt(2, "2026-12-16T06:59:00Z")]);
    expect(rows.map((r) => r.key)).toEqual([
      "day-2026-12-15",
      "msg-1",
      "day-2026-12-16",
      "msg-2",
      "ai-after-2",
    ]);
    expect(rows.at(-1)?.day).toBe("2026-12-16");
  });

  it("is there before the very first question", () => {
    expect(keys([], [shownAt(null, "2026-12-16T17:00:00Z")])).toEqual([
      "day-2026-12-16",
      "ai-after-start",
    ]);
  });
});

describe("withAiNotices in the past", () => {
  it("leaves out a notice that belongs after messages not loaded yet", () => {
    const messages = [
      msg(1, "2026-12-16T17:00:00Z"),
      msg(2, "2026-12-16T17:01:00Z"),
    ];
    const shown = [
      shownAt(1, "2026-12-16T17:00:30Z"),
      shownAt(50, "2026-12-16T18:00:00Z"),
    ];
    const at = (hasNewer: boolean) =>
      keys(messages, shown, { hasNewer }).filter((k) => k.startsWith("ai-"));
    expect(at(true)).toEqual(["ai-after-1"]);
    expect(at(false)).toEqual(["ai-after-1", "ai-after-50"]);
  });
});
