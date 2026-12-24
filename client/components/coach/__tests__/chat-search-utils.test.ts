import type { ChatSearchResult } from "@shared/schemas/chat-search";
import {
  markWords,
  placeWords,
  resultView,
  searchRows,
  spokenLine,
} from "../chat-search-utils";

const result = (over: Partial<ChatSearchResult>): ChatSearchResult => ({
  messageId: 1,
  createdAt: "2026-12-24T18:00:00.000Z",
  role: "assistant",
  text: null,
  lines: [],
  ...over,
});

describe("resultView", () => {
  it("names who wrote a message", () => {
    expect(resultView(result({ role: "user", text: "Any salmon?" }))).toEqual({
      icon: "message-square",
      kind: "Message",
      line: "You: Any salmon?",
    });
    expect(resultView(result({ text: "Salmon it is." }))).toMatchObject({
      kind: "Message",
      line: "Coach: Salmon it is.",
    });
  });

  it("shows the names on a card before the words around it", () => {
    expect(
      resultView(
        result({
          text: "Your salmon is in.",
          lines: [
            { kind: "plans", text: "Lemon salmon" },
            { kind: "plans", text: "Salmon bowl" },
          ],
        }),
      ),
    ).toEqual({
      icon: "calendar",
      kind: "Plan",
      line: "Lemon salmon · Salmon bowl",
    });
  });

  it("says how many more names a long card has", () => {
    const lines = ["A", "B", "C", "D", "E"].map((text) => ({
      kind: "recipes" as const,
      text,
    }));
    expect(resultView(result({ lines })).line).toBe("A · B · C + 2 more");
  });

  it("keeps to the first name's kind", () => {
    expect(
      resultView(
        result({
          lines: [
            { kind: "photos", text: "Grilled salmon" },
            { kind: "meals", text: "Salmon salad" },
          ],
        }),
      ),
    ).toMatchObject({ kind: "Photo", line: "Grilled salmon" });
  });
});

describe("searchRows", () => {
  it("groups by the phone's days, newest first", () => {
    const rows = searchRows(
      [
        result({ messageId: 4, createdAt: "2026-12-24T18:00:00.000Z" }),
        // Still December 23 in Phoenix.
        result({ messageId: 3, createdAt: "2026-12-24T05:00:00.000Z" }),
        result({ messageId: 2, createdAt: "2026-12-10T18:00:00.000Z" }),
        result({ messageId: 1, createdAt: "2025-12-10T18:00:00.000Z" }),
      ],
      "2026-12-24",
      "America/Phoenix",
    );
    expect(
      rows.map((r) => (r.type === "day" ? r.label : r.result.messageId)),
    ).toEqual([
      "Today",
      4,
      "Yesterday",
      3,
      "Thursday, December 10",
      2,
      "Wednesday, December 10, 2025",
      1,
    ]);
    expect(new Set(rows.map((r) => r.key)).size).toBe(rows.length);
  });
});

describe("markWords", () => {
  const marked = (text: string, typed: string) =>
    markWords(text, typed)
      .map((p) => (p.marked ? `[${p.text}]` : p.text))
      .join("");
  it("marks every word, in any case, and loses no text", () => {
    expect(marked("Lemon Salmon, more salmon", "salmon lemon")).toBe(
      "[Lemon] [Salmon], more [salmon]",
    );
    expect(marked("Chef’s salad", "chef's")).toBe("[Chef’s] salad");
    expect(marked("100% (best) a+b", "100% a+b")).toBe("[100%] (best) [a+b]");
  });
  it("marks nothing without words", () => {
    expect(markWords("Salmon", " ")).toEqual([
      { text: "Salmon", marked: false },
    ]);
  });
});

describe("placeWords", () => {
  it("counts only when every result is known", () => {
    expect(placeWords(2, 5, false)).toBe("3 of 5");
    expect(placeWords(2, 30, true)).toBe("Result 3");
  });
});

describe("spokenLine", () => {
  it("ends the line with one stop", () => {
    expect(spokenLine("Lemon salmon", "Plan")).toBe("Lemon salmon. Plan");
    expect(spokenLine("You: Any salmon?", "2 of 5")).toBe(
      "You: Any salmon? 2 of 5",
    );
  });
});
