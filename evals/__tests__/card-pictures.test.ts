import { describe, expect, it } from "vitest";
import { picturesOf, type SavedCardRun } from "../lib/card-pictures";

const chips = { type: "quick_replies" as const, options: [] };
const chart = {
  type: "action_card" as const,
  title: "Scan a barcode",
  subtitle: "It comes back here",
  action: { type: "open_scanner" as const },
  actionLabel: "Open scanner",
};
const row = {
  sample: 1,
  message: "m",
  text: "t",
  blocks: [],
  kind: "words" as const,
  asked: [],
};
const run = (
  results: SavedCardRun["results"],
  noReply: SavedCardRun["noReply"] = [],
): SavedCardRun => ({ model: "x", results, noReply });

describe("picturesOf", () => {
  it("leaves out words and suggested replies alone", () => {
    const ids = picturesOf(
      run([
        { ...row, id: "words" },
        { ...row, id: "chips", blocks: [chips] },
        { ...row, id: "card", blocks: [chart, chips] },
        { ...row, id: "card", sample: 2, blocks: [chart] },
      ]),
      String,
    ).map((p) => p.id);
    expect(ids).toEqual(["card", "card-2"]);
  });

  it("shows a reply whose card never came, and says so", () => {
    const notes = picturesOf(
      run([
        { ...row, id: "cut", kind: "cut_off" },
        { ...row, id: "none", kind: "empty", text: "" },
        { ...row, id: "save", kind: "ready", asked: ["save_plan"] },
        {
          ...row,
          id: "drawn",
          kind: "ready",
          asked: ["action_card"],
          blocks: [chart],
        },
      ]),
      String,
    ).map((p) => p.note);
    expect(notes).toEqual([
      "The reply was cut off",
      "The Coach answered with nothing",
      "Asked for save_plan, which is not drawn here",
      null,
    ]);
  });

  it("says why a week plan with nothing coming up shows no card", () => {
    // The app would load the plan and say so; no picture loads anything.
    const week = {
      type: "week_plan" as const,
      startDate: "2027-02-10",
      snapshot: { meals: [] },
    };
    const [picture] = picturesOf(
      run([{ ...row, id: "week", asked: ["week_plan"], blocks: [week] }]),
      String,
    );
    expect(picture.note).toMatch(/no meals coming up/);
  });

  const dinner = {
    id: 1,
    plannedDate: "2027-02-10",
    mealType: "dinner",
    name: "Salmon",
    servings: 1,
    calories: 500,
    recipeId: null,
    imageUrl: null,
    minutes: null,
    audience: "self" as const,
    familyProfileId: null,
    eaten: false,
  };
  it.each([
    ["was eaten", { eaten: true }, true],
    ["is one family member's", { audience: "profile" as const }, true],
    ["was the day before", { plannedDate: "2027-02-09" }, true],
    ["is still to come", {}, false],
  ])("counts a week plan's meal that %s", (_, over, none) => {
    const week = {
      type: "week_plan" as const,
      startDate: "2027-02-10",
      snapshot: { meals: [{ ...dinner, ...over }] },
    };
    const [picture] = picturesOf(
      run([{ ...row, id: "week", asked: ["week_plan"], blocks: [week] }]),
      String,
    );
    expect(picture.note !== null).toBe(none);
  });

  it("shows a refused card and why, and a message with no reply", () => {
    const pictures = picturesOf(
      run(
        [
          {
            ...row,
            id: "bad",
            composed: { made: false, refused: "bad_text" },
          },
        ],
        [{ id: "lost" }],
      ),
      (id) => `asked ${id}`,
    );
    expect(pictures).toEqual([
      expect.objectContaining({
        id: "bad",
        note: "The server left a card out: bad_text",
      }),
      {
        id: "lost",
        message: "asked lost",
        text: "",
        blocks: [],
        note: "This message got no reply",
      },
    ]);
  });
});
