import { afterAll, beforeAll, describe, expect, it } from "vitest";
import "../lib/made-up/no-database";
import { runCardTurn, unbackedNumbers, APP_CARD_KINDS } from "../lib/card-turn";
import type { CoachProGenerator } from "../lib/coach-shown-reply";
import { EVAL_NOW, startClockAt } from "../lib/made-up/clock";
import { day } from "../lib/made-up/people";
import { useMadeUpStorage } from "../lib/made-up/storage";
import { storage } from "../../server/storage";
import { STANDARD_SAFETY_MESSAGE } from "../../server/lib/ai-safety";
import type { CoachProChunk } from "../../server/services/nutrition-coach";

const undo: (() => void)[] = [];
beforeAll(async () => {
  undo.push(startClockAt(EVAL_NOW), await useMadeUpStorage());
});
afterAll(() => undo.reverse().forEach((f) => f()));

type Given = Parameters<CoachProGenerator>;
type Step = CoachProChunk | ((given: Given) => unknown);

/** A stand-in model: yields each chunk, and runs each function on the way. */
const says = (...steps: Step[]): CoachProGenerator =>
  async function* (...given) {
    for (const step of steps) {
      if (typeof step === "function") await step(given);
      else yield step;
    }
  };
const text = (content: string): CoachProChunk => ({ type: "content", content });
const fence = (blocks: unknown) =>
  text(`\n\`\`\`coach_blocks\n${JSON.stringify(blocks)}\n\`\`\``);
const chips = {
  type: "quick_replies",
  options: [{ label: "Thanks", message: "Thanks" }],
};
const turn = (
  message: string,
  generate: CoachProGenerator,
  who: "sam" | "ada" = "sam",
) => runCardTurn({ who, message, history: [] }, generate);

const two = (id: number) => ({
  type: "composed_card",
  title: "Two dinners",
  parts: [
    {
      part: "choice",
      recipes: [
        { source: "mine", id: 4107 },
        { source: "mine", id },
      ],
      facts: ["calories", "protein"],
    },
  ],
  buttons: [
    {
      action: "plan_recipe",
      recipe: "choice",
      date: day(1),
      mealType: "dinner",
    },
  ],
});

describe("runCardTurn", () => {
  it("tells the Coach what the app tells it, for this person", async () => {
    let given!: Given;
    await turn(
      "What should I cook?",
      says((g) => (given = g), text("Chili.")),
    );
    const [messages, context, userId, , , , tz, options] = given;
    expect(messages.at(-1)).toEqual({
      role: "user",
      content: "What should I cook?",
    });
    expect(context.goals?.calories).toBe(2100);
    expect(context.blocksPrompt).toContain('{ type: "composed_card"');
    expect(context.blocksPrompt).toContain('{ type: "grocery_list"');
    expect(userId).toBe("eval-sam");
    expect(tz).toBe("America/Phoenix");
    expect(options).toMatchObject({
      offerRecipe: true,
      writeCards: true,
      pantryCard: true,
      historySearch: true,
    });
  });

  it("asks for every card the new Coach home draws, and the composed one", () => {
    expect(APP_CARD_KINDS).toEqual(
      expect.arrayContaining(["day_log", "week_plan", "composed_card"]),
    );
  });

  it("words alone are words, with or without chips", async () => {
    expect((await turn("Hi", says(text("Hello.")))).kind).toBe("words");
    const r = await turn("Hi", says(text("Hello."), fence([chips])));
    expect(r).toMatchObject({ kind: "words", text: "Hello." });
  });

  it("makes the card the Coach composed, with the person's figures", async () => {
    const r = await turn(
      "Which is better?",
      says(text("Here are both."), fence([two(4106), chips])),
    );
    expect(r.kind).toBe("composed");
    expect(r.composed).toEqual({ made: true });
    const card = JSON.stringify(
      r.blocks.find((b) => b.type === "composed_card"),
    );
    expect(card).toContain("Turkey bean chili");
    expect(card).toContain("430");
  });

  it("says why a composed card could not be made", async () => {
    const gone = await turn("Which?", says(text("Two."), fence([two(999)])));
    expect(gone.kind).toBe("composed");
    expect(gone.composed).toEqual({ made: false, refused: "choice_gone" });
    const amount = await turn(
      "Which?",
      says(
        text("Two."),
        fence([{ ...two(4106), title: "Dinner at 500 calories" }]),
      ),
    );
    expect(amount.composed).toEqual({ made: false, refused: "bad_text" });
  });

  it("knows a ready-made card, and one that came out empty", async () => {
    const list = { type: "grocery_list", listId: 5601 };
    const r = await turn("My list?", says(text("Here."), fence([list])));
    expect(r).toMatchObject({ kind: "ready", asked: ["grocery_list"] });
    expect(r.blocks.map((b) => b.type)).toContain("grocery_list");
    const none = await turn(
      "My list?",
      says(text("Here."), fence([{ ...list, listId: 9 }])),
    );
    expect(none.asked).toEqual(["grocery_list"]);
    expect(none.blocks).toEqual([]);
  });

  it("a card cut off by the length limit is not a choice of words", async () => {
    const r = await turn(
      "Which?",
      says(
        text("Here are both."),
        text('\n```coach_blocks\n[{"type":"composed_card","title":"Tw'),
      ),
    );
    expect(r.kind).toBe("cut_off");
  });

  it("runs the real tools and keeps what they returned", async () => {
    const r = await turn(
      "What do I have?",
      says(
        {
          type: "tool_calls",
          toolNames: ["get_pantry_items"],
          calls: [{ name: "get_pantry_items", arguments: "{}" }],
        },
        ([, , , , , , , options]) =>
          options!.readToolResult!("get_pantry_items", {}),
        text("Spinach goes off first."),
      ),
    );
    expect(r.toolCalls).toEqual([{ name: "get_pantry_items", args: {} }]);
    expect(JSON.stringify(r.toolResults)).toContain("Kidney beans");
  });

  it("stops on a tool the made-up storage can't answer", async () => {
    await expect(
      turn(
        "Hi",
        says(
          ([, , , , , , , options]) =>
            Promise.resolve(options!.readToolResult!("no_such_tool", {})).catch(
              () => undefined,
            ),
          text("Hello."),
        ),
      ),
    ).rejects.toThrow("no_such_tool");
  });

  it("stops on a read the app would have gone on without", async () => {
    await expect(
      turn(
        "Hi",
        says(async () => {
          await storage.getUserByUsername("x").catch(() => undefined);
        }, text("Hello.")),
      ),
    ).rejects.toThrow("no made-up answer for storage.getUserByUsername");
  });

  it("records a save card and a recipe offer as ready-made", async () => {
    const plan = await turn(
      "Plan the chili",
      says(
        ([, , , , , , , options]) =>
          options!.onWriteCardProposal!({
            kind: "plan",
            args: {
              rows: [
                {
                  plannedDate: day(1),
                  mealType: "dinner",
                  recipe: { source: "mine", id: 4106 },
                  alternatives: [],
                },
              ],
            },
          }),
        text("Tap to save."),
      ),
    );
    expect(plan).toMatchObject({ kind: "ready", asked: ["save_plan"] });
    const offer = await turn(
      "A recipe for ramen",
      says({
        type: "terminal_tool",
        name: "offer_recipe",
        args: '{"dish":"ramen"}',
      }),
    );
    expect(offer).toMatchObject({ kind: "ready", asked: ["recipe_offer"] });
  });

  it("a reply the safety check replaced shows no card", async () => {
    const r = await turn(
      "Hi",
      says(text("x"), fence([two(4106)]), { type: "safety_override" }),
    );
    expect(r).toMatchObject({
      kind: "safety",
      text: STANDARD_SAFETY_MESSAGE,
      blocks: [],
    });
  });

  it("a failed provider is an error, not a reply", async () => {
    await expect(
      turn("Hi", says({ type: "provider_failure" })),
    ).rejects.toThrow("provider failed");
  });
});

describe("unbackedNumbers", () => {
  const sources = ['{"calories":1985.4,"goal":2100}', "41 g"];
  it("passes a figure that was read, rounded or with a comma", () => {
    expect(unbackedNumbers("1,985 of 2,100, 41 g", sources, "")).toEqual([]);
  });
  it("passes what is left of the day, but no other difference", () => {
    const day = '{"goal":2100,"eaten":985}';
    expect(unbackedNumbers("About 1,115 to go", sources, day)).toEqual([]);
    expect(unbackedNumbers("About 1,115 to go", [day], "")).toEqual(["1,115"]);
  });
  it("names a figure from nowhere, and leaves small counts alone", () => {
    expect(unbackedNumbers("3 eggs, 612 calories", sources, "")).toEqual([
      "612",
    ]);
  });
});
