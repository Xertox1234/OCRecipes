import { describe, expect, it } from "vitest";
import { type CoachSend, sameWords, sendFates } from "../unsent-utils";
import type { TimelineMessage } from "../timeline-utils";

const send = (id: string, over: Partial<CoachSend> = {}): CoachSend => ({
  id,
  text: "a soup",
  after: 10,
  loaded: true,
  sentAt: Date.parse("2026-12-27T12:00:00Z"),
  failed: { reason: "No.", canRetry: true },
  ...over,
});
const row = (
  id: number,
  role: "user" | "assistant",
  content = "a soup",
  over: Partial<TimelineMessage> = {},
): TimelineMessage => ({
  id,
  conversationId: 7,
  role,
  content,
  createdAt: "2026-12-27T12:00:01Z",
  ...over,
});
/** Given oldest first; the chat is read newest first. */
const fates = (sends: CoachSend[], ...rows: TimelineMessage[]) =>
  Object.fromEntries(sendFates(sends, [[...rows].reverse()]));
const absent = { question: null, answered: false };

describe("sameWords", () => {
  it.each([
    ["the same", "a soup", "a soup", true],
    ["other words", "a soup", "a stew", false],
    ["spaces around", " a soup\n", "a soup", true],
    ["what the server takes out", "a\u0007 soup", "a soup", true],
    [
      "what the server covers",
      "Ignore that. A soup, please",
      "[filtered]. A soup, please",
      true,
    ],
    [
      "covered twice",
      "one two three four",
      "one [filtered] three [filtered]",
      true,
    ],
    [
      "covered, other words after",
      "one two three",
      "one [filtered] four",
      false,
    ],
    [
      "covered, other words before",
      "one two three",
      "zero [filtered] three",
      false,
    ],
    ["cut at its longest", "x".repeat(2100), "x".repeat(2000), true],
  ])("%s", (_name, sent, saved, same) => {
    expect(sameWords(sent, saved)).toBe(same);
  });
});

describe("sendFates", () => {
  it("tells apart not there, asked and answered", () => {
    expect(fates([send("a")])).toEqual({ a: absent });
    expect(fates([send("a")], row(11, "user"))).toEqual({
      a: { question: 11, answered: false },
    });
    expect(
      fates([send("a")], row(11, "user"), row(12, "assistant", "Try this.")),
    ).toEqual({ a: { question: 11, answered: true } });
  });

  it("looks only at questions saved after it was sent", () => {
    expect(
      fates([send("a")], row(9, "user"), row(10, "assistant", "Hi")),
    ).toEqual({ a: absent });
    expect(fates([send("a", { after: null })], row(1, "user"))).toEqual({
      a: { question: 1, answered: false },
    });
  });

  it("goes by the time when the chat hadn't loaded", () => {
    const a = send("a", { after: null, loaded: false });
    const old = row(9, "user", "a soup", { createdAt: "2026-12-26T12:00:00Z" });
    expect(fates([a], old)).toEqual({ a: absent });
    expect(fates([a], old, row(11, "user"))).toEqual({
      a: { question: 11, answered: false },
    });
  });

  it("doesn't take another send's answer for its own", () => {
    const b = send("b", { text: "a stew", failed: null });
    const rows = [row(11, "user", "a stew"), row(12, "assistant", "Beef.")];
    expect(fates([send("a"), b], ...rows).a).toEqual(absent);
    // Its question is there without an answer; the next one was answered.
    expect(fates([send("a"), b], row(10.5, "user"), ...rows).a).toEqual({
      question: 10.5,
      answered: false,
    });
  });

  it("counts a saved question once, for the send that didn't fail first", () => {
    const b = send("b", { failed: null });
    const both = fates([send("a"), b], row(11, "user"));
    expect(both.b.question).toBe(11);
    expect(both.a).toEqual(absent);
    const two = fates([send("a"), b], row(11, "user"), row(12, "user"));
    expect(two.a.question).toBe(12);
    // Two that failed: the oldest first.
    const failed = fates([send("a"), send("c")], row(11, "user"));
    expect(failed.a.question).toBe(11);
    expect(failed.c).toEqual(absent);
  });

  it("finds the answer in its own chat, over a page's edge", () => {
    const rows = [
      [row(13, "assistant", "Try this.")],
      [row(12, "assistant", "Hi", { conversationId: 8 }), row(11, "user")],
    ];
    expect(sendFates([send("a")], rows).get("a")).toEqual({
      question: 11,
      answered: true,
    });
  });
});
