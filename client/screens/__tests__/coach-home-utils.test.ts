import { describe, it, expect } from "vitest";

import { latestExchange, newestConversationId } from "../coach-home-utils";

const msg = (id: number, role: "user" | "assistant", content: string) => ({
  id,
  role,
  content,
});

describe("latestExchange", () => {
  it("is empty for a new chat", () => {
    expect(latestExchange([])).toEqual({ question: null, replies: [] });
    expect(latestExchange(undefined)).toEqual({ question: null, replies: [] });
  });

  it("takes the last question and every reply after it", () => {
    const out = latestExchange([
      msg(1, "user", "hi"),
      msg(2, "assistant", "hello"),
      msg(3, "user", "lunch?"),
      msg(4, "assistant", "Try the wrap."),
      msg(5, "assistant", "Or soup."),
    ]);
    expect(out.question?.id).toBe(3);
    expect(out.replies.map((r) => r.id)).toEqual([4, 5]);
  });

  it("keeps a Coach-first message (an opening brief) with no question", () => {
    const out = latestExchange([msg(1, "assistant", "Morning!")]);
    expect(out.question).toBeNull();
    expect(out.replies.map((r) => r.id)).toEqual([1]);
  });

  it("skips empty assistant rows (a card-only reply keeps its row)", () => {
    const out = latestExchange([
      msg(1, "user", "q"),
      msg(2, "assistant", "  "),
    ]);
    expect(out.replies).toEqual([]);
  });
});

describe("newestConversationId", () => {
  it("picks the most recently updated, ignoring pins", () => {
    expect(
      newestConversationId([
        { id: 1, updatedAt: "2026-12-10T10:00:00Z" },
        { id: 2, updatedAt: "2026-12-16T09:00:00Z" },
        { id: 3, updatedAt: "2026-12-12T10:00:00Z" },
      ]),
    ).toBe(2);
  });

  it("is null when there are none", () => {
    expect(newestConversationId([])).toBeNull();
    expect(newestConversationId(undefined)).toBeNull();
  });
});
