import { describe, it, expect } from "vitest";
import { cardToolOptions, deriveCardCapability } from "../card-capability";
import { WRITE_CARD_HANDLERS } from "../../write-cards/registry";
import { WRITE_CARD_KINDS } from "@shared/schemas/coach-write-cards";
import type { CoachChatParams } from "../types";

const params = (p: Partial<CoachChatParams>) =>
  ({ isCoachPro: true, ...p }) as CoachChatParams;

describe("deriveCardCapability", () => {
  it("is off for the free tier whatever the app sent", () => {
    const cap = deriveCardCapability(
      params({ isCoachPro: false, writeCards: true, pantryCard: true }),
    );
    expect(cap.enabled).toBe(false);
    expect(cap.kinds.size).toBe(0);
    expect(cap.quickLog).toBe(false);
  });

  it("collects the optional kinds once", () => {
    const cap = deriveCardCapability(
      params({ writeCards: true, goalsCard: true, familyCard: true }),
    );
    expect([...cap.kinds].sort()).toEqual(["family", "goals"]);
  });

  it("turns the layout panel on only for Coach Pro with write cards (C5)", () => {
    expect(
      deriveCardCapability(params({ writeCards: true, layoutPanelCard: true }))
        .layoutPanel,
    ).toBe(true);
    expect(
      deriveCardCapability(params({ layoutPanelCard: true })).layoutPanel,
    ).toBe(false);
    expect(
      deriveCardCapability(
        params({ isCoachPro: false, writeCards: true, layoutPanelCard: true }),
      ).layoutPanel,
    ).toBe(false);
  });
});

describe("the composed card (Coach v2 Phase 5)", () => {
  it("is on only for Coach Pro with write cards", () => {
    const on = (p: Partial<CoachChatParams>) =>
      deriveCardCapability(params({ composedCard: true, ...p })).composedCard;
    expect(on({ writeCards: true })).toBe(true);
    expect(on({})).toBe(false);
    expect(on({ writeCards: true, isCoachPro: false })).toBe(false);
  });
});

describe("cardToolOptions", () => {
  const cap = deriveCardCapability(
    params({
      writeCards: true,
      pantryCard: true,
      goalsCard: true,
      remindersCard: true,
    }),
  );

  it("drops goals and reminders on a safety turn, keeps pantry", () => {
    expect(cardToolOptions(cap, "safety_refusal")).toEqual({
      writeCards: true,
      pantryCard: true,
    });
  });

  it("offers every enabled kind otherwise", () => {
    expect(cardToolOptions(cap, "general_fact")).toEqual({
      writeCards: true,
      pantryCard: true,
      goalsCard: true,
      remindersCard: true,
    });
  });

  it("family_allergy is offered only on calm turns, like family", () => {
    const withFamily = deriveCardCapability(
      params({ writeCards: true, familyCard: true, familyAllergyCard: true }),
    );
    expect([...withFamily.kinds].sort()).toEqual(["family", "family_allergy"]);
    expect(cardToolOptions(withFamily, "general_fact")).toEqual({
      writeCards: true,
      familyCard: true,
      familyAllergyCard: true,
    });
    expect(cardToolOptions(withFamily, "safety_refusal")).toEqual({
      writeCards: true,
    });
    expect(
      deriveCardCapability(
        params({
          isCoachPro: false,
          writeCards: true,
          familyAllergyCard: true,
        }),
      ).kinds.size,
    ).toBe(0);
  });

  it("gives nothing when cards are off", () => {
    expect(
      cardToolOptions(deriveCardCapability(params({})), "general_fact"),
    ).toEqual({});
  });
});

describe("write-card handler registry", () => {
  it("has handlers for every kind", () => {
    for (const kind of WRITE_CARD_KINDS) {
      expect(Object.keys(WRITE_CARD_HANDLERS[kind]).sort()).toEqual([
        "build",
        "describe",
        "revert",
        "save",
      ]);
    }
  });
});
