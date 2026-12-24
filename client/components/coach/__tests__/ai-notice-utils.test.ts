import { describe, expect, it } from "vitest";

import { aiNoticeEveryMs, withAiNotices } from "../ai-notice-utils";
import { type TimelineMessage, buildTimelineRows } from "../timeline-utils";

const tz = "America/Edmonton";
const EVERY = aiNoticeEveryMs(false);

const msg = (
  id: number,
  createdAt: string,
  role: "user" | "assistant" = "user",
): TimelineMessage => ({
  id,
  conversationId: 7,
  role,
  content: `m${id}`,
  createdAt,
});

/** Messages oldest first, as the chat reads, seen at `at`. */
function seen(
  messages: TimelineMessage[],
  at: string,
  every = EVERY,
  hasOlder = false,
) {
  const now = new Date(at);
  const rows = buildTimelineRows([[...messages].reverse()], now, tz);
  const out = withAiNotices(rows, now, every, tz, hasOlder);
  return { ...out, keys: out.rows.map((r) => r.key) };
}

describe("aiNoticeEveryMs", () => {
  it("is three hours, and one for a person known to be under 18", () => {
    expect(aiNoticeEveryMs(false)).toBe(3 * 60 * 60 * 1000);
    expect(aiNoticeEveryMs(undefined)).toBe(3 * 60 * 60 * 1000);
    expect(aiNoticeEveryMs(true)).toBe(60 * 60 * 1000);
  });
});

describe("withAiNotices", () => {
  it("opens the chat's first sitting, under the day", () => {
    const out = seen(
      [
        msg(1, "2026-12-16T17:00:00Z"),
        msg(2, "2026-12-16T17:01:00Z", "assistant"),
      ],
      "2026-12-16T17:02:00Z",
    );
    expect(out.keys).toEqual([
      "day-2026-12-16",
      "ai-after-start",
      "msg-1",
      "msg-2",
    ]);
    expect(out.due).toBe(false);
    expect(out.nextAt).toBe(Date.parse("2026-12-16T20:00:00Z"));
  });

  it("claims no start while older messages are still to load", () => {
    const out = seen(
      [msg(8, "2026-12-16T15:00:00Z"), msg(9, "2026-12-16T18:00:00Z")],
      "2026-12-16T18:01:00Z",
      EVERY,
      true,
    );
    expect(out.keys).toEqual([
      "day-2026-12-16",
      "msg-8",
      "ai-after-8",
      "msg-9",
    ]);
  });

  it("opens each later sitting", () => {
    const out = seen(
      [msg(1, "2026-12-16T15:00:00Z"), msg(2, "2026-12-16T18:00:00Z")],
      "2026-12-16T18:01:00Z",
    );
    expect(out.keys).toEqual([
      "day-2026-12-16",
      "ai-after-start",
      "msg-1",
      "ai-after-1",
      "msg-2",
    ]);
  });

  it("comes back during a long sitting, before a question and never before its answer", () => {
    const out = seen(
      [
        msg(1, "2026-12-16T15:00:00Z"),
        msg(2, "2026-12-16T16:30:00Z"),
        msg(3, "2026-12-16T17:59:59Z"),
        msg(4, "2026-12-16T18:00:05Z", "assistant"),
        msg(5, "2026-12-16T18:01:00Z"),
      ],
      "2026-12-16T18:02:00Z",
    );
    expect(out.keys.filter((k) => k.startsWith("ai"))).toEqual([
      "ai-after-start",
      "ai-after-4",
    ]);
    expect(out.keys.indexOf("ai-after-4")).toBe(out.keys.indexOf("msg-5") - 1);
  });

  it("comes every hour when asked to", () => {
    const out = seen(
      [msg(1, "2026-12-16T15:00:00Z"), msg(2, "2026-12-16T16:00:00Z")],
      "2026-12-16T16:01:00Z",
      aiNoticeEveryMs(true),
    );
    expect(out.keys).toContain("ai-after-1");
  });

  it("waits at the end of the chat when due, and keeps its place once a question follows", () => {
    const before = [msg(1, "2026-12-16T15:00:00Z")];
    const waiting = seen(before, "2026-12-16T18:00:00Z");
    expect(waiting.keys.at(-1)).toBe("ai-after-1");
    expect(waiting.due).toBe(true);
    expect(waiting.nextAt).toBeNull();

    const sent = seen(
      [...before, msg(2, "2026-12-16T18:05:00Z")],
      "2026-12-16T18:05:01Z",
    );
    expect(sent.keys.slice(-2)).toEqual(["ai-after-1", "msg-2"]);
  });

  it("puts a waiting notice under Today on a new day", () => {
    const out = seen([msg(1, "2026-12-15T17:00:00Z")], "2026-12-16T17:00:00Z");
    expect(out.keys.slice(-2)).toEqual(["day-2026-12-16", "ai-after-1"]);
    expect(out.rows.at(-2)).toMatchObject({ kind: "day", label: "Today" });
  });

  it("is there before the very first question", () => {
    const out = seen([], "2026-12-16T17:00:00Z");
    expect(out.keys).toEqual(["day-2026-12-16", "ai-after-start"]);
    expect(out.due).toBe(true);
  });
});
