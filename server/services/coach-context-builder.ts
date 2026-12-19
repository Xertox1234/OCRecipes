import { storage } from "../storage";
import { civilHourInTz } from "../lib/civil-date";
import {
  sanitizeContextField,
  sanitizeSingleLineField,
} from "../lib/ai-safety";
import { getBlocksSystemPrompt } from "./coach-blocks";
import {
  formatNotebookLine,
  truncateNotebookToBudget,
  sortNotebookEntriesByPriority,
  DEFAULT_NOTEBOOK_MAX_CHARS,
} from "./notebook-budget";
import { isRecipeFinderEnabled } from "./recipe-finder";
import type { CoachContext } from "./coach-prompt";
import type { PremiumFeatures } from "@shared/types/premium";
import type { MeasurementUnit } from "@shared/lib/units";
import type { CoachNotebookEntry, DailyLog, UserProfile } from "@shared/schema";
import { decayedMood, moodBand } from "@shared/lib/mood";
import { coachNotesPaused } from "@shared/lib/health-consent";
import { isSpeakableNotebookEntry } from "@shared/lib/notebook-speakable";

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

/** Users-table fields the coach chat reads (the route passes these in). */
export interface CoachChatUser {
  dailyCalorieGoal: number | null;
  dailyProteinGoal: number | null;
  dailyCarbsGoal: number | null;
  dailyFatGoal: number | null;
  /** Drizzle decimal column — arrives as a string, kg. */
  weight: string | null;
  /** Drizzle decimal column — arrives as a string, kg. */
  goalWeight: string | null;
  measurementUnit: MeasurementUnit;
}

/**
 * Derive a short meal-pattern summary from 7 days of daily logs.
 *
 * Exported for unit testing — all inputs are pure values, no storage calls.
 *
 * Detection logic (based on `loggedAt` hour in the USER's timezone — the
 * server runs UTC, so server-local hours would misclassify every window for
 * most users):
 *  - Breakfast window: 05:00–10:59
 *  - Lunch window:     11:00–14:59
 *  - Dinner window:    15:00–20:59
 *  - Late-night:       21:00–04:59 (hour >= 21 || hour < 5)
 *
 * A meal is considered "skipped" on a given day when there are zero log entries
 * in its window AND at least one entry exists on that day (i.e. the user was
 * actively logging, they just didn't eat in that window). Days with zero total
 * entries are excluded — we can't distinguish "skipped" from "didn't log".
 *
 * Returns `null` when the dataset has fewer than 3 active-logging days (not
 * enough signal). The caller is responsible for pre-filtering logs to the
 * desired time window (e.g. last 7 days) before passing them in.
 */
export function buildMealPatternSummary(
  logs: Pick<DailyLog, "loggedAt">[],
  tz: string = "UTC",
  windowDays: number = 7,
  /** The end of the caller's [now - windowDays, now) window. */
  now: Date = new Date(),
): string | null {
  if (logs.length === 0) return null;

  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hourCycle: "h23",
  });

  const dayAndHour = (at: Date): { key: string; hour: number } => {
    const parts = fmt.formatToParts(at);
    const part = (type: Intl.DateTimeFormatPartTypes): string =>
      parts.find((p) => p.type === type)?.value ?? "";
    return {
      key: `${part("year")}-${part("month")}-${part("day")}`,
      hour: Number(part("hour")),
    };
  };

  // Group log hours by calendar day (YYYY-MM-DD in the user's timezone)
  const byDay = new Map<string, number[]>();
  for (const log of logs) {
    const { key, hour } = dayAndHour(new Date(log.loggedAt));
    const existing = byDay.get(key);
    if (existing) {
      existing.push(hour);
    } else {
      byDay.set(key, [hour]);
    }
  }

  // Only consider days with at least one log entry
  const activeDays = Array.from(byDay.values());
  if (activeDays.length < 3) return null;

  const totalDays = activeDays.length;

  const inBreakfast = (h: number) => h >= 5 && h < 11;
  const inLunch = (h: number) => h >= 11 && h < 15;
  const inDinner = (h: number) => h >= 15 && h < 21;
  const isLateNight = (h: number) => h >= 21 || h < 5;

  let skippedBreakfast = 0;
  let skippedLunch = 0;
  let skippedDinner = 0;
  let lateNightDays = 0;

  // A skip is only possible on a day the window covers end to end: today is
  // logged only up to now, and the oldest day only from the cut-off on, so
  // their missing meals are not skips (audit 2026-11-24, M18).
  const todayKey = dayAndHour(now).key;
  const oldestKey = dayAndHour(
    new Date(now.getTime() - windowDays * 24 * 60 * 60 * 1000),
  ).key;
  const completeDays = Array.from(byDay.entries())
    .filter(([key]) => key !== todayKey && key !== oldestKey)
    .map(([, hours]) => hours);

  for (const hours of completeDays) {
    if (!hours.some(inBreakfast)) skippedBreakfast++;
    if (!hours.some(inLunch)) skippedLunch++;
    if (!hours.some(inDinner)) skippedDinner++;
  }
  for (const hours of activeDays) {
    if (hours.some(isLateNight)) lateNightDays++;
  }

  const patterns: string[] = [];

  // Positive signal first: a near-complete logging streak is free praise
  // material — the summary previously only ever surfaced negatives.
  // Clamp the numerator: the caller's rolling [now-7d, now) instant window
  // spans parts of EIGHT calendar dates in the user's tz (unless "now" is
  // exactly midnight), so an unclamped count would render "8/7 days".
  if (totalDays >= windowDays - 2) {
    patterns.push(
      `logged food on ${Math.min(totalDays, windowDays)}/${windowDays} days`,
    );
  }

  // Only surface patterns that are notable (skipped on majority of days),
  // and only from at least three complete days.
  const completeCount = completeDays.length;
  const skipThreshold = Math.ceil(completeCount / 2);
  if (completeCount >= 3) {
    if (skippedBreakfast >= skipThreshold) {
      patterns.push(
        `breakfast skipped ${skippedBreakfast}/${completeCount} days`,
      );
    }
    if (skippedLunch >= skipThreshold) {
      patterns.push(`lunch skipped ${skippedLunch}/${completeCount} days`);
    }
    if (skippedDinner >= skipThreshold) {
      patterns.push(`dinner skipped ${skippedDinner}/${completeCount} days`);
    }
  }
  const majorityThreshold = Math.ceil(totalDays / 2);
  if (lateNightDays >= majorityThreshold) {
    patterns.push(`late-night eating on ${lateNightDays}/${totalDays} days`);
  }

  if (patterns.length === 0) return null;
  return patterns.join("; ");
}

/** The profile screens offer ten conditions; more than that is not from them. */
const HEALTH_CONDITIONS_SENT_MAX = 10;
/** The longest id the screens send is 19 characters; free text is cut short. */
const HEALTH_CONDITION_SENT_CHARS = 40;

/** Parse a Drizzle decimal string into a finite positive kg value, else undefined. */
function parseDecimalKg(value: string | null): number | undefined {
  if (value == null) return undefined;
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

/**
 * Assemble CoachContext.aboutUser from the profile row and users-table fields
 * (M40: user-authored strings sanitized here, at the context boundary).
 * Returns undefined when nothing carries signal so the prompt renders no
 * ABOUT THIS USER section: null fields, empty cuisine list, and the
 * householdSize column default of 1 are all "unset".
 */
function buildAboutUser(
  profile: UserProfile | undefined,
  user: CoachChatUser,
): CoachContext["aboutUser"] {
  const aboutUser: NonNullable<CoachContext["aboutUser"]> = {};
  if (profile?.primaryGoal) {
    aboutUser.primaryGoal = sanitizeSingleLineField(profile.primaryGoal, 100);
  }
  if (profile?.activityLevel) {
    aboutUser.activityLevel = sanitizeSingleLineField(
      profile.activityLevel,
      100,
    );
  }
  if (profile?.cookingSkillLevel) {
    aboutUser.cookingSkillLevel = sanitizeSingleLineField(
      profile.cookingSkillLevel,
      100,
    );
  }
  if (profile?.cookingTimeAvailable) {
    aboutUser.cookingTimeAvailable = sanitizeSingleLineField(
      profile.cookingTimeAvailable,
      100,
    );
  }
  const cuisines = (profile?.cuisinePreferences ?? [])
    .filter(Boolean)
    .map((c) => sanitizeSingleLineField(c, 100));
  if (cuisines.length > 0) {
    aboutUser.cuisinePreferences = cuisines;
  }
  if (profile?.householdSize != null && profile.householdSize > 1) {
    aboutUser.householdSize = profile.householdSize;
  }
  // Owner ruling 2026-11-25: Coach is told the profile's health conditions.
  // The route accepts free text (20 x 200 chars), so clean and cap them here.
  const conditions = (profile?.healthConditions ?? [])
    .filter((c): c is string => typeof c === "string" && c.trim() !== "")
    .slice(0, HEALTH_CONDITIONS_SENT_MAX)
    .map((c) => sanitizeSingleLineField(c, HEALTH_CONDITION_SENT_CHARS))
    .filter(Boolean);
  if (conditions.length > 0) {
    aboutUser.healthConditions = conditions;
  }
  const weightKg = parseDecimalKg(user.weight);
  const goalWeightKg = parseDecimalKg(user.goalWeight);
  if (weightKg !== undefined) aboutUser.weightKg = weightKg;
  if (goalWeightKg !== undefined) aboutUser.goalWeightKg = goalWeightKg;
  if (weightKg !== undefined || goalWeightKg !== undefined) {
    aboutUser.measurementUnit = user.measurementUnit;
  }
  return Object.keys(aboutUser).length > 0 ? aboutUser : undefined;
}

/** Food names sent per turn; a long day is cut here and the rest counted. */
const TODAY_FOODS_MAX = 12;
const TODAY_FOOD_NAME_CHARS = 60;

/**
 * Today's logged food names grouped by meal, in the order logged:
 * "breakfast: Oatmeal, Banana; lunch: Chicken wrap". The Coach was given the
 * day's totals but not what was eaten, so it had no meal to anchor on.
 * Product names and recipe titles are text we did not write, so each passes
 * the single-line sanitizer. Returns undefined when nothing nameable was
 * logged. Exported for unit testing.
 */
export function buildTodayFoodsSummary(
  items: { name: string | null; mealType: string | null }[],
): string | undefined {
  const meals = new Map<string, string[]>();
  const seen = new Set<string>();
  let kept = 0;
  let leftOut = 0;
  for (const item of items) {
    const name = sanitizeSingleLineField(
      item.name ?? "",
      TODAY_FOOD_NAME_CHARS,
    );
    if (!name) continue;
    const meal =
      sanitizeSingleLineField(item.mealType ?? "", 20).toLowerCase() || "other";
    const key = `${meal}\u0000${name.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (kept >= TODAY_FOODS_MAX) {
      leftOut += 1;
      continue;
    }
    kept += 1;
    meals.set(meal, [...(meals.get(meal) ?? []), name]);
  }
  if (kept === 0) return undefined;
  const summary = [...meals]
    .map(([meal, names]) => `${meal}: ${names.join(", ")}`)
    .join("; ");
  return leftOut > 0 ? `${summary} (+${leftOut} more)` : summary;
}

/**
 * Pure assembly of the `CoachContext` for one chat turn from already-fetched
 * rows. Extracted verbatim from `handleCoachChat`; `isCoachPro` gates the
 * Pro-only sections (rows for those are empty for the free tier).
 */
export function assembleCoachContext(a: {
  isCoachPro: boolean;
  user: CoachChatUser;
  tz: string;
  screenContext?: string;
  profile: UserProfile | undefined;
  dailySummary: Awaited<ReturnType<typeof storage.getDailySummary>>;
  recentLogsForPatterns: Pick<DailyLog, "loggedAt">[];
  notebookEntries: Awaited<ReturnType<typeof storage.getActiveNotebookEntries>>;
  dueCommitments: Awaited<
    ReturnType<typeof storage.getCommitmentsWithDueFollowUp>
  >;
  frequentFoods: Awaited<ReturnType<typeof storage.getMostEatenFoods>>;
  /** Today's log rows, for the food names (both tiers). */
  todayLogItems: { name: string | null; mealType: string | null }[];
  /** For mood decay; defaults to now. */
  now?: Date;
}): CoachContext {
  const {
    isCoachPro,
    user,
    tz,
    screenContext,
    profile,
    dailySummary,
    recentLogsForPatterns,
    notebookEntries,
    dueCommitments,
    frequentFoods,
    todayLogItems,
    now = new Date(),
  } = a;
  const context: CoachContext = {
    goals: user.dailyCalorieGoal
      ? {
          calories: user.dailyCalorieGoal,
          protein: user.dailyProteinGoal || 0,
          carbs: user.dailyCarbsGoal || 0,
          fat: user.dailyFatGoal || 0,
        }
      : null,
    todayIntake: {
      calories: Number(dailySummary.totalCalories),
      protein: Number(dailySummary.totalProtein),
      carbs: Number(dailySummary.totalCarbs),
      fat: Number(dailySummary.totalFat),
    },
    dietaryProfile: {
      dietType: profile?.dietType
        ? sanitizeSingleLineField(profile.dietType, 50)
        : null,
      // Sanitize at the context boundary (M40 — 2026-04-18) so both the prompt
      // builder and any future consumers see clean values. Severity is
      // enum-validated (jsonb defense-in-depth) — bogus values are dropped.
      allergies: (profile?.allergies || [])
        .filter((a) => a?.name)
        .map((a) => ({
          name: sanitizeSingleLineField(a.name, 100),
          ...(a.severity === "mild" ||
          a.severity === "moderate" ||
          a.severity === "severe"
            ? { severity: a.severity }
            : {}),
        })),
      // A legacy jsonb row can hold a non-string; it used to throw here and
      // fail every coach turn for that user (audit 2026-11-24, L45).
      dislikes: (profile?.foodDislikes ?? [])
        .filter((d): d is string => typeof d === "string")
        .map((d) => sanitizeSingleLineField(d, 100)),
    },
    screenContext,
  };

  // Both tiers: profile personalization signal (omitted when nothing is set).
  const aboutUser = buildAboutUser(profile, user);
  if (aboutUser) {
    context.aboutUser = aboutUser;
  }

  // Both tiers: what was eaten today, by name.
  const todayFoodsSummary = buildTodayFoodsSummary(todayLogItems);
  if (todayFoodsSummary) {
    context.todayFoodsSummary = todayFoodsSummary;
  }

  // ── Coach Pro: meal pattern summary ────────────────
  if (isCoachPro && recentLogsForPatterns.length > 0) {
    const mealPatternSummary = buildMealPatternSummary(
      recentLogsForPatterns,
      tz,
      7,
      now,
    );
    if (mealPatternSummary) {
      context.mealPatternSummary = mealPatternSummary;
    }
  }

  // ── Coach Pro: frequent foods (30-day aggregate) ────
  if (isCoachPro && frequentFoods.length > 0) {
    context.frequentFoodsSummary = frequentFoods
      .map((f) => `${sanitizeSingleLineField(f.name, 100)} (${f.timesLogged}×)`)
      .join(", ");
  }

  // ── Coach Pro: due-commitment follow-ups ────────────
  // Only confirmed, labelled commitments, in the user's words (the label).
  const nameableDue = dueCommitments.filter((e) => e.confirmedAt && e.label);
  if (isCoachPro && nameableDue.length > 0) {
    // At most 3 — the prompt asks the model to check in on ONE; more rows
    // only cost tokens. Same sanitize + fence treatment as notebook entries.
    const dueLines = nameableDue.slice(0, 3).map((e) =>
      formatNotebookLine({
        type: e.type,
        content: sanitizeContextField(e.label ?? "", 200),
      }),
    );
    context.dueCommitmentsSummary = dueLines.join("\n");
  }

  // Mood shapes the approach; the prompt gets a band, never the number.
  if (isCoachPro && profile) {
    context.moodBand = moodBand(
      decayedMood(profile.moodScore, profile.moodUpdatedAt, now),
    );
  }

  // Without the health-data consent Coach's notes are paused: the turn is
  // given no notes and saves none, so it must not offer a commitment card.
  context.notesPaused = coachNotesPaused(profile);

  // ── Coach Pro: inject notebook context ──────────────
  if (isCoachPro) {
    // Always provide blocks formatting instructions for Pro responses
    context.blocksPrompt = getBlocksSystemPrompt(isRecipeFinderEnabled(), {
      notesPaused: context.notesPaused,
    });

    // notebookEntries fetched in parallel above (audit 2026-05-10, H4)
    if (notebookEntries.length > 0) {
      // Certainty rule: only confirmed goals/preferences/commitments may be
      // mentioned (and carry #ids so a reply can cite them); everything else
      // is background that shapes advice silently. updatedAt only orders.
      const sanitize = (e: CoachNotebookEntry, withId: boolean) => ({
        ...(withId ? { id: e.id } : {}),
        type: e.type,
        content: sanitizeContextField(e.content, 500),
        updatedAt: e.updatedAt,
      });
      const mentionable = notebookEntries.filter(isSpeakableNotebookEntry);
      const background = notebookEntries.filter(
        (e) =>
          !isSpeakableNotebookEntry(e) &&
          e.status === "active" &&
          e.type !== "emotional_context",
      );
      // Durable personalization first so the truncation budget can't evict a
      // months-old preference in favor of a burst of recent insights.
      const joined = truncateNotebookToBudget(
        sortNotebookEntriesByPriority(
          mentionable.map((e) => sanitize(e, true)),
        ),
        DEFAULT_NOTEBOOK_MAX_CHARS,
      );
      if (joined.length > 0) context.notebookSummary = joined;
      const joinedBackground = truncateNotebookToBudget(
        sortNotebookEntriesByPriority(
          background.map((e) => sanitize(e, false)),
        ),
        DEFAULT_NOTEBOOK_MAX_CHARS / 2,
      );
      if (joinedBackground.length > 0)
        context.notebookBackground = joinedBackground;
    }
    // When no entries exist, notebookSummary stays unset — no confusing preamble
  }

  return context;
}
