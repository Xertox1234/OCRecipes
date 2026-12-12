import { describe, it, expect } from "vitest";
import type { CoachBlock } from "@shared/schemas/coach-blocks";
import {
  cardName,
  cardSurfaces,
  pinKey,
  pinReducer,
  pinnedDayLine,
  pinnedWeekLine,
  type PinnedCard,
} from "../card-surface-utils";

const TODAY = "2026-12-11";

const day: CoachBlock = {
  type: "day_progress",
  date: TODAY,
  snapshot: {
    totals: { calories: 900, protein: 40, carbs: 100, fat: 30 },
    goals: { calories: 2000, protein: 150, carbs: 250, fat: 67 },
  },
};
const week: CoachBlock = {
  type: "week_progress",
  endDate: TODAY,
  snapshot: {
    calories: [1800, 2100, 0, 1900, 2000, 1700, 900],
    calorieGoal: 2000,
  },
};
const plan: CoachBlock = {
  type: "meal_plan_card",
  title: "3-Day High Protein",
  days: [],
};
const report: CoachBlock = {
  type: "weekly_report",
  reportId: 4,
  weekStart: "2026-11-30",
  weekEnd: "2026-12-06",
  headline: "A steady week",
  daysActive: 5,
  mealsLogged: 14,
  proteinDaysMet: 3,
};
const panel = {
  type: "layout_panel",
  title: "Your week",
  window: "7d",
  endDate: TODAY,
  pieces: [],
} as unknown as CoachBlock;
const compare = {
  type: "label_compare",
  items: [{ name: "Greek yogurt" }, { name: "Skyr" }],
} as unknown as CoachBlock;
const quickReplies: CoachBlock = {
  type: "quick_replies",
  options: [{ label: "Yes", message: "Yes" }],
} as unknown as CoachBlock;

describe("cardSurfaces", () => {
  it("lets living cards open and pin", () => {
    expect(cardSurfaces(day)).toEqual({ open: true, pin: true });
    expect(cardSurfaces(week)).toEqual({ open: true, pin: true });
  });

  it("lets snapshot cards with more to show open, never pin", () => {
    for (const block of [plan, report, panel, compare]) {
      expect(cardSurfaces(block)).toEqual({ open: true, pin: false });
    }
  });

  it("leaves every other card where it is", () => {
    expect(cardSurfaces(quickReplies)).toEqual({ open: false, pin: false });
    const write = { type: "write_card", cardId: "c1" } as unknown as CoachBlock;
    expect(cardSurfaces(write)).toEqual({ open: false, pin: false });
  });
});

describe("cardName", () => {
  it("names each card so two in one chat are told apart", () => {
    expect(cardName(day, TODAY)).toBe("Day totals, Today so far");
    expect(cardName(week, TODAY)).toBe("Calories, Last 7 days");
    expect(cardName(plan, TODAY)).toBe("Meal plan: 3-Day High Protein");
    expect(cardName(panel, TODAY)).toBe("Your week");
    expect(cardName(compare, TODAY)).toBe("Compare Greek yogurt and Skyr");
    expect(cardName(report, TODAY)).toMatch(/^Your week · /);
  });
});

describe("pinKey", () => {
  it("is the message and the card's place in it", () => {
    expect(pinKey(12, 1)).toBe("12-1");
  });
});

describe("pinReducer", () => {
  const pinOf = (key: string, conversationId = 7): PinnedCard => {
    const [messageId, blockIndex] = key.split("-").map(Number);
    return {
      key,
      messageId,
      blockIndex,
      conversationId,
      block: day as PinnedCard["block"],
    };
  };

  it("pins a card", () => {
    expect(pinReducer(null, { type: "pin", card: pinOf("1-0") })).toEqual(
      pinOf("1-0"),
    );
  });

  it("a new pin replaces the old one (one at a time)", () => {
    const state = pinReducer(pinOf("1-0"), {
      type: "pin",
      card: pinOf("2-0"),
    });
    expect(state?.key).toBe("2-0");
  });

  it("a toggle pins a card, and unpins it when it is the one pinned", () => {
    const pinned = pinReducer(null, { type: "toggle", card: pinOf("1-0") });
    expect(pinned?.key).toBe("1-0");
    expect(
      pinReducer(pinned, { type: "toggle", card: pinOf("1-0") }),
    ).toBeNull();
    expect(
      pinReducer(pinned, { type: "toggle", card: pinOf("2-0") })?.key,
    ).toBe("2-0");
  });

  it("unpins only the card that is pinned", () => {
    expect(pinReducer(pinOf("1-0"), { type: "unpin", key: "1-0" })).toBeNull();
    expect(pinReducer(pinOf("1-0"), { type: "unpin", key: "9-9" })?.key).toBe(
      "1-0",
    );
  });

  it("clears the pin when the conversation changes", () => {
    expect(
      pinReducer(pinOf("1-0", 7), { type: "conversation", conversationId: 8 }),
    ).toBeNull();
    expect(
      pinReducer(pinOf("1-0", 7), {
        type: "conversation",
        conversationId: null,
      }),
    ).toBeNull();
  });

  it("keeps the pin while the conversation stays the same", () => {
    const state = pinOf("1-0", 7);
    expect(pinReducer(state, { type: "conversation", conversationId: 7 })).toBe(
      state,
    );
  });
});

describe("strip lines", () => {
  it("day: title, calories and protein", () => {
    expect(
      pinnedDayLine("Today so far", [
        { label: "Calories", text: "1,340 / 2,000 cal" },
        { label: "Protein", text: "92 / 140 g" },
        { label: "Carbs", text: "150 / 250 g" },
      ]),
    ).toBe("Today so far · 1,340 / 2,000 cal · Protein 92 / 140 g");
  });

  it("week: title and the week's average line", () => {
    expect(
      pinnedWeekLine(
        "Last 7 days",
        "Average 1,850 cal over 5 days logged · goal 2,000",
      ),
    ).toBe("Last 7 days · Average 1,850 cal over 5 days logged · goal 2,000");
  });
});
