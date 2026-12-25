import { describe, it, expect } from "vitest";
import { buildCoachStreamBody, EXTRA_CARD_KINDS } from "../coach-stream-body";

describe("buildCoachStreamBody", () => {
  it("startStream body carries writeCards and liveCard", () => {
    expect(
      buildCoachStreamBody("make it three eggs", "tk", {
        writeCards: true,
        liveCard: {
          cardId: "11111111-1a2b-4c3d-8e9f-0a1b2c3d4e5f",
          edits: { counts: [3] },
        },
      }),
    ).toEqual({
      content: "make it three eggs",
      turnKey: "tk",
      writeCards: true,
      cardKinds: [
        "pantry",
        "goals",
        "allergy",
        "plan_shop",
        "quick_log",
        "day_progress",
        "week_progress",
        "more_charts",
        "label_compare",
        "weekly_report",
        "reminders",
        "family",
        "layout_panel",
        "family_allergy",
        "scan_button",
      ],
      liveCard: {
        cardId: "11111111-1a2b-4c3d-8e9f-0a1b2c3d4e5f",
        edits: { counts: [3] },
      },
    });
  });

  it("names the new home's cards only for the new home", () => {
    const kinds = (extras: object) =>
      buildCoachStreamBody("hi", "tk", extras).cardKinds;
    expect(kinds({ writeCards: true })).toEqual([...EXTRA_CARD_KINDS]);
    expect(kinds({ writeCards: true, homeCards: true })).toEqual([
      ...EXTRA_CARD_KINDS,
      "day_log",
      "week_plan",
      "grocery_list",
      "my_recipe",
      "composed_card",
    ]);
    expect(kinds({ homeCards: true })).toBeUndefined();
  });

  it("keeps today's fields and omits what is unset", () => {
    expect(
      buildCoachStreamBody("hi", "tk", {
        warmUpId: "w",
        screenContext: "s",
        openingBrief: "full",
      }),
    ).toEqual({
      content: "hi",
      turnKey: "tk",
      warmUpId: "w",
      screenContext: "s",
      openingBrief: "full",
    });
    expect(buildCoachStreamBody("hi", "tk", { warmUpId: null })).toEqual({
      content: "hi",
      turnKey: "tk",
    });
  });

  it("carries the question a Regenerate replaces", () => {
    expect(buildCoachStreamBody("hi", "tk", { regenerateOf: 41 })).toEqual({
      content: "hi",
      turnKey: "tk",
      regenerateOf: 41,
    });
  });

  it("declares the pantry card only together with write cards", () => {
    expect(buildCoachStreamBody("hi", "tk", { writeCards: true })).toEqual({
      content: "hi",
      turnKey: "tk",
      writeCards: true,
      cardKinds: [
        "pantry",
        "goals",
        "allergy",
        "plan_shop",
        "quick_log",
        "day_progress",
        "week_progress",
        "more_charts",
        "label_compare",
        "weekly_report",
        "reminders",
        "family",
        "layout_panel",
        "family_allergy",
        "scan_button",
      ],
    });
    expect(buildCoachStreamBody("hi", "tk", {})).not.toHaveProperty(
      "cardKinds",
    );
  });
});

describe("card taps (Coach roadmap C2)", () => {
  const taps = [{ messageId: 2, blockIndex: 0, control: "view" as const }];

  it("sends the taps", () => {
    expect(
      buildCoachStreamBody("hi", "k", { cardTaps: taps }).cardTaps,
    ).toEqual(taps);
  });

  it("leaves out an empty list", () => {
    expect(
      buildCoachStreamBody("hi", "k", { cardTaps: [] }),
    ).not.toHaveProperty("cardTaps");
  });
});
