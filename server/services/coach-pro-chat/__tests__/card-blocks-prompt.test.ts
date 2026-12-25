import { describe, expect, it } from "vitest";
import { cardTurnFlags, CARD_KINDS } from "../card-request";
import { deriveCardCapability } from "../card-capability";
import { cardBlocksPrompt } from "../write-card-context";
import type { CardKind } from "../card-request";

const capability = (cardKinds: CardKind[]) =>
  deriveCardCapability({
    ...cardTurnFlags(
      { writeCards: true, cardKinds },
      { pantryTracking: true, familyProfiles: true },
      false,
    ),
    isCoachPro: true,
  });

const prompt = (cardKinds: CardKind[]) =>
  cardBlocksPrompt(capability(cardKinds));

// What the chat turn and the eval both tell the Coach it can show.
describe("cardBlocksPrompt", () => {
  it.each([
    ["day_log", '{ type: "day_progress"'],
    ["week_progress", '{ type: "week_progress"'],
    ["week_plan", '{ type: "week_plan"'],
    ["grocery_list", '{ type: "grocery_list"'],
    ["my_recipe", '{ type: "my_recipe"'],
    ["more_charts", "sparkline"],
    ["label_compare", '{ type: "label_compare"'],
    ["weekly_report", '{ type: "weekly_report"'],
    ["layout_panel", '{ type: "layout"'],
    ["composed_card", '{ type: "composed_card"'],
    ["scan_button", "open_scanner"],
  ] as const)("offers %s only to an app that draws it", (kind, line) => {
    expect(prompt([kind])).toContain(line);
    expect(prompt([])).not.toContain(line);
  });

  it("offers the composed card in the panel's place", () => {
    const all = prompt([...CARD_KINDS]);
    expect(all).toContain('{ type: "composed_card"');
    expect(all).not.toContain('{ type: "layout"');
  });

  it("offers no commitment card while Coach's notes are paused", () => {
    const cards = capability([]);
    expect(cardBlocksPrompt(cards)).toContain('type: "commitment_card"');
    expect(cardBlocksPrompt(cards, true)).not.toContain(
      'type: "commitment_card"',
    );
  });
});
