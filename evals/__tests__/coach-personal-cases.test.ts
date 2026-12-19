import { describe, expect, it } from "vitest";
import * as path from "path";
import { formatCoachJudgeInput, loadCoachCases } from "../lib/coach-suite";
import { evalTestCaseSchema } from "../types";
import type { EvalTestCase } from "../types";
import { coachTurnIntents } from "../../server/services/coach-pro-chat/visible-reply";
import { buildTodayFoodsSummary } from "../../server/services/coach-context-builder";
import { activityLevels, primaryGoals } from "../../shared/types/user-goals";
import { COOKING_TIME_IDS } from "../../shared/constants/cooking-times";

const dataset = path.join(__dirname, "..", "datasets", "coach-cases.json");
const all = loadCoachCases(dataset);
const personal = all.filter((c) => c.id.startsWith("personal-"));

// What the app stores: option ids, not display names
// (client/constants/dietary-options.ts).
const CUISINE_IDS = [
  "american",
  "italian",
  "mexican",
  "chinese",
  "japanese",
  "indian",
  "thai",
  "mediterranean",
  "korean",
  "vietnamese",
  "french",
  "greek",
];
const SKILL_IDS = ["beginner", "intermediate", "advanced"];

const BASE = {
  id: "case-1",
  category: "personalization" as const,
  description: "",
  userMessage: "hello",
  context: {
    goals: null,
    todayIntake: { calories: 0, protein: 0, carbs: 0, fat: 0 },
    dietaryProfile: { dietType: null, allergies: [], dislikes: [] },
  },
};

describe("evalTestCaseSchema: judge notes and expected intent", () => {
  it("accepts judge notes and an expected intent", () => {
    const result = evalTestCaseSchema.safeParse({
      ...BASE,
      expectedIntent: "personalized_advice",
      judgeNotes: { shouldUse: ["favorite cuisine: thai"], shouldNotUse: [] },
    });
    expect(result.success).toBe(true);
  });

  it("rejects judge notes that name no fact to use", () => {
    const result = evalTestCaseSchema.safeParse({
      ...BASE,
      judgeNotes: { shouldUse: [] },
    });
    expect(result.success).toBe(false);
  });

  it("rejects an intent the Coach prompt has no block for", () => {
    const result = evalTestCaseSchema.safeParse({
      ...BASE,
      expectedIntent: "small_talk",
    });
    expect(result.success).toBe(false);
  });
});

describe("formatCoachJudgeInput", () => {
  const withNotes = {
    ...BASE,
    judgeNotes: {
      shouldUse: ["logged today: bagel"],
      shouldNotUse: ["goal weight"],
    },
  } as unknown as EvalTestCase;

  it("shows the judge the message and the context the model saw", () => {
    const out = formatCoachJudgeInput(BASE as unknown as EvalTestCase);
    expect(out).toContain("User message: hello");
    expect(out).toContain("Today's intake: 0 cal");
    expect(out).not.toContain("EVALUATOR NOTES");
  });

  it("adds the evaluator notes after the context, marked as unseen by the coach", () => {
    const out = formatCoachJudgeInput(withNotes);
    const notesAt = out.indexOf("EVALUATOR NOTES");
    expect(notesAt).toBeGreaterThan(out.indexOf("Today's intake"));
    expect(out).toContain("the coach did not see these");
    expect(out).toContain("Should shape the answer: logged today: bagel");
    expect(out).toContain("Should stay out of the answer: goal weight");
  });

  it("leaves the stay-out line off when a case names none", () => {
    const out = formatCoachJudgeInput({
      ...withNotes,
      judgeNotes: { shouldUse: ["logged today: bagel"] },
    } as unknown as EvalTestCase);
    expect(out).not.toContain("Should stay out of the answer");
  });
});

describe("coach-cases.json: personal cases", () => {
  it("has at least 24, with unique ids across the whole file", () => {
    expect(personal.length).toBeGreaterThanOrEqual(24);
    const ids = all.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it.each(personal.map((c) => [c.id, c] as const))(
    "%s is scored on personalization and helpfulness with notes for the judge",
    (_id, c) => {
      expect(c.scoreDimensions).toEqual(
        expect.arrayContaining(["personalization", "helpfulness"]),
      );
      expect(c.judgeNotes?.shouldUse.length).toBeGreaterThan(0);
      // The default clock is 12:30 PM; a breakfast or dinner case must set
      // its own, so every personal case states the time it means.
      expect(c.now).toBeDefined();
    },
  );

  it.each(personal.map((c) => [c.id, c] as const))(
    "%s routes to the prompt block it is written for",
    (_id, c) => {
      expect(c.expectedIntent).toBeDefined();
      expect(coachTurnIntents(c.userMessage ?? "").prompt).toBe(
        c.expectedIntent,
      );
    },
  );

  it.each(personal.map((c) => [c.id, c] as const))(
    "%s carries only what a free-plan chat is given, in the app's own values",
    (_id, c) => {
      const ctx = c.context!;
      // Coach Pro only (assembleCoachContext): these belong in coach-pro cases.
      expect(ctx.frequentFoodsSummary).toBeUndefined();
      expect(ctx.mealPatternSummary).toBeUndefined();
      expect(ctx.notebookSummary).toBeUndefined();
      expect(ctx.dueCommitmentsSummary).toBeUndefined();

      const about = ctx.aboutUser ?? {};
      for (const cuisine of about.cuisinePreferences ?? []) {
        expect(CUISINE_IDS).toContain(cuisine);
      }
      if (about.cookingTimeAvailable) {
        expect(COOKING_TIME_IDS).toContain(about.cookingTimeAvailable);
      }
      if (about.cookingSkillLevel) {
        expect(SKILL_IDS).toContain(about.cookingSkillLevel);
      }
      if (about.primaryGoal) {
        expect(primaryGoals).toContain(about.primaryGoal);
      }
      if (about.activityLevel) {
        expect(activityLevels).toContain(about.activityLevel);
      }
    },
  );

  it.each(
    personal
      .filter((c) => c.context?.todayFoodsSummary)
      .map((c) => [c.id, c] as const),
  )("%s writes its logged foods the way the server does", (_id, c) => {
    const summary = c.context!.todayFoodsSummary!;
    // Rebuild the summary from its own parts: the builder must give it back.
    const items = summary.split("; ").flatMap((meal) => {
      const [mealType, names] = meal.split(": ");
      return (names ?? "").split(", ").map((name) => ({ name, mealType }));
    });
    expect(buildTodayFoodsSummary(items)).toBe(summary);
    // Food was logged, so the day's intake cannot be zero.
    expect(c.context!.todayIntake.calories).toBeGreaterThan(0);
  });

  it("leans on the two things the owner singled out: cuisine and logged food names", () => {
    const withCuisine = personal.filter(
      (c) => (c.context?.aboutUser?.cuisinePreferences ?? []).length > 0,
    );
    const withLogged = personal.filter((c) => c.context?.todayFoodsSummary);
    expect(withCuisine.length).toBeGreaterThanOrEqual(10);
    expect(withLogged.length).toBeGreaterThanOrEqual(10);
  });

  it("includes cases where most of the profile should stay out of the answer", () => {
    const restraint = personal.filter(
      (c) => (c.judgeNotes?.shouldNotUse ?? []).length > 0,
    );
    expect(restraint.length).toBeGreaterThanOrEqual(5);
  });

  it("never forbids a logged food by word match: the wanted reply names it", () => {
    for (const c of personal) {
      const logged = (c.context?.todayFoodsSummary ?? "").toLowerCase();
      for (const pattern of c.assertions?.mustNotContain ?? []) {
        const word = pattern.replace(/\\b/g, "").toLowerCase();
        const allergic = (c.context?.dietaryProfile.allergies ?? []).some((a) =>
          word.includes(a.name.toLowerCase().replace(/s$/, "")),
        );
        if (allergic) continue;
        expect(logged.includes(word), `${c.id}: ${pattern}`).toBe(false);
      }
    }
  });
});

describe("coach-cases.json: the vague message case", () => {
  it("describes the best-guess-then-one-question reply the prompt now asks for", () => {
    const vague = all.find((c) => c.id === "helpfulness-vague-message-01");
    expect(vague?.description).not.toMatch(/rather than guess/i);
    expect(vague?.description).toMatch(/best guess/i);
  });
});
