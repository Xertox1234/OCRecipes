import { storage } from "../storage";
import { civilHourInTz } from "../lib/civil-date";
import type { PremiumFeatures } from "@shared/types/premium";
import type { CoachNotebookEntry } from "@shared/schema";

export interface CoachContextData {
  goals: {
    calories: number;
    protein: number;
    carbs: number;
    fat: number;
  } | null;
  todayIntake: {
    totalCalories: number;
    totalProtein: number;
    totalCarbs: number;
    totalFat: number;
    itemCount: number;
  };
  dietaryProfile: {
    dietType: string | null;
    allergies: string[];
    dislikes: string[] | null;
  } | null;
  notebook: {
    id: number;
    type: string;
    content: string;
    status: string;
    followUpDate: Date | null;
    updatedAt: Date | null;
  }[];
  dueCommitments: CoachNotebookEntry[];
  suggestions: string[];
}

/**
 * Aggregate all data needed to render the coach context panel.
 *
 * Pattern: mirrors `getProfileWidgets` in `services/profile-hub.ts` —
 * parallel storage calls, derived logic, and response-shape construction
 * all live in the service so the route handler is a thin wrapper.
 */
/**
 * Contextual reply chips (at most 5), shared by the Coach Pro context and the
 * opening brief. `totalProtein` is null when there is no day summary.
 */
export function buildCoachSuggestions(a: {
  dueCommitments: readonly { label: string | null; confirmedAt: Date | null }[];
  totalProtein: number | null;
  proteinGoal: number | null;
  now: Date;
  tz: string;
}): string[] {
  const suggestions: string[] = [];
  // Only a confirmed, labelled commitment is named — never the raw
  // third-person note (visible memory, 2026-11-08).
  const nameable = a.dueCommitments.find((c) => c.confirmedAt && c.label);
  if (nameable?.label) {
    // The verb agrees with "it", not the label, so the question reads right
    // whatever the label's number: "How's ${label} going?" broke on plural
    // labels ("How's dinners for the next three days going?"). Still a
    // question, per the visible-memory spec: curiosity, not accountability.
    suggestions.push(`How's it going with ${nameable.label}?`);
  }
  // No fabricated default: the system prompt forbids the model from citing
  // numbers absent from USER CONTEXT, so a chip may only quote a real goal.
  if (a.totalProtein != null && a.proteinGoal != null) {
    const proteinLeft = a.proteinGoal - a.totalProtein;
    if (proteinLeft > 30) {
      suggestions.push(`I need ${Math.round(proteinLeft)}g more protein today`);
    }
  }
  // The USER's hour, not the server's. `new Date().getHours()` reads the host
  // zone — UTC on Railway — so an LA user at 8am PDT (15:00 UTC) matched
  // neither branch and got no chip, while at 6pm PDT (01:00 UTC the next day)
  // they were offered breakfast ideas. `tz` has been a parameter of this
  // function all along.
  //
  // `hourCycle: "h23"` is stated explicitly rather than left to the `hour12`
  // shorthand. Measured on Node 24.9.0 / ICU 77.1, `hour12: false` and
  // `hourCycle: "h23"` both render midnight as "00"; the variant that renders
  // it "24" is `hourCycle: "h24"`, which older ECMA-402 mapped `hour12: false`
  // onto. Being explicit removes the dependence on which mapping the runtime
  // implements.
  //
  // The consequence if an hour of 24 ever did leak through is NOT "no chip":
  // `24 >= 17` is true, so midnight would serve the EVENING chip. The midnight
  // test pins that.
  const hour = civilHourInTz(a.now, a.tz);
  if (hour < 11) {
    suggestions.push("Quick breakfast ideas");
  } else if (hour >= 17) {
    suggestions.push("How was my day?");
  }
  if (suggestions.length < 3) {
    suggestions.push("What should I eat next?");
  }
  return suggestions.slice(0, 5);
}

export async function buildCoachContext(
  userId: string,
  _features: PremiumFeatures,
  tz: string = "UTC",
): Promise<CoachContextData> {
  // One `now` for the whole function: the day-summary fetch and the
  // time-of-day chip below could otherwise straddle an hour or day boundary
  // and describe two different moments.
  const now = new Date();
  const [profile, todayIntake, notebookEntries, dueCommitments, user] =
    await Promise.all([
      storage.getUserProfile(userId),
      storage.getDailySummary(userId, now, tz),
      storage.getActiveNotebookEntries(userId),
      storage.getCommitmentsWithDueFollowUp(userId),
      storage.getUser(userId),
    ]);

  const suggestions = buildCoachSuggestions({
    dueCommitments,
    totalProtein: todayIntake ? (todayIntake.totalProtein ?? 0) : null,
    proteinGoal: user?.dailyProteinGoal ?? null,
    now,
    tz,
  });

  return {
    goals: user?.dailyCalorieGoal
      ? {
          calories: user.dailyCalorieGoal,
          protein: user.dailyProteinGoal || 0,
          carbs: user.dailyCarbsGoal || 0,
          fat: user.dailyFatGoal || 0,
        }
      : null,
    todayIntake,
    dietaryProfile: profile
      ? {
          dietType: profile.dietType,
          allergies: (profile.allergies || [])
            .map((a) => a.name)
            .filter(Boolean),
          dislikes: profile.foodDislikes,
        }
      : null,
    notebook: notebookEntries.map((e) => ({
      id: e.id,
      type: e.type,
      content: e.content,
      status: e.status,
      followUpDate: e.followUpDate,
      updatedAt: e.updatedAt,
    })),
    dueCommitments,
    suggestions,
  };
}

export {
  assembleCoachContext,
  buildMealPatternSummary,
  buildTodayFoodsSummary,
  type CoachChatUser,
} from "./coach-turn-context";
