import { describe, it, expect } from "vitest";
import {
  coachHeaderTitle,
  menuPanelWidth,
  recentConversations,
} from "../coach-menu-utils";

const conv = (id: number, title: string, isPinned = false) => ({
  id,
  title,
  isPinned,
});

describe("coachHeaderTitle", () => {
  it("names a new draft 'New chat'", () => {
    expect(coachHeaderTitle({ isDraft: true, title: "Old thread" })).toBe(
      "New chat",
    );
  });

  it("shows the open thread's title", () => {
    expect(coachHeaderTitle({ isDraft: false, title: "Dinner ideas" })).toBe(
      "Dinner ideas",
    );
  });

  it("falls back to 'Coach' while the thread's title is unknown or blank", () => {
    expect(coachHeaderTitle({ isDraft: false, title: undefined })).toBe(
      "Coach",
    );
    expect(coachHeaderTitle({ isDraft: false, title: "   " })).toBe("Coach");
  });
});

describe("recentConversations", () => {
  it("puts every pinned thread first, then up to six of the rest in order", () => {
    const list = [
      conv(1, "a"),
      conv(2, "b", true),
      conv(3, "c"),
      conv(4, "d"),
      conv(5, "e"),
      conv(6, "f"),
      conv(7, "g"),
      conv(8, "h"),
      conv(9, "i", true),
    ];
    expect(recentConversations(list).map((c) => c.id)).toEqual([
      2, 9, 1, 3, 4, 5, 6, 7,
    ]);
  });

  it("is empty for no threads", () => {
    expect(recentConversations([])).toEqual([]);
  });
});

describe("menuPanelWidth", () => {
  it("is 318 on a phone wide enough for it", () => {
    expect(menuPanelWidth(390)).toBe(318);
    expect(menuPanelWidth(430)).toBe(318);
  });

  it("leaves a strip of the chat showing on a narrow phone", () => {
    expect(menuPanelWidth(320)).toBe(262);
  });
});
