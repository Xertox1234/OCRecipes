import { describe, expect, it } from "vitest";

import {
  type TimelineMessage,
  buildTimelineRows,
  dayKey,
  dayLabel,
  isAwayFromEnd,
  liveExchangeSaved,
  mergeNewestPage,
  newestMessageId,
  newerPageCursor,
  olderPageCursor,
  pastStartIndex,
  questionSavedAfter,
  replySavedAfter,
  timelineBody,
  topVisibleDay,
} from "../timeline-utils";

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

// Noon in Edmonton (UTC-7 in December) on Wed 16 Dec 2026.
const now = new Date("2026-12-16T19:00:00Z");
const tz = "America/Edmonton";

describe("dayKey", () => {
  it("is the calendar day in the user's zone", () => {
    expect(dayKey("2026-12-16T05:00:00Z", tz)).toBe("2026-12-15");
    expect(dayKey("2026-12-16T08:00:00Z", tz)).toBe("2026-12-16");
  });
});

describe("dayLabel", () => {
  it("says Today and Yesterday", () => {
    expect(dayLabel("2026-12-16", now, tz)).toBe("Today");
    expect(dayLabel("2026-12-15", now, tz)).toBe("Yesterday");
  });

  it("names the weekday within the last week", () => {
    expect(dayLabel("2026-12-12", now, tz)).toBe("Saturday");
  });

  it("gives a short date further back, with the year only when it differs", () => {
    expect(dayLabel("2026-12-01", now, tz)).toBe("Tue, Dec 1");
    expect(dayLabel("2025-11-30", now, tz)).toBe("Sun, Nov 30, 2025");
  });
});

describe("buildTimelineRows", () => {
  it("turns newest-first pages into oldest-first rows with a divider per day", () => {
    const pages = [
      [
        msg(4, "2026-12-16T18:00:00Z", "assistant"),
        msg(3, "2026-12-16T17:59:00Z"),
      ],
      [
        msg(2, "2026-12-15T20:00:00Z", "assistant"),
        msg(1, "2026-12-15T19:00:00Z"),
      ],
    ];
    const rows = buildTimelineRows(pages, now, tz);
    expect(rows.map((r) => r.key)).toEqual([
      "day-2026-12-15",
      "msg-1",
      "msg-2",
      "day-2026-12-16",
      "msg-3",
      "msg-4",
    ]);
    expect(rows[0]).toMatchObject({ kind: "day", label: "Yesterday" });
    expect(rows[3]).toMatchObject({ kind: "day", label: "Today" });
  });

  it("drops a message repeated across pages", () => {
    const pages = [
      [msg(2, "2026-12-16T18:00:00Z"), msg(1, "2026-12-16T17:00:00Z")],
      [msg(1, "2026-12-16T17:00:00Z")],
    ];
    expect(buildTimelineRows(pages, now, tz).map((r) => r.key)).toEqual([
      "day-2026-12-16",
      "msg-1",
      "msg-2",
    ]);
  });

  it("is empty with no messages", () => {
    expect(buildTimelineRows([], now, tz)).toEqual([]);
  });
});

describe("olderPageCursor", () => {
  it("is the oldest message's id while more wait", () => {
    expect(
      olderPageCursor({
        messages: [
          msg(9, "2026-12-16T10:00:00Z"),
          msg(5, "2026-12-16T09:00:00Z"),
        ],
        hasMore: true,
      }),
    ).toBe(5);
  });

  it("is undefined at the start of the history", () => {
    expect(
      olderPageCursor({
        messages: [msg(1, "2026-12-16T09:00:00Z")],
        hasMore: false,
      }),
    ).toBeUndefined();
    expect(olderPageCursor({ messages: [], hasMore: true })).toBeUndefined();
  });
});

describe("isAwayFromEnd", () => {
  const ev = (offset: number) => ({
    contentOffset: { y: offset },
    contentSize: { height: 2000 },
    layoutMeasurement: { height: 800 },
  });
  it("is false at or near the newest message", () => {
    expect(isAwayFromEnd(ev(1200))).toBe(false);
    expect(isAwayFromEnd(ev(1000))).toBe(false);
  });
  it("is true once scrolled back more than a screen's third", () => {
    expect(isAwayFromEnd(ev(800))).toBe(true);
  });
});

describe("topVisibleDay", () => {
  const day = (d: string) => ({
    kind: "day" as const,
    key: `day-${d}`,
    day: d,
    label: d,
  });
  it("is the day of the first visible row, whatever its kind", () => {
    expect(
      topVisibleDay([
        { index: 4, item: day("2026-12-15") },
        { index: 2, item: day("2026-12-14") },
      ]),
    ).toBe("2026-12-14");
  });
  it("is null with nothing visible", () => {
    expect(topVisibleDay([])).toBeNull();
  });
  // The first question ever, on its way: no message has given it a day yet.
  it("is null for a row that has no day", () => {
    expect(topVisibleDay([{ index: 0, item: { day: "" } }])).toBeNull();
  });
});

describe("newestMessageId", () => {
  it("is the first message of the first page, or null", () => {
    expect(newestMessageId([[msg(9, "x"), msg(3, "x")], [msg(2, "x")]])).toBe(
      9,
    );
    expect(newestMessageId([])).toBeNull();
    expect(newestMessageId([[]])).toBeNull();
  });
});

describe("liveExchangeSaved", () => {
  it("waits for the stream to end and a newer message to arrive", () => {
    expect(
      liveExchangeSaved({ newestId: 12, idAtSend: 10, streaming: true }),
    ).toBe(false);
    expect(
      liveExchangeSaved({ newestId: 10, idAtSend: 10, streaming: false }),
    ).toBe(false);
    expect(
      liveExchangeSaved({ newestId: 12, idAtSend: 10, streaming: false }),
    ).toBe(true);
  });

  it("counts the first ever message, sent to an empty timeline", () => {
    expect(
      liveExchangeSaved({ newestId: 1, idAtSend: null, streaming: false }),
    ).toBe(true);
    expect(
      liveExchangeSaved({ newestId: null, idAtSend: null, streaming: false }),
    ).toBe(false);
  });
});

describe("timelineBody", () => {
  const base = {
    rowCount: 0,
    sending: false,
    isPending: false,
    isError: false,
  };

  it("shows the greeting only for a loaded, empty timeline", () => {
    expect(timelineBody(base)).toBe("empty");
  });

  it("shows the error, not the greeting, when the first page failed", () => {
    expect(timelineBody({ ...base, isError: true })).toBe("error");
  });

  it("keeps showing rows when a later page failed", () => {
    expect(timelineBody({ ...base, rowCount: 3, isError: true })).toBe("list");
  });

  it("shows the list while a message is being sent", () => {
    expect(timelineBody({ ...base, sending: true, isError: true })).toBe(
      "list",
    );
  });

  it("shows the list while the first page loads", () => {
    expect(timelineBody({ ...base, isPending: true })).toBe("list");
  });
});

describe("questionSavedAfter", () => {
  const row = (id: number, role: "user" | "assistant") => ({
    id,
    conversationId: 7,
    role,
    content: "",
    createdAt: "2026-12-16T12:00:00Z",
  });

  it("is true once a question newer than the send is in the timeline", () => {
    const before = [row(10, "assistant"), row(9, "user")];
    expect(questionSavedAfter([before], 10)).toBe(false);
    expect(questionSavedAfter([[row(11, "user"), ...before]], 10)).toBe(true);
    const answered = [row(12, "assistant"), row(11, "user")];
    expect(questionSavedAfter([answered, before], 10)).toBe(true);
    expect(questionSavedAfter([[row(11, "assistant")], before], 10)).toBe(
      false,
    );
    expect(questionSavedAfter([[row(1, "user")]], null)).toBe(true);
    expect(questionSavedAfter([], null)).toBe(false);
  });
});

describe("replySavedAfter", () => {
  const user = (id: number) => msg(id, "x", "user");
  const reply = (id: number) => msg(id, "x", "assistant");

  it("needs a Coach reply newer than the id, not just the question", () => {
    // A photo's question is saved before its answer.
    expect(replySavedAfter([[user(12), reply(10)]], 10)).toBe(false);
    expect(replySavedAfter([[reply(13), user(12), reply(10)]], 10)).toBe(true);
  });

  it("looks past the first page", () => {
    expect(replySavedAfter([[user(12)], [reply(11)]], 10)).toBe(true);
  });

  it("takes any reply when there was nothing at send time", () => {
    expect(replySavedAfter([[reply(1)]], null)).toBe(true);
    expect(replySavedAfter([[user(1)]], null)).toBe(false);
    expect(replySavedAfter([], null)).toBe(false);
  });
});

describe("mergeNewestPage", () => {
  const at = (id: number) => msg(id, `2026-12-16T19:00:${10 + id}.000Z`);
  const page = (ids: number[], hasMore: boolean) => ({
    messages: ids.map(at),
    hasMore,
  });

  it("puts new messages in front and keeps the older pages", () => {
    const pages = [page([4, 3], true), page([2, 1], false)];
    const merged = mergeNewestPage(pages, page([6, 5, 4, 3], true));
    expect(merged.map((p) => p.messages.map((m) => m.id))).toEqual([
      [6, 5, 4, 3],
      [2, 1],
    ]);
    expect(merged[1]).toBe(pages[1]);
  });

  it("keeps what the first page held beyond the fresh one, and its cursor", () => {
    const merged = mergeNewestPage(
      [page([5, 4, 3, 2], false)],
      page([6, 5, 4], true),
    );
    expect(merged).toEqual([page([6, 5, 4, 3, 2], false)]);
  });

  it("takes the fresh copy of a message both hold", () => {
    const fresh = page([2, 1], false);
    fresh.messages[0] = { ...fresh.messages[0], content: "edited" };
    const merged = mergeNewestPage([page([2, 1], false)], fresh);
    expect(merged[0].messages[0].content).toBe("edited");
  });

  it("starts over when the fresh page does not reach the loaded ones", () => {
    const fresh = page([9, 8], true);
    expect(
      mergeNewestPage([page([3, 2], true), page([1], false)], fresh),
    ).toEqual([fresh]);
  });

  it("starts from the fresh page when nothing was loaded", () => {
    const fresh = page([1], false);
    expect(mergeNewestPage([], fresh)).toEqual([fresh]);
    expect(mergeNewestPage([page([], false)], fresh)).toEqual([fresh]);
  });
});

describe("newerPageCursor", () => {
  const messages = [msg(4, now.toISOString()), msg(3, now.toISOString())];
  it("is the newest message while newer ones wait", () => {
    expect(newerPageCursor({ messages, hasMore: true, hasNewer: true })).toBe(
      4,
    );
    expect(
      newerPageCursor({ messages, hasMore: true, hasNewer: false }),
    ).toBeUndefined();
    // An older server doesn't say.
    expect(newerPageCursor({ messages, hasMore: true })).toBeUndefined();
    expect(
      newerPageCursor({ messages: [], hasMore: true, hasNewer: true }),
    ).toBeUndefined();
  });
});

describe("pastStartIndex", () => {
  const rows = buildTimelineRows(
    [
      [
        msg(9, "2026-12-16T19:00:00Z"),
        msg(5, "2026-12-15T19:00:00Z"),
        msg(4, "2026-12-15T18:00:00Z"),
      ],
    ],
    now,
    tz,
  );
  it("is a day's divider, or the first later one", () => {
    // Divider, 4, 5, divider, 9.
    expect(pastStartIndex(rows, { from: "2026-12-16" })).toBe(3);
    expect(pastStartIndex(rows, { from: "2026-12-10" })).toBe(0);
  });
  it("is the message, or the one before where it was", () => {
    expect(pastStartIndex(rows, { around: 5 })).toBe(2);
    expect(pastStartIndex(rows, { around: 7 })).toBe(2);
    expect(pastStartIndex(rows, { around: 1 })).toBe(0);
  });
});
