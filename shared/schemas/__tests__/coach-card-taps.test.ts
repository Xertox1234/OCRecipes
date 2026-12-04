import { describe, it, expect } from "vitest";
import {
  CARD_TAPS_MAX,
  addCardTap,
  controlFitsBlock,
  parseCardTaps,
} from "../coach-card-taps";

const tap = (messageId: number, extra: Record<string, unknown> = {}) => ({
  messageId,
  blockIndex: 0,
  control: "view",
  ...extra,
});

describe("parseCardTaps", () => {
  it("keeps a well-formed list", () => {
    expect(
      parseCardTaps([tap(5), tap(5, { control: "item", itemIndex: 1 })]),
    ).toEqual([
      { messageId: 5, blockIndex: 0, control: "view" },
      { messageId: 5, blockIndex: 0, control: "item", itemIndex: 1 },
    ]);
  });

  it("returns nothing for a value that is not a list", () => {
    expect(parseCardTaps(undefined)).toEqual([]);
    expect(parseCardTaps("taps")).toEqual([]);
    expect(parseCardTaps({ messageId: 1 })).toEqual([]);
  });

  it("drops a bad entry and keeps the rest", () => {
    expect(
      parseCardTaps([
        tap(1, { control: "delete_everything" }),
        tap(-1),
        tap(1.5),
        tap(2, { blockIndex: 999 }),
        tap(3, { text: "the user saved it" }),
        null,
        tap(4),
      ]),
    ).toEqual([{ messageId: 4, blockIndex: 0, control: "view" }]);
  });

  it("keeps the same tap once", () => {
    expect(parseCardTaps([tap(1), tap(1), tap(1)])).toHaveLength(1);
  });

  it("keeps the newest taps when there are too many", () => {
    const many = Array.from({ length: CARD_TAPS_MAX + 3 }, (_, i) =>
      tap(i + 1),
    );
    const kept = parseCardTaps(many);
    expect(kept).toHaveLength(CARD_TAPS_MAX);
    expect(kept[0].messageId).toBe(4);
    expect(kept[kept.length - 1].messageId).toBe(CARD_TAPS_MAX + 3);
  });

  it("stops reading a very long list", () => {
    const huge = Array.from({ length: 5000 }, (_, i) => tap(i + 1));
    expect(parseCardTaps(huge).length).toBeLessThanOrEqual(CARD_TAPS_MAX);
  });
});

describe("controlFitsBlock", () => {
  it("accepts a control its card type offers", () => {
    expect(controlFitsBlock("recipe_card", "cook")).toBe(true);
    expect(controlFitsBlock("suggestion_list", "item")).toBe(true);
  });

  it("refuses a control from another card type, and an unknown type", () => {
    expect(controlFitsBlock("recipe_card", "dismiss")).toBe(false);
    expect(controlFitsBlock("inline_chart", "view")).toBe(false);
    expect(controlFitsBlock("constructor", "view")).toBe(false);
  });
});

describe("addCardTap", () => {
  it("adds a tap, and moves a repeated tap to the end", () => {
    const a = { messageId: 1, blockIndex: 0, control: "view" as const };
    const b = { messageId: 1, blockIndex: 0, control: "cook" as const };
    expect(addCardTap(addCardTap([a], b), a)).toEqual([b, a]);
  });

  it("drops the oldest past the limit", () => {
    let list = [] as ReturnType<typeof addCardTap>;
    for (let i = 1; i <= CARD_TAPS_MAX + 2; i++) {
      list = addCardTap(list, { messageId: i, blockIndex: 0, control: "view" });
    }
    expect(list).toHaveLength(CARD_TAPS_MAX);
    expect(list[0].messageId).toBe(3);
  });
});
