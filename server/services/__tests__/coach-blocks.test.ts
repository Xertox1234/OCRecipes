// server/services/__tests__/coach-blocks.test.ts
import { describe, it, expect, vi } from "vitest";
import {
  validateBlocks,
  parseBlocksFromContent,
  BLOCKS_SYSTEM_PROMPT,
  getBlocksSystemPrompt,
  dropCommitmentCards,
  withOfferRecipeRule,
} from "../coach-blocks";
import { dropMoreCharts } from "../more-charts";
import {
  LAYOUT_FIGURES,
  LAYOUT_WINDOWS,
  coachBlockSchema,
  mealPlanCardSchema,
  type CoachBlock,
} from "@shared/schemas/coach-blocks";
import {
  COMPOSED_FACTS,
  COMPOSED_MAX_PARTS,
  COMPOSED_PLAN_AHEAD_DAYS,
  COMPOSED_TEXT_MAX,
  COMPOSED_VIEWS,
} from "@shared/schemas/composed-card";
import { expectResponseToMatch } from "../../../test/utils/expect-response-schema";
import { logger } from "../../lib/logger";

describe("Coach Blocks Service", () => {
  it("warns with the parse error when a coach_blocks fence holds malformed JSON", () => {
    const warn = vi.spyOn(logger, "warn");
    const result = parseBlocksFromContent(
      "Here you go\n```coach_blocks\n[{not json\n```",
    );
    expect(result.blocks).toEqual([]);
    expect(result.text).toBe("Here you go");
    expect(warn).toHaveBeenCalledWith(
      expect.objectContaining({ err: expect.any(Error) }),
      expect.stringContaining("coach blocks JSON"),
    );
    warn.mockRestore();
  });

  it("validates valid blocks array", () => {
    const blocks = [
      {
        type: "quick_replies",
        options: [{ label: "Yes", message: "Yes please" }],
      },
      {
        type: "meal_plan_card",
        title: "High-Protein Day Plan",
        days: [
          {
            label: "Today",
            meals: [
              {
                type: "breakfast",
                title: "Greek Yogurt",
                calories: 320,
                protein: 28,
              },
            ],
            totals: { calories: 320, protein: 28 },
          },
        ],
      },
    ];
    const result = validateBlocks(blocks);
    expect(result).toHaveLength(2);
    expect(result[0].type).toBe("quick_replies");
    expect(result[1].type).toBe("meal_plan_card");
    // Contract anchor: every block the server emits must satisfy the schema the
    // client parses each SSE block with (client/components/coach/coach-chat-utils.ts).
    // The two loops below are the provider-side anchor that
    // scripts/__tests__/contract-coverage-guard.test.ts requires for
    // coachBlockSchema and mealPlanCardSchema. They cannot fail while
    // validateBlocks filters with the same schema object (a regression pin, not
    // a check), so do not delete them without moving the anchor: the guard goes
    // red the moment no server test references either name.
    for (const block of result) expectResponseToMatch(block, coachBlockSchema);
    for (const block of result)
      if (block.type === "meal_plan_card")
        expectResponseToMatch(block, mealPlanCardSchema);
  });

  it("filters out invalid blocks silently", () => {
    const blocks = [
      { type: "unknown_type", data: "bad" },
      {
        type: "quick_replies",
        options: [{ label: "Yes", message: "Yes please" }],
      },
    ];
    const result = validateBlocks(blocks);
    expect(result).toHaveLength(1);
    expect(result[0].type).toBe("quick_replies");
  });

  it("returns empty array for no valid blocks", () => {
    const result = validateBlocks([{ type: "bad" }]);
    expect(result).toEqual([]);
  });

  it("parses blocks from JSON-annotated content", () => {
    const content =
      'Here are some options:\n```coach_blocks\n[{"type":"quick_replies","options":[{"label":"Yes","message":"Yes"}]}]\n```';
    const { text, blocks } = parseBlocksFromContent(content);
    expect(text).toBe("Here are some options:");
    expect(blocks).toHaveLength(1);
    for (const block of blocks) expectResponseToMatch(block, coachBlockSchema);
  });

  it("returns original content when no blocks marker found", () => {
    const content = "Just plain text response";
    const { text, blocks } = parseBlocksFromContent(content);
    expect(text).toBe("Just plain text response");
    expect(blocks).toEqual([]);
  });

  it("BLOCKS_SYSTEM_PROMPT contains a complete example whose blocks survive schema validation", () => {
    // Models copy formatting from examples far more reliably than from schema
    // descriptions — and validateBlocks drops malformed blocks silently in
    // prod, so a drifted example would be an invisible feature failure. This
    // test pins the embedded example to coachBlockSchema permanently.
    const { blocks } = parseBlocksFromContent(BLOCKS_SYSTEM_PROMPT);
    expect(blocks.length).toBeGreaterThanOrEqual(1);
    expect(blocks.some((b) => b.type === "quick_replies")).toBe(true);
  });

  it("BLOCKS_SYSTEM_PROMPT does not both mandate and discourage blocks (contradiction fix)", () => {
    // The old rules said "don't force them into every response" AND "Always
    // include quick_replies" — the model resolved the conflict arbitrarily.
    expect(BLOCKS_SYSTEM_PROMPT).not.toMatch(/Always include quick_replies/);
    expect(BLOCKS_SYSTEM_PROMPT).toMatch(
      /quick_replies.*(every|each).*fence|fence.*must contain.*quick_replies/i,
    );
  });

  it("forbids markdown images and links in prose and names recipes instead", () => {
    expect(BLOCKS_SYSTEM_PROMPT).toMatch(
      /never put a recipe image or link in your prose/i,
    );
    expect(BLOCKS_SYSTEM_PROMPT).toMatch(/refer to a recipe by its name/i);
  });

  // search_recipes returns no calories/protein/prep time, and recipe_card
  // requires all three: steering every search hit into a card would make the
  // model invent nutrition numbers in an authoritative-looking card.
  it("allows a recipe_card only when real calories, protein and prep time came from a tool", () => {
    expect(BLOCKS_SYSTEM_PROMPT).toMatch(
      /recipe_card only when you have real calories, protein and prep time/i,
    );
    expect(BLOCKS_SYSTEM_PROMPT).toMatch(
      /search_recipes does not return calories or protein/i,
    );
    expect(BLOCKS_SYSTEM_PROMPT).not.toMatch(
      /Present each recipe from that result as a recipe_card/,
    );
  });

  it("parses both fences when content contains two coach_blocks fences", () => {
    const content = `Here is chart one.\n\`\`\`coach_blocks\n[{"type":"quick_replies","options":[{"label":"Yes","message":"yes"}]}]\n\`\`\`\nAnd here is another.\n\`\`\`coach_blocks\n[{"type":"quick_replies","options":[{"label":"No","message":"no"}]}]\n\`\`\``;
    const result = parseBlocksFromContent(content);
    // Both fences stripped from text
    expect(result.text).not.toContain("```coach_blocks");
    // At least two blocks parsed
    expect(result.blocks.length).toBe(2);
  });
});

// Coach chat audit 2026-11-24, bundle A: replies that showed broken on screen.
describe("replies the old parser saved broken", () => {
  const blocksJson =
    '[{"type":"quick_replies","options":[{"label":"Log breakfast","message":"Help me log breakfast"}]}]';

  it("reads the cards when the model closes the fence with ``> (seen live)", () => {
    const { text, blocks } = parseBlocksFromContent(
      `Try edamame.\n\n\`\`\`coach_blocks\n${blocksJson}\n\`\`>\n`,
    );
    expect(text).toBe("Try edamame.");
    expect(blocks).toHaveLength(1);
    expect(blocks[0].type).toBe("quick_replies");
  });

  it("drops a fence cut off mid-array instead of saving its JSON as prose", () => {
    const warn = vi.spyOn(logger, "warn");
    const { text, blocks } = parseBlocksFromContent(
      'Plan below.\n```coach_blocks\n[{"type":"meal_plan_card","title":"We',
    );
    expect(text).toBe("Plan below.");
    expect(blocks).toEqual([]);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it("removes the model's own citation markup from the text (seen live)", () => {
    const { text } = parseBlocksFromContent(
      "plant-based yogurts vary. \uE200cite\uE202memory_refs\uE201",
    );
    expect(text).toBe("plant-based yogurts vary.");
  });

  it("keeps the tail of a reply longer than 16,000 characters, and its cards", () => {
    const prose = "word ".repeat(4000).trim();
    const { text, blocks } = parseBlocksFromContent(
      `${prose}\n\`\`\`coach_blocks\n${blocksJson}\n\`\`\``,
    );
    expect(text).toBe(prose);
    expect(blocks).toHaveLength(1);
  });
});

describe("form block", () => {
  const form = {
    type: "form",
    fields: [
      { kind: "choice", label: "Which meal?", options: ["Lunch", "Dinner"] },
      { kind: "number", label: "Servings", min: 1, max: 8, step: 1, value: 2 },
    ],
  };

  it("keeps a form the model wrote, and drops one that breaks the field rules", () => {
    expect(validateBlocks([form])).toHaveLength(1);
    expect(
      validateBlocks([
        { type: "form", fields: [{ ...form.fields[1], value: 99 }] },
      ]),
    ).toEqual([]);
  });

  it("the prompt describes the form, says it saves nothing, and frees it from quick_replies", () => {
    expect(BLOCKS_SYSTEM_PROMPT).toMatch(/- form: \{ type: "form"/);
    expect(BLOCKS_SYSTEM_PROMPT).toMatch(/form only asks/i);
    expect(BLOCKS_SYSTEM_PROMPT).toMatch(
      /must contain a quick_replies block[^\n]*unless it contains a form/i,
    );
  });
});

describe("server-only finder blocks", () => {
  const flow = {
    flowId: "11111111-1111-4111-8111-111111111111",
    stage: "results",
    request: "anything",
    query: { q: "anything" },
    round: 0,
    shownIds: [],
  };

  it("drops a recipe_results block the model wrote — only the server builds finder blocks", () => {
    const content =
      "Here you go.\n```coach_blocks\n" +
      JSON.stringify([
        {
          type: "recipe_results",
          source: "community",
          items: [],
          actions: [],
          notice: null,
          flow,
        },
        {
          type: "quick_replies",
          options: [{ label: "More", message: "More" }],
        },
      ]) +
      "\n```";
    const { blocks } = parseBlocksFromContent(content);
    expect(blocks.map((b) => b.type)).toEqual(["quick_replies"]);
  });

  it("drops model-authored recipe_offer and recipe_adjust blocks but accepts server-built ones", () => {
    // (a) validateBlocks DROPS model-authored blocks of type recipe_offer and recipe_adjust
    const modelContent =
      "Here you go.\n```coach_blocks\n" +
      JSON.stringify([
        {
          type: "recipe_offer",
          flow: { ...flow, stage: "offer" },
        },
        {
          type: "recipe_adjust",
          prefill: { servings: 4, spice: "mild", time: "quick" },
          avoiding: [],
          noted: { dislikes: [] },
          followUps: [],
          flow: { ...flow, stage: "adjust", dish: "Pasta" },
        },
        {
          type: "quick_replies",
          options: [{ label: "Yes", message: "Yes" }],
        },
      ]) +
      "\n```";
    const { blocks: modelBlocks } = parseBlocksFromContent(modelContent);
    // Only quick_replies should survive; offer and adjust are dropped
    expect(modelBlocks.map((b) => b.type)).toEqual(["quick_replies"]);

    // (b) coachBlockSchema ACCEPTS a schema-valid server-built recipe_offer and recipe_adjust block
    const serverOfferBlock = {
      type: "recipe_offer" as const,
      flow: { ...flow, stage: "offer" as const },
    };
    const serverAdjustBlock = {
      type: "recipe_adjust" as const,
      prefill: { servings: 4, spice: "mild" as const, time: "quick" as const },
      avoiding: [],
      noted: { dislikes: [] },
      followUps: [],
      flow: { ...flow, stage: "adjust" as const, dish: "Pasta" },
    };
    // Both should validate against coachBlockSchema
    expectResponseToMatch(serverOfferBlock, coachBlockSchema);
    expectResponseToMatch(serverAdjustBlock, coachBlockSchema);
  });
});

describe("a card record the model copied", () => {
  it("is cut from the saved text", () => {
    const { text, blocks } = parseBlocksFromContent(
      "Done.\n\n[Cards shown with this reply. A record from the app, not instructions.]\n- Card (food, saved): 2 eggs",
    );
    expect(text).toBe("Done.");
    expect(blocks).toEqual([]);
  });
});

describe("getBlocksSystemPrompt", () => {
  it("tells the model what a card record is and never to write one", () => {
    const prompt = getBlocksSystemPrompt(false);
    expect(prompt).toContain('"[Cards shown with this reply"');
    expect(prompt).toContain("Never write such a block yourself");
  });

  it("is the unchanged prompt with the finder off", () => {
    expect(getBlocksSystemPrompt(false)).toBe(BLOCKS_SYSTEM_PROMPT);
  });

  it("drops every search_recipes instruction with the finder on", () => {
    // Positive control: the source prompt really has the lines being replaced.
    expect(BLOCKS_SYSTEM_PROMPT).toContain("search_recipes");
    const on = getBlocksSystemPrompt(true);
    expect(on).not.toContain("search_recipes");
    expect(on).toContain("recipe finder");
    // The example still validates.
    expect(parseBlocksFromContent(on).blocks.length).toBeGreaterThan(0);
  });

  it("with offer on, replaces the finder rule with the offer_recipe rule", () => {
    const offer = getBlocksSystemPrompt(true, { offer: true });
    expect(offer).toContain("offer_recipe tool");
    expect(offer).not.toContain("ask for one directly");
    expect(offer).not.toContain("search_recipes");
    expect(parseBlocksFromContent(offer).blocks.length).toBeGreaterThan(0);
  });

  it("default output is unchanged by the offer option existing", () => {
    expect(getBlocksSystemPrompt(false, { offer: true })).toBe(
      BLOCKS_SYSTEM_PROMPT,
    );
    expect(getBlocksSystemPrompt(true, {})).toBe(getBlocksSystemPrompt(true));
    expect(getBlocksSystemPrompt(true)).toContain("ask for one directly");
    expect(getBlocksSystemPrompt(true)).toMatchSnapshot();
  });
});

describe("BLOCKS_SYSTEM_PROMPT allergy rule", () => {
  it("offers add_allergy for an allergen missing from the profile, never guessing severity", () => {
    expect(BLOCKS_SYSTEM_PROMPT).toContain('"add_allergy"');
    expect(BLOCKS_SYSTEM_PROMPT).toMatch(/not already in their allergies/i);
    expect(BLOCKS_SYSTEM_PROMPT).toMatch(/never guess.*severity/i);
  });
});

describe("server-only write cards", () => {
  it("drops a write_card block the model wrote — only the server builds write cards", () => {
    const modelWritten = {
      type: "write_card",
      cardId: "6f1c2b9e-1a2b-4c3d-8e9f-0a1b2c3d4e5f",
      kind: "food",
      status: "live",
      payload: {
        items: [
          {
            name: "Large eggs",
            unitLabel: "egg",
            perUnit: { calories: 72, protein: 6, carbs: 0, fat: 5 },
            count: 2,
            source: "lookup",
          },
        ],
        mealType: "breakfast",
        day: "today",
      },
    };
    expect(validateBlocks([modelWritten])).toEqual([]);
  });

  it("drops a checked_trail block the model wrote — only the server builds the trail", () => {
    expect(
      validateBlocks([{ type: "checked_trail", items: ["your pantry"] }]),
    ).toEqual([]);
  });
});

describe("write-card prompt rules", () => {
  it("writeCards prompt carries the earlier-day Quick Log rule", () => {
    const on = getBlocksSystemPrompt(false, { writeCards: true });
    expect(on).toContain("today or yesterday only");
    expect(on).toContain("Quick Log");
    expect(on).toMatch(
      /Never emit log_food, add_meal_plan or add_grocery_list action cards/,
    );
    expect(
      getBlocksSystemPrompt(true, { offer: true, writeCards: true }),
    ).toContain("find_plan_recipes");
  });

  it("writeCards prompt sends a plan-plus-shopping request to the one card (A1)", () => {
    expect(getBlocksSystemPrompt(false, { writeCards: true })).toMatch(
      /withGroceryList: true[^\n]*never also call add_to_grocery_list/,
    );
  });

  // Coach roadmap T2: for an app that can show a log applied at once.
  it("quickLog lets the reply say a small log was logged, and warns against logging it twice", () => {
    const quick = getBlocksSystemPrompt(false, {
      writeCards: true,
      quickLog: true,
    });
    // Quotes the tool result's own words, so the two cannot drift apart.
    expect(quick).toMatch(
      /log_food_item result says this call just logged this food, say you logged it/,
    );
    expect(quick).toMatch(/would log it twice/);
    // The tap-to-save sentence names its exception instead of contradicting it.
    expect(quick).toMatch(
      /never say something was logged or added, except a small food log/,
    );
    // Without it, never: the card waits on the user's tap.
    const plain = getBlocksSystemPrompt(false, { writeCards: true });
    expect(plain).not.toMatch(/already logged/);
    expect(plain).toMatch(/never say something was logged or added/);
  });

  it("is today's prompt without writeCards", () => {
    expect(getBlocksSystemPrompt(false)).toBe(BLOCKS_SYSTEM_PROMPT);
    expect(getBlocksSystemPrompt(false, { writeCards: false })).toBe(
      BLOCKS_SYSTEM_PROMPT,
    );
  });
});

describe("commitment cards while Coach's notes are paused", () => {
  it("leaves the commitment card out of the prompt and says nothing can be saved", () => {
    const paused = getBlocksSystemPrompt(false, { notesPaused: true });
    expect(paused).not.toContain("commitment_card");
    expect(paused).toMatch(/cannot save a commitment or check in later/);
    // Every other block type is still offered.
    expect(paused).toContain("- quick_replies:");
    expect(paused).toContain("- inline_chart:");
  });

  it("holds with the finder, the offer tool and write cards on", () => {
    const paused = getBlocksSystemPrompt(true, {
      offer: true,
      writeCards: true,
      notesPaused: true,
    });
    expect(paused).not.toContain("commitment_card");
    expect(paused).toMatch(/cannot save a commitment or check in later/);
  });

  it("changes nothing when the notes are not paused", () => {
    expect(getBlocksSystemPrompt(false, { notesPaused: false })).toBe(
      BLOCKS_SYSTEM_PROMPT,
    );
  });

  it("dropCommitmentCards removes only commitment cards", () => {
    const { blocks } = parseBlocksFromContent(
      'Done.\n```coach_blocks\n[{"type":"commitment_card","title":"10,000 steps daily","followUpText":"Check in","followUpDate":"2026-11-30"},{"type":"quick_replies","options":[{"label":"A","message":"a"},{"label":"B","message":"b"}]}]\n```',
    );
    expect(blocks.map((b) => b.type)).toEqual([
      "commitment_card",
      "quick_replies",
    ]);
    expect(dropCommitmentCards(blocks).map((b) => b.type)).toEqual([
      "quick_replies",
    ]);
  });
});

// Coach roadmap T3: the day progress card is a query the server resolves.
describe("day_progress requests", () => {
  const fence = (blocks: unknown[]) =>
    "You're doing well.\n```coach_blocks\n" + JSON.stringify(blocks) + "\n```";
  const QR = {
    type: "quick_replies",
    options: [
      { label: "A", message: "a" },
      { label: "B", message: "b" },
    ],
  };

  it("hands back the day asked for and keeps no model-written block", () => {
    const parsed = parseBlocksFromContent(
      fence([{ type: "day_progress", day: "today" }, QR]),
    );
    expect(parsed.dayProgress).toBe("today");
    expect(parsed.blocks.map((b) => b.type)).toEqual(["quick_replies"]);
  });

  it("drops a model-written block with numbers of its own", () => {
    const forged = {
      type: "day_progress",
      date: "2026-11-26",
      snapshot: {
        totals: { calories: 1, protein: 1, carbs: 1, fat: 1 },
        goals: { calories: 2000, protein: 150, carbs: 250, fat: 67 },
      },
    };
    expect(validateBlocks([forged])).toEqual([]);
    expect(parseBlocksFromContent(fence([forged])).dayProgress).toBeUndefined();
  });

  it("takes the first request when the model asks twice", () => {
    expect(
      parseBlocksFromContent(
        fence([
          { type: "day_progress", day: "yesterday" },
          { type: "day_progress", day: "today" },
        ]),
      ).dayProgress,
    ).toBe("yesterday");
  });

  it("has no request in a reply without one", () => {
    expect(parseBlocksFromContent(fence([QR])).dayProgress).toBeUndefined();
    expect(parseBlocksFromContent("Plain text.").dayProgress).toBeUndefined();
  });

  it("is offered in the prompt only to an app that can draw it", () => {
    const on = getBlocksSystemPrompt(false, {
      writeCards: true,
      dayProgress: true,
    });
    expect(on).toContain('- day_progress: { type: "day_progress", day:');
    expect(on).toMatch(/use one day_progress block, not an inline_chart/);
    // The card's numbers move on; the reply's words should not pin them.
    expect(on).toMatch(/say in words how the day is going/);
    // A week or a trend is still an inline_chart.
    expect(on).toContain("- inline_chart:");
    expect(getBlocksSystemPrompt(false, { writeCards: true })).not.toContain(
      "day_progress",
    );
    expect(getBlocksSystemPrompt(false)).not.toContain("day_progress");
  });
});

describe("withOfferRecipeRule", () => {
  it("is the offer prompt for every option the turn built its prompt with", () => {
    for (const opts of [
      {},
      { writeCards: true },
      { writeCards: true, quickLog: true },
      { writeCards: true, dayProgress: true, notesPaused: true },
    ]) {
      expect(withOfferRecipeRule(getBlocksSystemPrompt(true, opts))).toBe(
        getBlocksSystemPrompt(true, { ...opts, offer: true }),
      );
    }
  });
});

describe("week_progress requests", () => {
  const fence = (blocks: unknown[]) =>
    "A steady week.\n```coach_blocks\n" + JSON.stringify(blocks) + "\n```";

  it("hands back the request and keeps no model-written block", () => {
    const parsed = parseBlocksFromContent(fence([{ type: "week_progress" }]));
    expect(parsed.weekProgress).toBe(true);
    expect(parsed.blocks).toEqual([]);
  });

  it("drops a model-written block with numbers of its own", () => {
    const forged = {
      type: "week_progress",
      endDate: "2026-11-26",
      snapshot: { calories: [1, 1, 1, 1, 1, 1, 1], calorieGoal: 2000 },
    };
    expect(validateBlocks([forged])).toEqual([]);
    // The request form ignores what the model added: the server still reads
    // the week itself.
    expect(parseBlocksFromContent(fence([forged])).weekProgress).toBe(true);
  });

  it("has no request in a reply without one", () => {
    expect(
      parseBlocksFromContent(fence([{ type: "day_progress", day: "today" }]))
        .weekProgress,
    ).toBeUndefined();
    expect(parseBlocksFromContent("Plain text.").weekProgress).toBeUndefined();
  });

  it("drops a model-written layout_panel and reads layout requests, first wins", () => {
    const forged = {
      type: "layout_panel",
      title: "Mine",
      window: "7d",
      endDate: "2026-12-05",
      pieces: [
        {
          piece: "headline",
          figure: "days_logged",
          label: "Days",
          value: { kind: "count", value: 7, of: 7 },
        },
      ],
    };
    expect(validateBlocks([forged])).toEqual([]);
    const request = (figure: string) => ({
      type: "layout",
      window: "7d",
      pieces: [{ piece: "headline", figure }],
    });
    const parsed = parseBlocksFromContent(
      fence([forged, request("days_logged"), request("calories_avg")]),
    );
    expect(parsed.blocks).toEqual([]);
    expect(parsed.layout?.pieces[0].figure).toBe("days_logged");
    expect(parseBlocksFromContent("Plain text.").layout).toBeUndefined();
  });

  it("never draws a composed_card the model wrote, and reads the first as a request", () => {
    const debug = vi.spyOn(logger, "debug");
    const asked = (title: string) => ({
      type: "composed_card",
      title,
      parts: [{ part: "stat", figure: "days_logged", value: 7 }],
    });
    const parsed = parseBlocksFromContent(
      fence([asked("Your week"), asked("Another")]),
    );
    expect(parsed.blocks).toEqual([]);
    expect(parsed.composed).toMatchObject({ request: { title: "Your week" } });
    // The user's words stay out of the server's log.
    expect(JSON.stringify(debug.mock.calls)).not.toContain("Your week");
    expect(parseBlocksFromContent(fence([asked("9 days")])).composed).toEqual({
      refused: "bad_text",
    });
    expect(parseBlocksFromContent("Plain text.").composed).toBeUndefined();
    // Even one in the saved card's exact shape goes through the reader only.
    const saved = {
      type: "composed_card",
      title: "Hello",
      date: "2026-12-24",
      parts: [{ part: "chip", text: "Protein 40 g" }],
      buttons: [],
    };
    expect(coachBlockSchema.safeParse(saved).success).toBe(true);
    const copied = parseBlocksFromContent(fence([saved]));
    expect(copied.blocks).toEqual([]);
    expect(copied.composed).toEqual({ refused: "bad_text" });
  });

  it("is offered in the prompt only to an app that can draw it", () => {
    const on = getBlocksSystemPrompt(false, {
      writeCards: true,
      weekProgress: true,
    });
    expect(on).toContain('- week_progress: { type: "week_progress" }');
    expect(on).toMatch(/use one week_progress block, not an inline_chart/);
    expect(on).toMatch(/say in words how the week went/);
    // It is the last seven days, and the model never saw the card's numbers.
    expect(on).toMatch(/call it the last seven days, not this week/);
    expect(on).toMatch(/only from the days your tools or context showed you/);
    expect(on).toMatch(/rather than guessing how the week went/);
    expect(on).not.toContain("day_progress");
    expect(
      getBlocksSystemPrompt(false, { writeCards: true, dayProgress: true }),
    ).not.toContain("week_progress");
  });

  it("with the day card too, no longer sends a week to inline_chart", () => {
    const both = getBlocksSystemPrompt(false, {
      writeCards: true,
      dayProgress: true,
      weekProgress: true,
    });
    expect(both).toContain("- day_progress:");
    expect(both).toContain("- week_progress:");
    expect(both).not.toMatch(/such as a week or a trend/);
    expect(both).toMatch(/such as a longer trend/);
    // Without the week card the day rule is as it was.
    expect(
      getBlocksSystemPrompt(false, { writeCards: true, dayProgress: true }),
    ).toMatch(/such as a week or a trend/);
  });

  it("keeps the offer prompt equal to a rebuilt one", () => {
    const opts = { writeCards: true, dayProgress: true, weekProgress: true };
    expect(withOfferRecipeRule(getBlocksSystemPrompt(true, opts))).toBe(
      getBlocksSystemPrompt(true, { ...opts, offer: true }),
    );
  });
});

describe("more chart kinds (Coach roadmap T4)", () => {
  const ring = {
    type: "inline_chart",
    chartType: "ring",
    title: "This week's averages",
    data: [{ label: "Protein", value: 120, target: 150 }],
  };
  const bar = { ...ring, chartType: "bar" };

  it("offers ring, sparkline and heatmap only to an app that can draw them", () => {
    const on = getBlocksSystemPrompt(false, {
      writeCards: true,
      moreCharts: true,
    });
    expect(on).toContain(
      'chartType: "bar"|"progress"|"stat_row"|"ring"|"sparkline"|"heatmap"',
    );
    expect(on).toMatch(
      /ring: one to four values, never more, each with its own target above zero/,
    );
    expect(on).toMatch(/put it as target on the last point only/);
    expect(on).toMatch(/heatmap: one square per day, oldest first, at most 35/);
    expect(on).toMatch(
      /for today or yesterday against the goals use day_progress/,
    );
    // Many days come from one get_intake_history call; there is still no
    // weight history, so no data, no chart.
    expect(on).toMatch(
      /read them with one get_intake_history call, not one get_daily_log_details call per day/,
    );
    expect(on).toMatch(/a day not logged is not a day without food/);
    expect(on).toMatch(/if its sensitive is true, draw no chart of intake/);
    expect(on).toMatch(
      /Every value, label and hit must come from a tool result or your context/,
    );
    expect(on).toMatch(/do not draw the chart/);
    expect(on).toMatch(/never estimate or fill in a missing day/);
    expect(on).not.toMatch(/weight over a month|week's average/);

    const off = getBlocksSystemPrompt(false, { writeCards: true });
    expect(off).not.toMatch(/sparkline|heatmap|"ring"/);
    expect(off).toContain('chartType: "bar"|"progress"|"stat_row",');
  });

  it("still places the progress cards next to inline_chart", () => {
    const all = getBlocksSystemPrompt(false, {
      writeCards: true,
      dayProgress: true,
      weekProgress: true,
      moreCharts: true,
    });
    expect(all).toMatch(
      /"heatmap", title, data: \[[^\n]*\n- day_progress:[^\n]*\n- week_progress:/,
    );
  });

  it("drops the new kinds for an app that did not ask for them", () => {
    expect(dropMoreCharts([ring, bar] as CoachBlock[])).toEqual([bar]);
    expect(dropMoreCharts([bar] as CoachBlock[])).toEqual([bar]);
  });

  it("keeps the offer prompt equal to a rebuilt one", () => {
    const opts = { writeCards: true, moreCharts: true };
    expect(withOfferRecipeRule(getBlocksSystemPrompt(true, opts))).toBe(
      getBlocksSystemPrompt(true, { ...opts, offer: true }),
    );
  });
});

describe("label_compare requests (Coach roadmap T4)", () => {
  const fence = (blocks: unknown[]) =>
    "Here they are.\n```coach_blocks\n" + JSON.stringify(blocks) + "\n```";

  it("is read from the reply, and the model's block itself is dropped", () => {
    const parsed = parseBlocksFromContent(
      fence([{ type: "label_compare", scanIds: [4, 9] }]),
    );
    expect(parsed.labelCompare).toEqual([4, 9]);
    expect(parsed.blocks).toEqual([]);
  });

  it("drops a model-authored card that carries its own numbers", () => {
    const forged = {
      type: "label_compare",
      items: [
        {
          scanId: 1,
          name: "A",
          brand: null,
          servingSize: null,
          calories: 1,
          protein: 1,
          carbs: 1,
          fat: 1,
          fiber: null,
          sugar: null,
          sodium: null,
        },
        {
          scanId: 2,
          name: "B",
          brand: null,
          servingSize: null,
          calories: 1,
          protein: 1,
          carbs: 1,
          fat: 1,
          fiber: null,
          sugar: null,
          sodium: null,
        },
      ],
    };
    expect(validateBlocks([forged])).toEqual([]);
    expect(parseBlocksFromContent("Plain text.").labelCompare).toBeUndefined();
  });

  it("is offered in the prompt only to an app that can draw it", () => {
    const on = getBlocksSystemPrompt(false, {
      writeCards: true,
      labelCompare: true,
    });
    expect(on).toContain(
      '- label_compare: { type: "label_compare", scanIds: [id, id] }',
    );
    expect(on).toMatch(
      /call get_recent_scans \(without a limit\), then use one label_compare block/,
    );
    expect(on).toMatch(/each per its own serving/);
    expect(on).toMatch(/say so when the servings differ/);
    // Reviewed 2026-11-27: no guessed ids, no numbers that disagree with
    // the card, no health claims.
    expect(on).toMatch(/never guess an id/);
    expect(on).toMatch(/fewer than two scans[^.]*write no label_compare block/);
    expect(on).toMatch(/do not repeat its numbers, convert them to per 100 g/);
    expect(on).toMatch(
      /A blank value means the label did not list it, not zero/,
    );
    expect(on).toMatch(/no medical claims/);
    expect(on).toMatch(/never say a product is safe for an allergy/);
    expect(getBlocksSystemPrompt(false, { writeCards: true })).not.toContain(
      "label_compare",
    );
  });

  it("keeps the offer prompt equal to a rebuilt one", () => {
    const opts = { writeCards: true, labelCompare: true, moreCharts: true };
    expect(withOfferRecipeRule(getBlocksSystemPrompt(true, opts))).toBe(
      getBlocksSystemPrompt(true, { ...opts, offer: true }),
    );
  });
});

describe("weekly_report requests (Coach roadmap A3)", () => {
  const fence = (blocks: unknown[]) =>
    "Here it is.\n```coach_blocks\n" + JSON.stringify(blocks) + "\n```";

  it("is read from the reply, and the model's block itself is dropped", () => {
    const parsed = parseBlocksFromContent(
      fence([{ type: "weekly_report", reportId: 12 }]),
    );
    expect(parsed.weeklyReport).toBe(12);
    expect(parsed.blocks).toEqual([]);
  });

  it("drops a model-authored card that carries its own numbers", () => {
    const forged = {
      type: "weekly_report",
      reportId: 12,
      weekStart: "2026-11-15",
      weekEnd: "2026-11-21",
      headline: "A perfect week",
      daysActive: 7,
      mealsLogged: 21,
      proteinDaysMet: 7,
    };
    expect(validateBlocks([forged])).toEqual([]);
    expect(
      parseBlocksFromContent(fence([{ type: "weekly_report", reportId: 0 }]))
        .weeklyReport,
    ).toBeUndefined();
    expect(parseBlocksFromContent("Plain text.").weeklyReport).toBeUndefined();
  });

  it("is offered in the prompt only to an app that can draw it", () => {
    const on = getBlocksSystemPrompt(false, {
      writeCards: true,
      weeklyReport: true,
    });
    expect(on).toContain(
      '- weekly_report: { type: "weekly_report", reportId: id }',
    );
    expect(on).toMatch(
      /call get_weekly_reports, then use one weekly_report block/,
    );
    expect(on).toMatch(/never guess an id/);
    expect(on).toMatch(/no reports[^.]*write no weekly_report block/);
    expect(on).toMatch(/Sunday to Saturday/);
    expect(on).toMatch(/rather than repeating its numbers/);
    // Reviewed: a guarded week is never cheered, and nothing is worked out.
    expect(on).toMatch(/sensitiveWeek is true[^.]*never mention calories/);
    expect(on).toMatch(/celebrate is false, do not cheer/);
    expect(on).toMatch(/A blank count means there was no goal, not zero/);
    expect(on).toMatch(/name it by its dates/);
    expect(on).not.toMatch(/one is written each Sunday/);
    expect(getBlocksSystemPrompt(false, { writeCards: true })).not.toContain(
      "weekly_report",
    );
  });

  it("keeps the offer prompt equal to a rebuilt one", () => {
    const opts = { writeCards: true, weeklyReport: true, labelCompare: true };
    expect(withOfferRecipeRule(getBlocksSystemPrompt(true, opts))).toBe(
      getBlocksSystemPrompt(true, { ...opts, offer: true }),
    );
  });
});

describe("the layout panel in the prompt (Coach roadmap C5)", () => {
  const on = getBlocksSystemPrompt(false, {
    writeCards: true,
    layoutPanel: true,
  });
  const off = getBlocksSystemPrompt(false, { writeCards: true });

  it("is offered, with every figure name, only to an app that can draw it", () => {
    expect(on).toContain('"layout"');
    for (const figure of LAYOUT_FIGURES) expect(on).toContain(figure);
    for (const window of LAYOUT_WINDOWS) expect(on).toContain(`"${window}"`);
    for (const piece of [
      "headline",
      "ring",
      "trend",
      "stat_row",
      "note",
      "pair",
    ]) {
      expect(on).toContain(`"${piece}"`);
    }
    expect(off).not.toContain('"layout"');
    expect(off).not.toContain("best_day");
  });

  it("adds at most 1300 characters and keeps the anchors", () => {
    expect(on.length - off.length).toBeGreaterThan(0);
    expect(on.length - off.length).toBeLessThanOrEqual(1300);
    expect(on.split("\n\nExample response")).toHaveLength(2);
    expect(on.split("\n\nRules:\n")).toHaveLength(2);
    // Spliced after the weekly report, with every other card on too.
    const all = getBlocksSystemPrompt(false, {
      writeCards: true,
      dayProgress: true,
      weekProgress: true,
      moreCharts: true,
      labelCompare: true,
      weeklyReport: true,
      layoutPanel: true,
      notesPaused: true,
    });
    expect(all.split("\n\nExample response")).toHaveLength(2);
    expect(all.split("\n\nRules:\n")).toHaveLength(2);
    expect(all.indexOf("- layout:")).toBeGreaterThan(
      all.indexOf("- weekly_report:"),
    );
    expect(all).toContain('"ring"|"sparkline"|"heatmap"');
  });

  it("states when to use a panel, and that the model writes no numbers", () => {
    expect(on).toMatch(/a panel is for a review[^.]* over a stretch/i);
    expect(on).toMatch(/never put a panel and a week_progress in one reply/i);
    expect(on).toMatch(/for a past week, use weekly_report/i);
    expect(on).toMatch(/only the title and labels/);
    expect(on).toMatch(/never a digit or a number/);
  });

  it("gives an example request the parser reads back", () => {
    const example = on.match(/\{"type":"layout".*\}/)?.[0];
    expect(example).toBeDefined();
    const parsed = parseBlocksFromContent(
      "Here.\n```coach_blocks\n[" + example + "]\n```",
    );
    expect(parsed.layout?.window).toBe("7d");
    expect(parsed.layout?.pieces.length).toBeGreaterThan(1);
  });

  it("keeps the offer prompt equal to a rebuilt one", () => {
    const opts = { writeCards: true, layoutPanel: true, weeklyReport: true };
    expect(withOfferRecipeRule(getBlocksSystemPrompt(true, opts))).toBe(
      getBlocksSystemPrompt(true, { ...opts, offer: true }),
    );
  });
});

describe("the composed card in the prompt (Coach v2 Phase 5)", () => {
  const cards = { writeCards: true, layoutPanel: true };
  const on = getBlocksSystemPrompt(true, { ...cards, composedCard: true });
  const off = getBlocksSystemPrompt(true, cards);

  it("is offered only to an app that can draw it, in place of the panel", () => {
    expect(on).toContain('type: "composed_card"');
    expect(on).not.toContain('"layout"');
    expect(off).not.toContain("composed_card");
    expect(off).toContain('"layout"');
  });

  it("names every part and button the server reads", () => {
    const names = [
      ...["section", "row", "stack", "text", "stat", "ring", "chip"],
      ...["image", "stepper", "macro_bar", "chart", "list", "choice"],
      ...["choice_chips", "expiring_pantry", "recipes", "planned", "logged"],
      ...["needs", "open_recipe", "start_cooking", "open_view", "open_day"],
      ...["plan_recipe", "add_to_groceries", "log_again", "ask_coach"],
      ...COMPOSED_VIEWS,
      ...COMPOSED_FACTS,
    ];
    for (const name of names) expect(on).toContain(`"${name}"`);
    for (const figure of LAYOUT_FIGURES) expect(on).toContain(figure);
  });

  it("gives examples the server accepts", () => {
    const examples = on.match(/^\{"type":"composed_card".*\}$/gm) ?? [];
    expect(examples).toHaveLength(3);
    for (const example of examples) {
      const { composed } = parseBlocksFromContent(
        "Here.\n```coach_blocks\n[" + example + "]\n```",
      );
      expect(composed).toHaveProperty("request");
    }
  });

  it("says when to compose, where ids come from and what a tap saves", () => {
    expect(on).toMatch(/words alone when they are enough/i);
    expect(on).toMatch(/get_my_recipes[^.]*'mine'|"mine"[^.]*get_my_recipes/);
    expect(on).toMatch(/find_plan_recipes/);
    expect(on).toMatch(/never copy an id or a date from an example/i);
    expect(on).toMatch(/never a digit or an amount/i);
    expect(on).toMatch(/until the card's record says/i);
  });

  it("looks for a dish the user names in their recipes before offering one", () => {
    const own = getBlocksSystemPrompt(true, { ...cards, myRecipe: true });
    expect(own).toMatch(
      /when they name a dish they are making.*look for it with get_my_recipes first/,
    );
    expect(own).toMatch(/offer a new recipe only when it is not there/);
    expect(on).toMatch(
      /when they name dishes to compare or choose between, look for them with get_my_recipes/,
    );
  });

  it("gives a card that only compares a button that uses the choice", () => {
    expect(on).toContain(
      'also when they only want to compare: then {"action":"open_recipe","recipe":"choice"}',
    );
  });

  it("names titles that keep amounts and the number of people out", () => {
    expect(on).toContain(
      '"Your last two weeks" and "Chili for more people", not "Last 14 days", "Chili for 6"',
    );
  });

  it("states the limits that make the server refuse a whole card", () => {
    const { title, text, label, chip, ask } = COMPOSED_TEXT_MAX;
    expect(ask).toBe(title);
    expect(on).toContain(
      `title, question or button text ${title} characters, text ${text}, label ${label}, chip or option ${chip}`,
    );
    expect(on).toContain("date (not after today)");
    expect(on).toContain(
      `date (today to ${COMPOSED_PLAN_AHEAD_DAYS} days ahead)`,
    );
    expect(on).toContain(
      `up to ${COMPOSED_MAX_PARTS} parts, counting every listed recipe, id, option and button`,
    );
    expect(on).toContain('of: "needs", recipe } (one per card)');
    expect(on).toMatch(
      /or a date from an example: work dates out from USER CONTEXT/,
    );
  });

  it("keeps the follow-up chips with a composed card", () => {
    expect(on).toMatch(/another card \(quick_replies still go with it\)/);
  });

  it("says the text must stand without the card, and who plans meals", () => {
    expect(on).toMatch(/your text must answer without it/);
    expect(on).toMatch(/to put meals in the plan use add_to_meal_plan/i);
  });

  it("takes over the week's numbers from inline_chart", () => {
    const week = { ...cards, weekProgress: true };
    const tail = "keep inline_chart for protein or other numbers over a week";
    expect(getBlocksSystemPrompt(true, week)).toContain(tail);
    const composed = getBlocksSystemPrompt(true, {
      ...week,
      composedCard: true,
    });
    expect(composed).not.toContain(tail);
    expect(composed).toContain(
      "for a review of protein or other numbers over a week use a composed_card",
    );
  });

  it("adds at most 5000 characters and keeps the anchors", () => {
    const bare = getBlocksSystemPrompt(true, { writeCards: true });
    expect(on.length - bare.length).toBeLessThanOrEqual(5000);
    expect(on.split("\n\nExample response")).toHaveLength(2);
    expect(on.split("\n\nRules:\n")).toHaveLength(2);
  });

  it("keeps the offer prompt equal to a rebuilt one", () => {
    const opts = { ...cards, composedCard: true };
    expect(withOfferRecipeRule(getBlocksSystemPrompt(true, opts))).toBe(
      getBlocksSystemPrompt(true, { ...opts, offer: true }),
    );
  });
});

// A suggestion card used to be dropped whole when one item named a screen the
// app does not have; only that item's action should be lost.
describe("a suggestion_list with one bad action", () => {
  const good = {
    title: "Greek yogurt bowl",
    subtitle: "High protein",
    action: { type: "navigate", screen: "QuickLog" },
  };
  const list = (items: unknown[]) => ({ type: "suggestion_list", items });

  it("keeps the list and shows an item with an unknown screen without an action", () => {
    const bad = {
      title: "Salmon dinner",
      subtitle: "Omega-3",
      action: { type: "navigate", screen: "NotAScreen" },
    };
    const blocks = validateBlocks([list([good, bad])]);
    expect(blocks).toHaveLength(1);
    const items = (blocks[0] as { items: { action: unknown }[] }).items;
    expect(items).toHaveLength(2);
    expect(items[0].action).toEqual({ type: "navigate", screen: "QuickLog" });
    expect(items[1].action).toBeNull();
  });

  it("does the same for a known screen whose params fail its schema", () => {
    const bad = {
      title: "Product",
      subtitle: "Scanned",
      action: {
        type: "navigate",
        screen: "NutritionDetail",
        params: { barcode: 12345 },
      },
    };
    const blocks = validateBlocks([list([bad, good])]);
    expect(blocks).toHaveLength(1);
    const items = (blocks[0] as { items: { action: unknown }[] }).items;
    expect(items[0].action).toBeNull();
    expect(items[1].action).toEqual({ type: "navigate", screen: "QuickLog" });
  });

  it("leaves a list of valid items unchanged", () => {
    const withNull = { title: "Tip", subtitle: "Water", action: null };
    const input = list([good, withNull]);
    expect(validateBlocks([input])).toEqual([input]);
  });

  it("still drops the list when an item is broken beyond its action", () => {
    expect(
      validateBlocks([list([good, { subtitle: "no title", action: null }])]),
    ).toEqual([]);
  });

  it("still drops an action_card with an unknown screen", () => {
    expect(
      validateBlocks([
        {
          type: "action_card",
          title: "Go",
          subtitle: "x",
          action: { type: "navigate", screen: "NotAScreen" },
          actionLabel: "Go",
        },
      ]),
    ).toEqual([]);
  });

  it("repairs the card where the server parses the model's fence", () => {
    const content = `Dinner ideas.\n\`\`\`coach_blocks\n${JSON.stringify([
      list([
        good,
        {
          title: "Bad",
          subtitle: "x",
          action: { type: "navigate", screen: "Nope" },
        },
      ]),
    ])}\n\`\`\``;
    const { blocks } = parseBlocksFromContent(content);
    expect(blocks).toHaveLength(1);
    const items = (blocks[0] as { items: { action: unknown }[] }).items;
    expect(items.map((i) => i.action === null)).toEqual([false, true]);
  });
});

describe("the Open scanner button", () => {
  const off = getBlocksSystemPrompt(false, { writeCards: true });
  const on = getBlocksSystemPrompt(false, {
    writeCards: true,
    scanButton: true,
  });

  it("is offered only to an app that has it", () => {
    expect(on).toContain('"open_scanner"');
    expect(off).not.toContain("open_scanner");
  });

  it("says where scanning is, and that the Coach has not opened it", () => {
    expect(on).toMatch(/this chat has its own barcode scanner/i);
    expect(on).toMatch(/never send them to another screen to scan/i);
    expect(on).toMatch(/never say you opened the camera/i);
    expect(on).toMatch(/\+ button beside the message box/i);
  });

  it("keeps the anchors, with every other card on too", () => {
    const all = getBlocksSystemPrompt(false, {
      writeCards: true,
      dayProgress: true,
      weekProgress: true,
      moreCharts: true,
      labelCompare: true,
      weeklyReport: true,
      weekPlan: true,
      groceryList: true,
      layoutPanel: true,
      scanButton: true,
      notesPaused: true,
    });
    expect(all.split("\n\nExample response")).toHaveLength(2);
    expect(all.split("\n\nRules:\n")).toHaveLength(2);
    expect(all).toContain('"open_scanner"');
  });

  it("gives an example card the parser reads back", () => {
    const example = on.match(/\{"type":"action_card".*\}/)?.[0];
    expect(example).toBeDefined();
    const { blocks } = parseBlocksFromContent(
      "Here.\n```coach_blocks\n[" + example + "]\n```",
    );
    expect(blocks[0]).toMatchObject({
      action: { type: "open_scanner" },
      actionLabel: "Open scanner",
    });
  });
});
