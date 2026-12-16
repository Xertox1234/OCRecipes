import { describe, expect, it } from "vitest";
import type { CoachBlock } from "@shared/schemas/coach-blocks";

import {
  blockReceipt,
  latestAssistantId,
  openWhenLive,
  shownWhenFolded,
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
