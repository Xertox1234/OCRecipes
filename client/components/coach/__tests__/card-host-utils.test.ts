import { describe, expect, it } from "vitest";
import { COMPOSED_CARD_SAMPLES } from "@shared/constants/composed-card-samples";
import type { CoachBlock } from "@shared/schemas/coach-blocks";

import {
  askAgainTexts,
  blockReceipt,
  latestAssistantId,
  liveCard,
  hasFinderCard,
  pastCards,
  shownWhenFolded,
  timelineCards,
  sameCardState,
} from "../card-host-utils";

const recipe = {
  type: "recipe_card",
  recipe: {
    title: "Chicken wrap",
    calories: 540,
    protein: 32,
    prepTime: "15 min",
    imageUrl: null,
    recipeId: 3,
    source: "community",
  },
} as CoachBlock;

const writeCard = (kind: string, status: string) =>
  ({
    type: "write_card",
    kind,
    status,
    cardId: "x",
    payload: {},
  }) as unknown as CoachBlock;

describe("askAgainTexts", () => {
  const row = (id: number, role: string, content: string) => ({
    kind: "message" as const,
    key: `m${id}`,
    day: "2026-12-23",
    message: {
      id,
      role: role as "user" | "assistant",
      content,
      conversationId: 1,
      createdAt: "2026-12-23T12:00:00Z",
    },
  });
  const day = {
    kind: "day" as const,
    key: "d",
    day: "2026-12-23",
    label: "Today",
  };

  it("finds the question each reply answered, across a day's line", () => {
    const texts = askAgainTexts([
      row(1, "assistant", "Morning!"),
      row(2, "user", "Plan three dinners"),
      day,
      row(3, "assistant", "Here you go"),
      row(4, "assistant", "One more thing"),
    ]);
    // A reply with no question of its own (or not loaded) has nothing to send.
    expect([...texts]).toEqual([[3, "Plan three dinners"]]);
  });

  it("has nothing to send when the words answered the Coach's question", () => {
    const form = row(6, "assistant", "Tell me more.");
    const texts = askAgainTexts([
      row(1, "user", "Log two eggs"),
      row(2, "assistant", "Sure. Which meal? 🍳"),
      row(3, "user", "Breakfast"),
      row(4, "assistant", "Here is a card"),
      row(5, "user", "Log an apple"),
      {
        ...form,
        message: {
          ...form.message,
          metadata: { blocks: [{ type: "form" }] },
        },
      },
      row(7, "user", "Lunch"),
      row(8, "assistant", "Here is a card"),
    ]);
    expect([...texts]).toEqual([
      [2, "Log two eggs"],
      [6, "Log an apple"],
    ]);
  });

  it("sends a new request that followed suggestions", () => {
    const reply = row(2, "assistant", "You have 900 kcal left.");
    const texts = askAgainTexts([
      row(1, "user", "How is my day?"),
      {
        ...reply,
        message: {
          ...reply.message,
          // The Coach adds these to nearly every reply.
          metadata: { blocks: [{ type: "quick_replies", options: [] }] },
        },
      },
      row(3, "user", "Log an apple"),
      row(4, "assistant", "Here is a card"),
    ]);
    expect(texts.get(4)).toBe("Log an apple");
  });

  it("has nothing to send for an answer picked from the reply's buttons", () => {
    // The Coach is told to offer choices as buttons, not to end on a question.
    const reply = row(2, "assistant", "Which meal? Pick one below.");
    const chips = ["Breakfast", "Lunch", "Log two eggs for lunch"];
    const after = (words: string) =>
      askAgainTexts([
        row(1, "user", "Log an apple"),
        {
          ...reply,
          message: {
            ...reply.message,
            metadata: {
              blocks: [
                {
                  type: "quick_replies",
                  options: chips.map((message) => ({
                    label: message,
                    message,
                  })),
                },
              ],
            },
          },
        },
        row(3, "user", words),
        row(4, "assistant", "Here is a card"),
      ]).get(4);
    expect(after("Lunch")).toBeUndefined();
    // A button that is a whole request, and words of the user's own.
    expect(after("Log two eggs for lunch")).toBe("Log two eggs for lunch");
    expect(after("Log soup")).toBe("Log soup");
  });

  it("takes a new day's words as a new request", () => {
    const texts = askAgainTexts([
      row(1, "assistant", "Anything else?"),
      day,
      row(2, "user", "Plan three dinners"),
      row(3, "assistant", "Here you go"),
    ]);
    expect([...texts]).toEqual([[3, "Plan three dinners"]]);
  });

  it("has nothing to send for a photo, a barcode or an empty message", () => {
    const texts = askAgainTexts([
      row(1, "user", "Sent a photo"),
      row(2, "assistant", "About 500 kcal"),
      row(3, "user", "Scanned a barcode"),
      row(4, "assistant", "Oat bar"),
      row(5, "user", " "),
      row(6, "assistant", "?"),
    ]);
    expect(texts.size).toBe(0);
  });
});

describe("blockReceipt", () => {
  it("names a meal photo's card as a food estimate", () => {
    const photo = {
      ...(writeCard("food", "live") as object),
      payload: { fromPhoto: true },
    } as CoachBlock;
    expect(blockReceipt(photo)).toEqual({
      action: "Food estimate card, not saved",
    });
  });

  it("names a recipe with its calories", () => {
    expect(blockReceipt(recipe)).toEqual({
      action: "Recipe",
      subject: "Chicken wrap",
      detail: "540 kcal",
      spokenDetail: "540 calories",
    });
  });

  it("says what a write card did, by its status", () => {
    expect(blockReceipt(writeCard("food", "saved"))).toEqual({
      action: "Logged food",
    });
    expect(blockReceipt(writeCard("grocery", "live"))).toEqual({
      action: "Grocery card, not saved",
    });
    expect(blockReceipt(writeCard("plan", "expired"))).toEqual({
      action: "Meal plan card, expired",
    });
  });

  it("names the user's own recipe, with its calories when it has them", () => {
    const own = (calories: number | null) =>
      blockReceipt({
        type: "my_recipe",
        recipe: {
          recipeId: 9,
          title: "Red curry tofu",
          calories,
          protein: null,
          minutes: null,
          imageUrl: null,
        },
      });
    expect(own(550)).toEqual({
      action: "Recipe",
      subject: "Red curry tofu",
      detail: "550 kcal",
      spokenDetail: "550 calories",
    });
    expect(own(null)).toEqual({ action: "Recipe", subject: "Red curry tofu" });
  });

  it("calls a card the Coach put together by its title", () => {
    expect(blockReceipt(COMPOSED_CARD_SAMPLES.SATURDAY)).toEqual({
      action: "Saturday dinner",
    });
  });

  it("gives every other card a plain name", () => {
    expect(
      blockReceipt({ type: "day_progress" } as unknown as CoachBlock).action,
    ).toBe("Day progress");
    expect(blockReceipt({ type: "day_log" } as unknown as CoachBlock)).toEqual({
      action: "Day log",
    });
    expect(
      blockReceipt({ type: "week_plan" } as unknown as CoachBlock),
    ).toEqual({ action: "Week plan" });
    expect(
      blockReceipt({ type: "grocery_list" } as unknown as CoachBlock),
    ).toEqual({ action: "Grocery list" });
  });
});

describe("shownWhenFolded", () => {
  it("drops one-time controls from older messages", () => {
    expect(
      shownWhenFolded({ type: "quick_replies" } as unknown as CoachBlock),
    ).toBe(false);
    expect(shownWhenFolded({ type: "form" } as unknown as CoachBlock)).toBe(
      false,
    );
    expect(shownWhenFolded(recipe)).toBe(true);
  });
});

describe("latestAssistantId", () => {
  it("is the newest Coach message in oldest-first rows", () => {
    const m = (id: number, role: "user" | "assistant") => ({
      kind: "message" as const,
      key: `msg-${id}`,
      day: "d",
      message: { id, conversationId: 7, role, content: "", createdAt: "" },
    });
    expect(
      latestAssistantId([
        m(1, "assistant"),
        m(2, "user"),
        m(3, "assistant"),
        m(4, "user"),
      ]),
    ).toBe(3);
    expect(latestAssistantId([m(1, "user")])).toBeNull();
  });
});

describe("blockReceipt: recipe search", () => {
  const flow = { flowId: "f", stage: "results", request: "soup" };
  const receipt = (block: object) => blockReceipt(block as CoachBlock);

  it("says how many recipes a search found", () => {
    const results = (n: number, source: string) => ({
      type: "recipe_results",
      source,
      items: Array.from({ length: n }, (_, id) => ({ id })),
      flow,
    });
    expect(receipt(results(3, "community"))).toEqual({
      action: "3 recipes found",
    });
    expect(receipt(results(1, "community"))).toEqual({
      action: "1 recipe found",
    });
    expect(receipt(results(2, "inspired"))).toEqual({ action: "2 ideas" });
    expect(receipt(results(1, "inspired"))).toEqual({ action: "1 idea" });
    expect(receipt(results(0, "community"))).toEqual({
      action: "No recipes found",
    });
  });

  it("names the dish the Coach offered", () => {
    expect(
      receipt({ type: "recipe_offer", flow: { ...flow, dish: "Shakshuka" } }),
    ).toEqual({ action: "Recipe idea", subject: "Shakshuka" });
    expect(receipt({ type: "recipe_offer", flow })).toEqual({
      action: "Recipe idea",
    });
  });
});

describe("hasFinderCard", () => {
  it("marks a reply that holds a search card", () => {
    const results = { type: "recipe_results" } as unknown as CoachBlock;
    expect(hasFinderCard([recipe, results])).toBe(true);
    expect(hasFinderCard([recipe])).toBe(false);
    expect(hasFinderCard([])).toBe(false);
  });
});

describe("pastCards", () => {
  const status = (b: CoachBlock) => (b as { status: string }).status;
  const raw = new Map<number, CoachBlock[]>([
    [1, [writeCard("food", "saved")]],
    [2, [recipe, writeCard("food", "live")]],
  ]);

  it("offers no Save on an old card, though it is the last one there", () => {
    const out = pastCards(raw, true);
    expect(status(out.get(2)![1])).toBe("expired");
    expect(status(out.get(1)![0])).toBe("saved");
    expect(out.get(2)![0]).toBe(recipe);
  });

  it("is read-only without Coach Pro", () => {
    expect(status(pastCards(raw, false).get(2)![1])).toBe("expired");
  });
});

describe("timelineCards", () => {
  const cardWithId = (id: string, kind: string, status: string) =>
    ({ ...(writeCard(kind, status) as object), cardId: id }) as CoachBlock;
  const status = (b: CoachBlock) => (b as { status: string }).status;

  it("keeps a live card live when later replies have no write card", () => {
    const raw = new Map<number, CoachBlock[]>([
      [1, [cardWithId("a", "food", "live")]],
      [2, [recipe]],
    ]);
    expect(status(timelineCards(raw, true).get(1)![0])).toBe("live");
  });

  it("locks a live card once a newer write card arrives", () => {
    const raw = new Map<number, CoachBlock[]>([
      [1, [cardWithId("a", "food", "live")]],
      [2, [recipe, cardWithId("b", "grocery", "live")]],
    ]);
    const out = timelineCards(raw, true);
    expect(status(out.get(1)![0])).toBe("expired");
    expect(status(out.get(2)![1])).toBe("live");
    expect(out.get(2)![0]).toBe(recipe);
  });

  it("makes every write card read-only without Coach Pro", () => {
    const raw = new Map<number, CoachBlock[]>([
      [1, [cardWithId("a", "food", "live")]],
    ]);
    expect(status(timelineCards(raw, false).get(1)![0])).toBe("expired");
  });
});

describe("liveCard", () => {
  const cards = (status: string) =>
    new Map<number, CoachBlock[]>([
      [1, [writeCard("food", status)]],
      [2, []],
    ]);

  it("finds the live card on an older reply, with its edits", () => {
    expect(liveCard(cards("live"), { x: { counts: [2] } })).toEqual({
      cardId: "x",
      edits: { counts: [2] },
    });
  });

  it("names the card without edits when it is untouched", () => {
    expect(liveCard(cards("live"), {})).toEqual({ cardId: "x" });
  });

  it("is null when no card is live", () => {
    expect(liveCard(cards("saved"), {})).toBeNull();
  });
});

describe("sameCardState", () => {
  const live = {
    type: "write_card",
    cardId: "c1",
    status: "live",
  } as unknown as CoachBlock;
  const base = {
    messageId: 7,
    blocks: [live],
    usedKeys: new Set<string>(),
    cardEdits: {},
  };

  it("is the same when another reply's chip was used", () => {
    expect(
      sameCardState(base, { ...base, usedKeys: new Set(["8-0", "70-1"]) }),
    ).toBe(true);
  });

  it("differs when one of this reply's chips or asks was used", () => {
    expect(sameCardState(base, { ...base, usedKeys: new Set(["7-0"]) })).toBe(
      false,
    );
    expect(
      sameCardState(
        { ...base, usedKeys: new Set(["7-1:plan"]) },
        { ...base, usedKeys: new Set(["7-1:groceries"]) },
      ),
    ).toBe(false);
  });

  it("is the same when another card was edited", () => {
    expect(
      sameCardState(base, { ...base, cardEdits: { other: { counts: [2] } } }),
    ).toBe(true);
  });

  it("differs when this reply's live card was edited", () => {
    expect(
      sameCardState(base, { ...base, cardEdits: { c1: { counts: [2] } } }),
    ).toBe(false);
  });

  it("ignores edits kept for a card that is no longer live", () => {
    const saved = { ...live, status: "confirmed" } as unknown as CoachBlock;
    const row = { ...base, blocks: [saved] };
    expect(
      sameCardState(row, { ...row, cardEdits: { c1: { counts: [2] } } }),
    ).toBe(true);
  });
});
