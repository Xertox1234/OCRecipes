import { describe, it, expect, vi, beforeEach } from "vitest";
import { coachBlockSchema } from "@shared/schemas/coach-blocks";
import { WEEK_PLAN_CARD_MAX_MEALS } from "@shared/schemas/week-plan";
import { storage } from "../../storage";
import {
  getBlocksSystemPrompt,
  parseBlocksFromContent,
  validateBlocks,
} from "../coach-blocks";
import { deriveCardCapability } from "../coach-pro-chat/card-capability";
import { cardTurnFlags } from "../coach-pro-chat/card-request";
import type { CoachChatParams } from "../coach-pro-chat/types";
import { buildWeekPlanBlock, readWeekPlan } from "../week-plan";

vi.mock("../../storage", () => ({
  storage: {
    getPlannedMealsInRange: vi.fn(),
  },
}));

// 03:30 UTC on the 27th is still the 26th in Los Angeles.
const ctx = {
  userId: "1",
  tz: "America/Los_Angeles",
  now: new Date("2026-11-27T03:30:00Z"),
};
const soup = {
  id: 3,
  plannedDate: "2026-11-27",
  mealType: "dinner",
  name: "Lentil soup",
  servings: "2.00",
  calories: "600",
  recipeId: 9,
  imageUrl: "https://img.test/soup.jpg",
  prepTimeMinutes: 10,
  cookTimeMinutes: 25,
  audience: "self" as const,
  familyProfileId: null,
  eaten: false,
};

describe("buildWeekPlanBlock", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(storage.getPlannedMealsInRange).mockResolvedValue([soup]);
  });

  it("is the user's own today and the six days after it", async () => {
    const block = await buildWeekPlanBlock(ctx);
    expect(block).toEqual({
      type: "week_plan",
      startDate: "2026-11-26",
      snapshot: {
        meals: [
          {
            id: 3,
            plannedDate: "2026-11-27",
            mealType: "dinner",
            name: "Lentil soup",
            servings: 2,
            calories: 600,
            recipeId: 9,
            imageUrl: "https://img.test/soup.jpg",
            minutes: 35,
            audience: "self",
            familyProfileId: null,
            eaten: false,
          },
        ],
      },
    });
    expect(coachBlockSchema.safeParse(block).success).toBe(true);
    expect(storage.getPlannedMealsInRange).toHaveBeenCalledWith(
      "1",
      "2026-11-26",
      "2026-12-02",
      {},
    );
  });

  // The guard on `includeProfileMeals` allows the service's own file, so this
  // is what keeps those meals away from the Coach.
  it.each([
    ["the card", () => buildWeekPlanBlock(ctx)],
    ["a caller that says nothing", () => readWeekPlan("1", "2026-11-26")],
  ])("never asks for a family member's own meals: %s", async (_who, read) => {
    await read();
    const calls = vi.mocked(storage.getPlannedMealsInRange).mock.calls;
    expect(calls).toHaveLength(1);
    expect(calls[0][3]?.includeProfileMeals ?? false).toBe(false);
  });

  it("still parses with nothing planned", async () => {
    vi.mocked(storage.getPlannedMealsInRange).mockResolvedValue([]);
    const block = await buildWeekPlanBlock(ctx);
    expect(block.snapshot.meals).toEqual([]);
    expect(coachBlockSchema.safeParse(block).success).toBe(true);
  });

  // A stored card that doesn't parse is lost whole, so the build cuts to fit.
  it("cuts a long list, a long name and an oversized picture to what a card holds", async () => {
    vi.mocked(storage.getPlannedMealsInRange).mockResolvedValue(
      Array.from({ length: WEEK_PLAN_CARD_MAX_MEALS + 5 }, (_, i) => ({
        ...soup,
        id: i + 1,
        name: "x".repeat(500),
        imageUrl: `data:image/png;base64,${"A".repeat(5000)}`,
      })),
    );
    const block = await buildWeekPlanBlock(ctx);
    expect(block.snapshot.meals).toHaveLength(WEEK_PLAN_CARD_MAX_MEALS);
    expect(block.snapshot.meals[0].name).toHaveLength(200);
    expect(block.snapshot.meals[0].imageUrl).toBeNull();
    expect(coachBlockSchema.safeParse(block).success).toBe(true);
  });
});

describe("a long name with an emoji where the card cuts it", () => {
  // Half an emoji is refused by jsonb, and the whole reply would be lost.
  it("loses the emoji whole", async () => {
    vi.mocked(storage.getPlannedMealsInRange).mockResolvedValue([
      { ...soup, name: `${"x".repeat(199)}😀 stew` },
    ]);
    const block = await buildWeekPlanBlock(ctx);
    expect(block.snapshot.meals[0].name).toBe("x".repeat(199));
  });
});

describe("the week plan request", () => {
  const reply = (block: object) =>
    `Here is your week.\n\`\`\`coach_blocks\n${JSON.stringify([block])}\n\`\`\``;

  it("is read from the reply, and nothing the model wrote in it is kept", () => {
    const parsed = parseBlocksFromContent(
      reply({ type: "week_plan", meals: [{ name: "Invented pie" }] }),
    );
    expect(parsed.weekPlan).toBe(true);
    expect(parsed.blocks).toEqual([]);
  });

  it("is absent when the reply asks for another card", () => {
    expect(
      parseBlocksFromContent(reply({ type: "week_progress" })),
    ).not.toHaveProperty("weekPlan");
  });

  it("drops a whole card the model wrote itself", async () => {
    vi.mocked(storage.getPlannedMealsInRange).mockResolvedValue([soup]);
    expect(validateBlocks([await buildWeekPlanBlock(ctx)])).toEqual([]);
  });
});

describe("offering the week plan card", () => {
  const LINE = '- week_plan: { type: "week_plan" }';
  const RULE = "use one week_plan block";

  it.each([
    ["alone", {}],
    [
      "beside every other card",
      {
        writeCards: true,
        quickLog: true,
        dayProgress: true,
        weekProgress: true,
        moreCharts: true,
        labelCompare: true,
        weeklyReport: true,
        layoutPanel: true,
      },
    ],
  ])("puts its line and its rule in the prompt once, %s", (_name, others) => {
    for (const finder of [false, true]) {
      const prompt = getBlocksSystemPrompt(finder, {
        ...others,
        weekPlan: true,
      });
      expect(prompt.split(LINE)).toHaveLength(2);
      expect(prompt.split(RULE)).toHaveLength(2);
      // The line belongs to the block list, the rule to the rules.
      expect(prompt.indexOf(LINE)).toBeLessThan(prompt.indexOf("\nRules:\n"));
      expect(prompt.indexOf(RULE)).toBeGreaterThan(
        prompt.indexOf("\nRules:\n"),
      );
      expect(prompt.indexOf(RULE)).toBeLessThan(
        prompt.indexOf("Example response"),
      );
    }
  });

  it("says nothing of it to an app that can't draw it", () => {
    expect(getBlocksSystemPrompt(false, { writeCards: true })).not.toContain(
      "week_plan",
    );
  });

  it("is on only for a Coach Pro turn from an app that names it", () => {
    const features = { pantryTracking: true, familyProfiles: true };
    const on = (cardKinds: "week_plan"[] | undefined, isCoachPro = true) =>
      deriveCardCapability({
        ...cardTurnFlags({ writeCards: true, cardKinds }, features, false),
        isCoachPro,
      } as CoachChatParams).weekPlan;
    expect(on(["week_plan"])).toBe(true);
    expect(on(undefined)).toBe(false);
    expect(on(["week_plan"], false)).toBe(false);
  });
});
