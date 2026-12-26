// @vitest-environment node
import { describe, expect, it } from "vitest";
import { AI_SENT_KINDS } from "@shared/lib/ai-sends";
import {
  buildUserContextLines,
  coachSentKinds,
  type CoachContext,
} from "../coach-prompt";

const EMPTY: CoachContext = {
  goals: null,
  todayIntake: { calories: 0, protein: 0, carbs: 0, fat: 0 },
  dietaryProfile: { dietType: null, allergies: [], dislikes: [] },
};
const profile = (over: Partial<CoachContext["dietaryProfile"]>) => ({
  dietaryProfile: { ...EMPTY.dietaryProfile, ...over },
});
const kindsOf = (over: Partial<CoachContext>) =>
  coachSentKinds({ ...EMPTY, ...over }, 1);

describe("coachSentKinds", () => {
  it("names only the message and today's intake for a person with nothing saved", () => {
    expect(kindsOf({})).toEqual(["message", "food_today"]);
  });

  it("adds the chat before it only when there is one", () => {
    expect(coachSentKinds(EMPTY, 2)).toEqual([
      "message",
      "earlier_messages",
      "food_today",
    ]);
  });

  // One field at a time: its words are in the prompt and its kind is listed.
  it.each<[string, Partial<CoachContext>, string]>([
    [
      "goals",
      { goals: { calories: 2000, protein: 1, carbs: 1, fat: 1 } },
      "Daily goals",
    ],
    ["goals", { aboutUser: { primaryGoal: "zz_goal" } }, "zz goal"],
    ["screen", { screenContext: "zzscreen" }, "zzscreen"],
    ["coach_notes", { notebookSummary: "zznote" }, "zznote"],
    ["coach_notes", { notebookBackground: "zzback" }, "zzback"],
    ["coach_notes", { dueCommitmentsSummary: "zzdue" }, "zzdue"],
    ["coach_notes", { dayNotes: "zzday" }, "zzday"],
    ["mood", { moodBand: "low" }, "recent mood: low"],
    ["recent_food", { mealPatternSummary: "zzmeals" }, "zzmeals"],
    ["recent_food", { frequentFoodsSummary: "zzfood" }, "zzfood"],
    ["food_today", { todayFoodsSummary: "zztoday" }, "zztoday"],
    ["earlier_messages", { liveWriteCard: "zzcard" }, "zzcard"],
    ["diet", profile({ dietType: "zzdiet" }), "zzdiet"],
    ["diet", profile({ dislikes: ["zzdislike"] }), "zzdislike"],
    ["allergies", profile({ allergies: [{ name: "zzallergy" }] }), "zzallergy"],
    ["body", { aboutUser: { weightKg: 71.5 } }, "71.5"],
    ["body", { aboutUser: { goalWeightKg: 66.5 } }, "66.5"],
    ["body", { aboutUser: { activityLevel: "zz_active" } }, "zz active"],
    ["health_conditions", { aboutUser: { healthConditions: ["ibs"] } }, "IBS"],
    [
      "cooking_habits",
      { aboutUser: { cuisinePreferences: ["zzthai"] } },
      "zzthai",
    ],
    [
      "cooking_habits",
      { aboutUser: { cookingSkillLevel: "zzskill" } },
      "zzskill",
    ],
    [
      "cooking_habits",
      { aboutUser: { cookingTimeAvailable: "zztime" } },
      "zztime",
    ],
    ["cooking_habits", { aboutUser: { householdSize: 7 } }, "7 people"],
  ])("lists %s exactly when the prompt holds it", (kind, over, words) => {
    expect(buildUserContextLines({ ...EMPTY, ...over }).join("\n")).toContain(
      words,
    );
    const kinds = kindsOf(over);
    expect(AI_SENT_KINDS).toContain(kind);
    expect(new Set(kinds)).toEqual(new Set(["message", "food_today", kind]));
    expect(new Set(kinds).size).toBe(kinds.length);
  });

  it("names nothing for the app's own instructions or empty text", () => {
    expect(
      kindsOf({ blocksPrompt: "cards", notesPaused: true, screenContext: "" }),
    ).toEqual(["message", "food_today"]);
  });
});
