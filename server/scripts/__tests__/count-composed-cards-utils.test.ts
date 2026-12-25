import { describe, expect, it } from "vitest";
import {
  COMPOSED_CARD_OTHER_PARTS,
  COMPOSED_CARD_SAMPLES,
} from "@shared/constants/composed-card-samples";
import type { ComposedCardBlock } from "@shared/schemas/composed-card";
import { composedShape, countShapes } from "../count-composed-cards-utils";

const card = (over: Partial<ComposedCardBlock>): ComposedCardBlock => ({
  type: "composed_card",
  title: "Secret stew",
  date: "2026-12-25",
  parts: [{ part: "text", text: "Private words" }],
  buttons: [],
  ...over,
});

describe("composedShape", () => {
  it("names the parts and buttons, at any depth, once each", () => {
    const recipe = { source: "mine" as const, id: 7 };
    const shape = composedShape(
      card({
        parts: [
          {
            part: "section",
            title: "Private title",
            parts: [
              {
                part: "row",
                parts: [
                  { part: "stat", label: "Calories", value: 520, unit: "kcal" },
                  { part: "stat", label: "Protein", value: 31, unit: "g" },
                ],
              },
              {
                part: "list",
                rows: [
                  {
                    kind: "logged",
                    name: "Rye toast",
                    loggedOn: "2026-12-23",
                    mealType: "breakfast",
                    calories: 90,
                    protein: 3,
                    button: {
                      id: "row-1",
                      action: "log_again",
                      options: [
                        { label: "Log again", target: { logIds: [150613] } },
                      ],
                    },
                  },
                ],
              },
            ],
          },
        ],
        buttons: [
          {
            id: "main",
            action: "open_recipe",
            options: [{ label: "Open Secret stew", target: { recipe } }],
          },
        ],
      }),
    );
    expect(shape).toBe("list(logged), stat | log_again, open_recipe");
  });

  it("says so when a card has no button", () => {
    expect(composedShape(card({}))).toBe("text | no button");
  });

  it("never prints a word or number from the card", () => {
    const cards = [
      ...Object.values(COMPOSED_CARD_SAMPLES),
      COMPOSED_CARD_OTHER_PARTS,
    ];
    expect(cards.length).toBeGreaterThan(3);
    for (const c of cards) {
      expect(composedShape(c)).toMatch(/^[a-z_(), ]+ \| [a-z_, ]+$/);
      expect(composedShape(c)).not.toContain(c.title);
    }
  });

  it("is the same for the same parts in another order", () => {
    const stat = {
      part: "stat" as const,
      label: "Calories",
      value: 1,
      unit: "kcal" as const,
    };
    const text = { part: "text" as const, text: "Words" };
    expect(composedShape(card({ parts: [stat, text] }))).toBe(
      composedShape(card({ parts: [text, stat] })),
    );
  });
});

describe("countShapes", () => {
  it("counts the shapes, most used first, and what it can't read", () => {
    const stat = card({
      parts: [{ part: "stat", label: "Days", value: 4, unit: "days" }],
    });
    expect(
      countShapes([card({}), stat, stat, { type: "composed_card" }, null]),
    ).toEqual({
      total: 5,
      unreadable: 2,
      shapes: [
        ["stat | no button", 2],
        ["text | no button", 1],
      ],
    });
  });
});
