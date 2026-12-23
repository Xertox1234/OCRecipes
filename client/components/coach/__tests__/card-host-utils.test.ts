import { describe, expect, it } from "vitest";
import type { CoachBlock } from "@shared/schemas/coach-blocks";

import {
  blockReceipt,
  latestAssistantId,
  liveCard,
  openWhenLive,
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
      message: { id, role, content: "", createdAt: "" },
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

describe("openWhenLive", () => {
  it("keeps recipe finder cards folded until the home has the finder", () => {
    expect(
      openWhenLive({ type: "recipe_results" } as unknown as CoachBlock),
    ).toBe(false);
    expect(openWhenLive(recipe)).toBe(true);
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
