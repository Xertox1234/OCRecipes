import { retryQuestion, withoutReplaced } from "../reply-retry-utils";
import type { TimelineMessage, TimelineRow } from "../timeline-utils";
import { COACH_PHOTO_USER_TEXT } from "@shared/lib/coach-photo";
import { STANDARD_SAFETY_MESSAGE } from "@shared/constants/coach-safety-messages";

const msg = (
  id: number,
  role: TimelineMessage["role"],
  more: Partial<TimelineMessage> = {},
): TimelineMessage => ({
  id,
  role,
  conversationId: 7,
  content: `m${id}`,
  createdAt: "2026-12-26T12:00:00Z",
  ...more,
});
const rowsOf = (...messages: TimelineMessage[]): TimelineRow[] => [
  { kind: "day", key: "d", day: "2026-12-26", label: "Today" },
  ...messages.map((message) => ({
    kind: "message" as const,
    key: `msg-${message.id}`,
    day: "2026-12-26",
    message,
  })),
];

describe("retryQuestion", () => {
  it("is the question the newest reply answered", () => {
    const rows = rowsOf(
      msg(1, "user"),
      msg(2, "assistant"),
      msg(3, "user"),
      msg(4, "assistant"),
    );
    expect(retryQuestion(rows, 7)).toEqual({
      messageId: 3,
      content: "m3",
      replyId: 4,
    });
  });

  it("looks past a day divider between the two", () => {
    const [day, question] = rowsOf(msg(3, "user"));
    const rows = [day, question, ...rowsOf(msg(4, "assistant"))];
    expect(retryQuestion(rows, 7)?.messageId).toBe(3);
  });

  it.each<[string, TimelineMessage[]]>([
    ["no answer yet", [msg(3, "user")]],
    ["a reply nobody asked for", [msg(4, "assistant")]],
    [
      "a second reply to one question",
      [msg(3, "user"), msg(4, "assistant"), msg(5, "assistant")],
    ],
    [
      "a photo",
      [msg(3, "user", { content: COACH_PHOTO_USER_TEXT }), msg(4, "assistant")],
    ],
    [
      "a tap on a recipe search card",
      [
        msg(3, "user", { metadata: { finderInput: true } }),
        msg(4, "assistant"),
      ],
    ],
    [
      "a recipe search card in the reply",
      [
        msg(3, "user"),
        msg(4, "assistant", {
          metadata: { blocks: [{ type: "recipe_offer" }] },
        }),
      ],
    ],
    [
      "a fixed safety reply",
      [
        msg(3, "user"),
        msg(4, "assistant", { content: STANDARD_SAFETY_MESSAGE }),
      ],
    ],
    [
      "another chat than the main one",
      [
        msg(3, "user", { conversationId: 9 }),
        msg(4, "assistant", { conversationId: 9 }),
      ],
    ],
    [
      "a question from another chat",
      [msg(3, "user", { conversationId: 9 }), msg(4, "assistant")],
    ],
  ])("is not offered on %s", (_what, messages) => {
    expect(retryQuestion(rowsOf(...messages), 7)).toBeNull();
  });

  it("waits until the main chat is known", () => {
    const rows = rowsOf(msg(3, "user"), msg(4, "assistant"));
    expect(retryQuestion(rows, null)).toBeNull();
  });
});

describe("withoutReplaced", () => {
  it("hides the old question and reply, and shows what comes after", () => {
    const pages = [
      [msg(6, "assistant"), msg(5, "user"), msg(4, "assistant")],
      [msg(3, "user"), msg(2, "assistant")],
    ];
    const ids = withoutReplaced(pages, { from: 3, to: 4 }).map((p) =>
      p.map((m) => m.id),
    );
    expect(ids).toEqual([[6, 5], [2]]);
  });

  it("gives back the same pages when nothing is replaced", () => {
    const pages = [[msg(1, "user")]];
    expect(withoutReplaced(pages, null)).toBe(pages);
  });
});
