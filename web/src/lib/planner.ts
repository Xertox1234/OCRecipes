// The web planner's own logic: what the address bar selects, which four days
// show, and how far ahead the plan reaches. Everything about meals themselves
// (the grid, macros, who a meal is for) is the phone's code in shared/.
// Spec: docs/superpowers/specs/2026-12-02-web-meal-planner-design.md.
//
// No browser and no React in this file, so it is tested as plain functions
// (planner.test.ts).
import { toLocalDateString } from "@shared/lib/date";
import {
  countsTowardUser,
  defaultAudienceFor,
  type AudienceFilter,
} from "@shared/lib/meal-plan/family";
import {
  addDays,
  GRID_MEAL_TYPES,
  isBeyondForwardLimit,
  parseLocalDateString,
  type GridFamily,
} from "@shared/lib/meal-plan/grid";
import {
  computeItemMacros,
  computeMealSectionSummary,
  MEAL_LABELS,
  type ItemMacros,
  type MealType,
} from "@shared/lib/meal-plan/items";
import type {
  PickAudience,
  PickFamily,
} from "@shared/lib/meal-plan/pick-allergens";
import type {
  EntryTotals,
  ParsedFoodItem,
} from "@shared/lib/meal-plan/simple-entry";
import type { Allergy, FamilyProfile, MealPlanRecipe } from "@shared/schema";
import {
  isFamilyPlanningActive,
  type MealAudience,
} from "@shared/constants/family";
import type { MealPlanItemWithRelations } from "@shared/types/meal-plan";
import type { MealSuggestion } from "@shared/types/meal-suggestions";
import type {
  PremiumFeatures,
  SubscriptionStatus,
} from "@shared/types/premium";

import type { Reply } from "./session";

/** Days across the grid, and the size of one step of the arrows (P2). */
export const WINDOW_DAYS = 4;

// As on the phone (MealPlanHomeScreen.tsx).
const FREE_MAX_DAYS_FORWARD = 7;
const PREMIUM_MAX_DAYS_FORWARD = 90;

const DAY_MS = 24 * 60 * 60 * 1000;

// --- What is selected, and the address that says so -------------------------

/** What the pane is asked to show. `day` is a local YYYY-MM-DD. */
export type Selection =
  | { kind: "day"; day: string }
  | { kind: "slot"; day: string; meal: MealType }
  | { kind: "item"; day: string; itemId: number };

function isGridMeal(value: string | null): value is MealType {
  return (
    value !== null && (GRID_MEAL_TYPES as readonly string[]).includes(value)
  );
}

/**
 * The selection an address asks for. The address can be typed by anyone, so
 * every part that does not make sense is dropped rather than trusted: a bad
 * day becomes today, a bad meal or item leaves the day.
 */
export function readSelection(search: string, today: Date): Selection {
  const params = new URLSearchParams(search);
  const day = parseLocalDateString(params.get("day"))
    ? (params.get("day") as string)
    : toLocalDateString(today);

  const rawItem = params.get("item") ?? "";
  if (/^[1-9]\d{0,14}$/.test(rawItem)) {
    return { kind: "item", day, itemId: Number(rawItem) };
  }
  const meal = params.get("meal");
  if (isGridMeal(meal)) return { kind: "slot", day, meal };
  return { kind: "day", day };
}

/**
 * The address for a selection: "" for today, else "?day=…" with the meal or
 * the item after it. A planned meal keeps its day in the address (the spec
 * drew "?item=123" alone): without it a reload could not tell which four days
 * to load.
 */
export function writeSelection(selection: Selection, today: Date): string {
  if (selection.kind === "day" && selection.day === toLocalDateString(today)) {
    return "";
  }
  const params = new URLSearchParams({ day: selection.day });
  if (selection.kind === "slot") params.set("meal", selection.meal);
  if (selection.kind === "item") params.set("item", String(selection.itemId));
  return `?${params.toString()}`;
}

/**
 * The selection once "today" has moved (a tab left open past midnight). A
 * pane that was showing today follows it, so the bare address still means
 * what it shows; a day or meal the person chose stays.
 */
export function selectionAfterMidnight(
  selection: Selection,
  oldToday: Date,
  newToday: Date,
): Selection {
  if (selection.kind !== "day") return selection;
  if (selection.day !== toLocalDateString(oldToday)) return selection;
  return { kind: "day", day: toLocalDateString(newToday) };
}

// --- Which four days --------------------------------------------------------

/** Whole calendar days from `from` to `to`, whatever the clocks did between. */
function calendarDaysBetween(from: Date, to: Date): number {
  const utc = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  return Math.round((utc(to) - utc(from)) / DAY_MS);
}

/**
 * The first day of the four-day block that holds `day`. Blocks are counted
 * from today in steps of four, so the arrows and a reloaded address always
 * land on the same days.
 */
export function windowStartFor(day: Date, today: Date): Date {
  const offset = calendarDaysBetween(today, day);
  const start = new Date(today);
  start.setHours(0, 0, 0, 0);
  return addDays(start, Math.floor(offset / WINDOW_DAYS) * WINDOW_DAYS);
}

// --- How far ahead ----------------------------------------------------------

/** The person's plan as the page knows it. Unknown is never treated as free. */
export type Plan = "loading" | "failed" | "free" | "premium";

/** Premium only while the subscription is active (the phone's `isPremium`). */
export function planTier(
  status: Pick<SubscriptionStatus, "tier" | "isActive">,
): "free" | "premium" {
  return status.tier === "premium" && status.isActive ? "premium" : "free";
}

export type NextStep =
  | { allowed: true }
  | { allowed: false; reason: string | null };

/**
 * Whether the "later days" arrow may move from the block starting on
 * `windowStart`. While the plan is unknown the free range works and nothing
 * names a plan or an upgrade (owner ruling 2026-11-02).
 */
export function nextStep(windowStart: Date, today: Date, plan: Plan): NextStep {
  const next = addDays(windowStart, WINDOW_DAYS);
  if (!isBeyondForwardLimit(next, today, maxDaysForward(plan))) {
    return { allowed: true };
  }
  return { allowed: false, reason: limitReason(plan) };
}

function maxDaysForward(plan: Plan): number {
  return plan === "premium" ? PREMIUM_MAX_DAYS_FORWARD : FREE_MAX_DAYS_FORWARD;
}

/** Why the plan stops here, or null while the plan is still loading. */
function limitReason(plan: Plan): string | null {
  switch (plan) {
    case "loading":
      return null;
    case "failed":
      return "We couldn’t check how far ahead you can plan. Reload the page to try again.";
    case "premium":
      return `You can plan up to ${PREMIUM_MAX_DAYS_FORWARD} days ahead.`;
    case "free":
      return `The free plan covers the next ${FREE_MAX_DAYS_FORWARD} days. Upgrade in the phone app to plan up to ${PREMIUM_MAX_DAYS_FORWARD} days ahead.`;
  }
}

/**
 * Whether a meal may be added on `day`. The arrows stop by blocks of four, so
 * the last block can hold days past the limit, and an address can name any
 * day: every way to add asks this, day by day. Unknown plan: the free range.
 */
export function addStep(day: string, today: Date, plan: Plan): NextStep {
  const date = parseLocalDateString(day);
  if (!date) return { allowed: false, reason: null };
  const start = new Date(today);
  start.setHours(0, 0, 0, 0);
  if (!isBeyondForwardLimit(date, start, maxDaysForward(plan))) {
    return { allowed: true };
  }
  return { allowed: false, reason: limitReason(plan) };
}

// --- Words for dates --------------------------------------------------------

const monthDay = (date: Date) =>
  date.toLocaleDateString("en-US", { month: "short", day: "numeric" });

/** "Dec 2 – 5, 2026" for the grid's days. */
export function rangeLabel(days: Date[]): string {
  const first = days[0];
  const last = days[days.length - 1];
  if (!first || !last) return "";
  if (first.getFullYear() !== last.getFullYear()) {
    return `${monthDay(first)}, ${first.getFullYear()} – ${monthDay(last)}, ${last.getFullYear()}`;
  }
  const end =
    first.getMonth() === last.getMonth()
      ? String(last.getDate())
      : monthDay(last);
  return `${monthDay(first)} – ${end}, ${last.getFullYear()}`;
}

/** The day pane's heading: "Today" over "Wednesday, Dec 2". */
export function dayHeading(
  day: string,
  today: Date,
): { title: string; detail: string } {
  const date = parseLocalDateString(day);
  if (!date) return { title: day, detail: "" };
  const weekday = date.toLocaleDateString("en-US", { weekday: "long" });
  const offset = calendarDaysBetween(today, date);
  const near =
    offset === 0
      ? "Today"
      : offset === 1
        ? "Tomorrow"
        : offset === -1
          ? "Yesterday"
          : null;
  return near
    ? { title: near, detail: `${weekday}, ${monthDay(date)}` }
    : { title: weekday, detail: monthDay(date) };
}

// --- What the pane shows ----------------------------------------------------

export type Pane =
  | { kind: "day"; day: string }
  /** The add menu for an empty or part-filled slot (slice S3). */
  | { kind: "add"; day: string; meal: MealType }
  | {
      kind: "meal";
      day: string;
      item: MealPlanItemWithRelations;
      /** The item's meal, checked to be one the planner draws. */
      meal: MealType;
      /** The slot's other meals ("Also for dinner"). */
      others: MealPlanItemWithRelations[];
    };

/** The grid's order inside a slot (buildWeekGrid sorts the same way). */
function inSlotOrder(
  items: MealPlanItemWithRelations[],
): MealPlanItemWithRelations[] {
  return [...items].sort(
    (a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.id - b.id,
  );
}

/**
 * What the pane shows for a selection. A planned meal that is not among the
 * loaded meals of its day (removed since, another person's link) shows the
 * day instead, and so does one of a meal type the planner does not draw. A
 * slot opens the add menu, unless its day is past how far the plan reaches
 * (an address can name any day): then it shows the day.
 */
export function paneFor(
  selection: Selection,
  items: MealPlanItemWithRelations[] | undefined,
  limits?: { today: Date; plan: Plan },
): Pane {
  const dayPane: Pane = { kind: "day", day: selection.day };
  if (selection.kind === "slot") {
    return limits && addStep(selection.day, limits.today, limits.plan).allowed
      ? { kind: "add", day: selection.day, meal: selection.meal }
      : dayPane;
  }
  if (selection.kind !== "item") return dayPane;
  const item = items?.find(
    (i) => i.id === selection.itemId && i.plannedDate === selection.day,
  );
  if (!item || !isGridMeal(item.mealType)) return dayPane;
  const others = inSlotOrder(
    (items ?? []).filter(
      (i) =>
        i.id !== item.id &&
        i.plannedDate === item.plannedDate &&
        i.mealType === item.mealType,
    ),
  );
  return {
    kind: "meal",
    day: selection.day,
    item,
    meal: item.mealType,
    others,
  };
}

/** The day pane's order, as on the phone's day screen (not the grid's). */
const DAY_MEAL_ORDER: readonly MealType[] = [
  "breakfast",
  "lunch",
  "dinner",
  "snack",
];

export interface DaySection {
  meal: MealType;
  items: MealPlanItemWithRelations[];
  summary: { itemCount: number; totalCalories: number };
}

export function daySections(
  items: MealPlanItemWithRelations[] | undefined,
  day: string,
): DaySection[] {
  const ofDay = (items ?? []).filter((i) => i.plannedDate === day);
  return DAY_MEAL_ORDER.map((meal) => {
    const slot = inSlotOrder(ofDay.filter((i) => i.mealType === meal));
    return { meal, items: slot, summary: computeMealSectionSummary(slot) };
  });
}

/** The day's planned nutrition for the ring: a profile's own meal left out. */
export function dayTotals(
  items: MealPlanItemWithRelations[] | undefined,
  day: string,
): ItemMacros {
  const totals = { calories: 0, protein: 0, carbs: 0, fat: 0 };
  for (const item of items ?? []) {
    if (item.plannedDate !== day || !countsTowardUser(item)) continue;
    const macros = computeItemMacros(item);
    if (!macros) continue;
    totals.calories += macros.calories;
    totals.protein += macros.protein;
    totals.carbs += macros.carbs;
    totals.fat += macros.fat;
  }
  return totals;
}

/** How much of the ring is drawn: 0 to 1. */
export function ringFraction(planned: number, goal: number): number {
  if (!(goal > 0) || !(planned > 0)) return 0;
  return Math.min(planned / goal, 1);
}

// --- Family and pictures ----------------------------------------------------

type FamilyFlag = Pick<PremiumFeatures, "familyProfiles">;
type FamilyDiet = { familyPlanningEnabled?: boolean; allergies?: Allergy[] };

/**
 * Whether family planning is live: the plan has it and the person's switch is
 * on (the phone's useFamilyContext). False while either is unknown. The
 * profiles are only asked for when this is true.
 */
export function familyPlanningOn(
  features: FamilyFlag | undefined,
  diet: FamilyDiet | null | undefined,
): boolean {
  if (!features || !diet) return false;
  return isFamilyPlanningActive(features, {
    familyPlanningEnabled: diet.familyPlanningEnabled === true,
  });
}

/**
 * The family context for the grid's markers, or null: the phone's rule
 * (usePlanFamily). Null unless the plan has family profiles, the person's
 * switch is on and there is at least one profile; null while any of the
 * three is still unknown, so no family control shows early.
 */
export function planFamily(
  features: FamilyFlag | undefined,
  diet: FamilyDiet | null | undefined,
  profiles: FamilyProfile[] | undefined,
): GridFamily | null {
  if (!familyPlanningOn(features, diet)) return null;
  if (!profiles || profiles.length === 0) return null;
  return { profiles, userAllergies: diet?.allergies ?? [] };
}

/**
 * The address to load a recipe photo from, or null for no photo. Stored
 * photos are full https addresses on our own image host. A bare path (a
 * development server keeping photos on its own disk) is the API's, and the
 * API does not let another site's page show its files, so on the web that is
 * no photo: the cell shows its title instead.
 */
export function imageSrc(url: string | null | undefined): string | null {
  return url && url.startsWith("https://") ? url : null;
}

// --- Changing a planned meal (slice S2) -------------------------------------

/** Who a meal is for, as the API takes it. */
export interface AudienceChoice {
  audience: MealAudience;
  familyProfileId: number | null;
}

// The three below are what the page shows the moment a button is pressed,
// before the server answers. Each returns the list it was given when there is
// nothing to change, so nothing redraws for no reason.

export function withoutItem(
  items: MealPlanItemWithRelations[],
  id: number,
): MealPlanItemWithRelations[] {
  return items.some((i) => i.id === id)
    ? items.filter((i) => i.id !== id)
    : items;
}

export function withAudience(
  items: MealPlanItemWithRelations[],
  id: number,
  choice: AudienceChoice,
): MealPlanItemWithRelations[] {
  return items.some((i) => i.id === id)
    ? items.map((i) => (i.id === id ? { ...i, ...choice } : i))
    : items;
}

/** The day's summary with one more meal eaten (the raw reply, not the set). */
export function withConfirmed<
  T extends { confirmedMealPlanItemIds?: number[] },
>(summary: T, id: number): T {
  const ids = summary.confirmedMealPlanItemIds ?? [];
  return ids.includes(id)
    ? summary
    : { ...summary, confirmedMealPlanItemIds: [...ids, id] };
}

/**
 * What stands where "Confirm as eaten" goes. Confirming is a premium feature:
 * on the free plan the control is drawn and opens the upgrade note; while the
 * plan or the day's eaten meals are unknown nothing is drawn. A family
 * profile's own meal is never the person's intake, so it is never offered.
 */
export type ConfirmControl = "none" | "confirm" | "upgrade" | "eaten";

export function confirmControl(
  item: Pick<MealPlanItemWithRelations, "id" | "audience">,
  plan: Plan,
  confirmedIds: Set<number> | undefined,
): ConfirmControl {
  if (confirmedIds?.has(item.id)) return "eaten";
  if (!confirmedIds || !countsTowardUser(item)) return "none";
  if (plan === "premium") return "confirm";
  return plan === "free" ? "upgrade" : "none";
}

export interface AudienceOption {
  label: string;
  choice: AudienceChoice;
  selected: boolean;
}

/**
 * "Everyone · Just me · each profile" for one meal (the phone's
 * AudienceChoice). Empty without family planning: no control is drawn.
 */
export function audienceOptions(
  item: Pick<MealPlanItemWithRelations, "audience" | "familyProfileId">,
  family: GridFamily | null,
): AudienceOption[] {
  if (!family) return [];
  const option = (label: string, choice: AudienceChoice): AudienceOption => ({
    label,
    choice,
    selected:
      item.audience === choice.audience &&
      (choice.audience !== "profile" ||
        item.familyProfileId === choice.familyProfileId),
  });
  return [
    option("Everyone", { audience: "shared", familyProfileId: null }),
    option("Just me", { audience: "self", familyProfileId: null }),
    ...family.profiles.map((profile) =>
      option(profile.name, {
        audience: "profile",
        familyProfileId: profile.id,
      }),
    ),
  ];
}

export type MealAction = "remove" | "audience" | "confirm" | "add" | "change";

/** The upgrade notes: the website has no way to buy, the phone app does. */
export const UPGRADE_NOTE: Record<"confirm" | "audience", string> = {
  confirm:
    "Marking meals as eaten is part of Premium. Upgrade in the OCRecipes phone app.",
  audience:
    "Family meal planning is part of Premium. Upgrade in the OCRecipes phone app.",
};

const ACTION_FAILED: Record<MealAction, string> = {
  remove: "We couldn’t remove this meal. Please try again.",
  audience: "We couldn’t change who this meal is for. Please try again.",
  confirm: "We couldn’t mark this meal as eaten. Please try again.",
  add: "We couldn’t add this to your plan. Please try again.",
  change: "We couldn’t change this meal. Please try again.",
};

/** Why a change to a meal did not happen, in words for beside the control. */
export function actionProblemText(action: MealAction, reply: Reply): string {
  if (reply.status === 0) {
    return "We couldn’t reach OCRecipes. Check your connection and try again.";
  }
  const body = isRecord(reply.body) ? reply.body : {};
  const code = body.code;
  if (reply.status === 429 || code === "RATE_LIMITED") {
    return "Too many changes at once. Wait a minute, then try again.";
  }
  if (code === "ALREADY_CONFIRMED") {
    if (action === "confirm") return "Already marked as eaten";
    return action === "change"
      ? "This meal is already marked as eaten, so it can’t be changed."
      : "This meal is already marked as eaten, so it can’t move to someone else.";
  }
  if (code === "PREMIUM_REQUIRED") {
    return UPGRADE_NOTE[action === "confirm" ? "confirm" : "audience"];
  }
  if (code === "FAMILY_PLANNING_OFF") {
    return "Family meal planning is turned off. Turn it on in the phone app.";
  }
  if (reply.status === 404) {
    // A change can lose either: the server names which ("Item not found").
    const recipeGone =
      action === "add" ||
      (action === "change" && body.error !== "Item not found");
    return recipeGone
      ? "This recipe is no longer in your recipes."
      : "This meal is no longer in your plan.";
  }
  // Another refusal (4xx): the server's reason is the most exact one there is.
  if (
    reply.status >= 400 &&
    reply.status < 500 &&
    typeof body.error === "string" &&
    body.error !== ""
  ) {
    return body.error;
  }
  return ACTION_FAILED[action];
}

// --- Adding a meal from the saved recipes (slice S3) ------------------------

/**
 * Who a new meal is for before anyone chooses: the phone's rule (everyone, or
 * the profile whose meals are being looked at). Without family planning a
 * meal is the person's own.
 */
export function defaultAddAudience(
  filter: AudienceFilter,
  family: GridFamily | null,
): AudienceChoice {
  return family
    ? defaultAudienceFor(filter)
    : { audience: "self", familyProfileId: null };
}

/**
 * Whose allergies the pick is checked against, or null when that is not
 * known yet (the person's own allergies have not loaded): unknown is never
 * "no allergies". Without family planning the meal is the person's own,
 * whatever the choice says (the phone's useConfirmPlanPick).
 */
export function pickPeople(
  choice: AudienceChoice,
  family: GridFamily | null,
  userAllergies: Allergy[] | undefined,
): { choice: PickAudience; family: PickFamily } | null {
  if (family) return { choice, family };
  if (userAllergies === undefined) return null;
  return {
    choice: { audience: "self", familyProfileId: null },
    family: { profiles: [], userAllergies },
  };
}

/** The recipes whose title holds what was typed; the list itself for nothing. */
export function matchingRecipes<T extends { title: string }>(
  recipes: T[],
  query: string,
): T[] {
  const wanted = query.trim().toLowerCase();
  if (wanted === "") return recipes;
  return recipes.filter((r) => r.title.toLowerCase().includes(wanted));
}

/** "420 kcal · 35 min" under a recipe's title; what is not known is left out. */
export function recipeLine(
  recipe: Pick<
    MealPlanRecipe,
    "caloriesPerServing" | "prepTimeMinutes" | "cookTimeMinutes"
  >,
): string {
  const parts: string[] = [];
  const calories = Number(recipe.caloriesPerServing);
  if (recipe.caloriesPerServing != null && Number.isFinite(calories)) {
    parts.push(`${Math.round(calories).toLocaleString("en-US")} kcal`);
  }
  const minutes = (recipe.prepTimeMinutes ?? 0) + (recipe.cookTimeMinutes ?? 0);
  if (minutes > 0) parts.push(`${minutes} min`);
  return parts.join(" · ");
}

/**
 * The API sends the newest 50 recipes (of those matching the search, when
 * there is one). When there are more, say so, and how to reach them.
 */
export function recipeCountNote(
  shown: number,
  total: number,
  searching: boolean,
): string | null {
  if (total <= shown) return null;
  return searching
    ? `Showing the ${shown} newest matches of ${total}. Type more to narrow them.`
    : `Showing your ${shown} newest recipes of ${total}. Search to find the rest.`;
}

/** The recipes request; the server searches titles for `q` (blank means all). */
export function recipesPath(query: string): string {
  const q = query.trim();
  return q === ""
    ? "/api/meal-plan/recipes"
    : `/api/meal-plan/recipes?q=${encodeURIComponent(q)}`;
}

/** Read out when a meal has been added; the note is "Allergens not checked". */
export function addedText(
  title: string,
  meal: MealType,
  note: string | null,
): string {
  const added = `Added ${title} to ${MEAL_LABELS[meal]}`;
  return note ? `${added}. ${note}.` : added;
}

// --- Simple Entry and Suggest a meal (slice S4) -----------------------------

/**
 * What the two AI rows of the add pane do. Both are Premium: nothing premium
 * is drawn while the plan is unknown, and a free account sees the rows, which
 * explain the upgrade instead of opening (the spec's "Free users").
 */
export function addMenu(plan: Plan): "hidden" | "upgrade" | "open" {
  if (plan === "premium") return "open";
  return plan === "free" ? "upgrade" : "hidden";
}

export const AI_UPGRADE_NOTE =
  "Simple Entry and meal suggestions are part of Premium. Upgrade in the OCRecipes phone app.";

/** A saved recipe's title is 3 to 200 characters; the dish name becomes one. */
export const DISH_NAME_MAX = 200;
const DISH_NAME_MIN = 3;

export function canEstimate(text: string): boolean {
  const length = text.trim().length;
  return length >= DISH_NAME_MIN && length <= DISH_NAME_MAX;
}

/**
 * The recipe a Simple Entry saves: the dish name and one serving's adjusted
 * totals (the phone's SimpleEntrySheet). It is sent inline with the meal, so
 * both are saved together or not at all.
 */
export function entryRecipe(title: string, totals: EntryTotals) {
  return {
    title: title.trim(),
    sourceType: "quick_entry" as const,
    caloriesPerServing: String(totals.calories),
    proteinPerServing: String(totals.protein),
    carbsPerServing: String(totals.carbs),
    fatPerServing: String(totals.fat),
    servings: 1,
  };
}

/** "420 kcal · 25 min · Easy" under a suggestion's title. */
export function suggestionLine(
  suggestion: Pick<
    MealSuggestion,
    "calories" | "prepTimeMinutes" | "difficulty"
  >,
): string {
  const parts = [
    `${Math.round(suggestion.calories).toLocaleString("en-US")} kcal`,
  ];
  if (suggestion.prepTimeMinutes > 0) {
    parts.push(`${suggestion.prepTimeMinutes} min`);
  }
  parts.push(suggestion.difficulty);
  return parts.join(" · ");
}

/** How many more times today the server will make new suggestions. */
export function remainingNote(remaining: number): string {
  if (remaining <= 0) return "No new suggestions left today";
  return `${remaining} new ${remaining === 1 ? "suggestion" : "suggestions"} left today`;
}

export type AiAction = "estimate" | "extra" | "suggest";

const AI_FAILED: Record<AiAction, string> = {
  estimate: "We couldn’t estimate that. Try a simpler description.",
  extra: "We couldn’t estimate that one. Try another.",
  suggest: "We couldn’t get suggestions. Please try again.",
};

/** Why an estimate or a suggestion did not arrive, for beside its button. */
export function aiProblemText(action: AiAction, reply: Reply): string {
  if (reply.status === 0) {
    return "We couldn’t reach OCRecipes. Check your connection and try again.";
  }
  const body = isRecord(reply.body) ? reply.body : {};
  const code = body.code;
  if (code === "PREMIUM_REQUIRED") return AI_UPGRADE_NOTE;
  if (code === "AI_SHARING_REQUIRED") {
    return "This uses AI. Allow AI features in the OCRecipes phone app, then try again.";
  }
  if (code === "AI_NOT_CONFIGURED" || reply.status === 503) {
    return "This isn’t available right now. Please try again later.";
  }
  // One code, two meanings: the day's ten are used, or one is being made
  // right now (in another tab or on the phone). Only the words tell them apart.
  if (code === "DAILY_LIMIT_REACHED") {
    return typeof body.error === "string" && body.error.includes("already")
      ? "A suggestion is already on its way. Wait a moment, then try again."
      : "You’ve used today’s new suggestions. More arrive tomorrow.";
  }
  if (reply.status === 429 || code === "RATE_LIMITED") {
    return "Too many requests at once. Wait a minute, then try again.";
  }
  return AI_FAILED[action];
}

// --- What the API sent ------------------------------------------------------

/** A plain object: the least a reply must be before its fields are read. */
export function isRecord(body: unknown): body is Record<string, unknown> {
  return typeof body === "object" && body !== null && !Array.isArray(body);
}

/**
 * A list of planned meals, as far as the page relies on it: each has an id, a
 * day and a meal type. Anything else is treated as a failed load, not drawn.
 */
export function isItemList(body: unknown): body is MealPlanItemWithRelations[] {
  return (
    Array.isArray(body) &&
    body.every(
      (entry) =>
        isRecord(entry) &&
        typeof entry.id === "number" &&
        typeof entry.plannedDate === "string" &&
        typeof entry.mealType === "string",
    )
  );
}

/** The saved recipes, as far as the picker relies on them. */
export function isRecipeList(
  body: unknown,
): body is { items: MealPlanRecipe[]; total: number } {
  return (
    isRecord(body) &&
    typeof body.total === "number" &&
    Array.isArray(body.items) &&
    body.items.every(
      (entry) =>
        isRecord(entry) &&
        typeof entry.id === "number" &&
        typeof entry.title === "string",
    )
  );
}

/**
 * One recipe as the allergy check needs it: its allergens (or null) and its
 * ingredients. Anything else counts as unread, which is "not checked".
 */
export function isRecipeDetail(body: unknown): body is {
  allergens: MealPlanRecipe["allergens"];
  ingredients: unknown[];
} {
  return (
    isRecord(body) &&
    (body.allergens === null || Array.isArray(body.allergens)) &&
    Array.isArray(body.ingredients)
  );
}

const isNumberOrNull = (value: unknown): value is number | null =>
  value === null || typeof value === "number";

/** The foods an estimate found (`POST /api/food/parse-text`). */
export function isFoodList(body: unknown): body is { items: ParsedFoodItem[] } {
  return (
    isRecord(body) &&
    Array.isArray(body.items) &&
    body.items.every(
      (entry) =>
        isRecord(entry) &&
        typeof entry.name === "string" &&
        typeof entry.quantity === "number" &&
        (entry.unit == null || typeof entry.unit === "string") &&
        (entry.servingSize == null || typeof entry.servingSize === "string") &&
        isNumberOrNull(entry.calories) &&
        isNumberOrNull(entry.protein) &&
        isNumberOrNull(entry.carbs) &&
        isNumberOrNull(entry.fat),
    )
  );
}

const isStringList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((entry) => typeof entry === "string");

/**
 * Meal suggestions, as far as showing, checking and saving one relies on
 * them (`POST /api/meal-plan/suggest`). The ingredients must be readable:
 * the allergy check runs on their names.
 */
export function isSuggestionReply(
  body: unknown,
): body is { suggestions: MealSuggestion[]; remainingToday: number } {
  return (
    isRecord(body) &&
    typeof body.remainingToday === "number" &&
    Array.isArray(body.suggestions) &&
    body.suggestions.every(
      (entry) =>
        isRecord(entry) &&
        typeof entry.title === "string" &&
        typeof entry.description === "string" &&
        typeof entry.calories === "number" &&
        typeof entry.protein === "number" &&
        typeof entry.carbs === "number" &&
        typeof entry.fat === "number" &&
        typeof entry.prepTimeMinutes === "number" &&
        typeof entry.difficulty === "string" &&
        isStringList(entry.instructions) &&
        isStringList(entry.dietTags) &&
        Array.isArray(entry.ingredients) &&
        entry.ingredients.every(
          (ing) => isRecord(ing) && typeof ing.name === "string",
        ),
    )
  );
}

// --- Change this meal (slice S5) --------------------------------------------

/**
 * Whether "Change this meal" is drawn. A meal already eaten cannot change
 * (the food log would no longer match the plan; the server refuses with
 * 409), so nothing is offered until the day's eaten meals are known.
 */
export function canChangeMeal(
  item: Pick<MealPlanItemWithRelations, "id">,
  confirmedIds: Set<number> | undefined,
): boolean {
  return confirmedIds !== undefined && !confirmedIds.has(item.id);
}

/** What a screen reader hears once a meal has changed. */
export function changedText(title: string, note: string | null): string {
  const changed = `Changed to ${title}`;
  return note ? `${changed}. ${note}.` : changed;
}

/**
 * A change keeps the meal's servings, so the new dish's numbers are counted
 * that many times. Said only when that is not once.
 */
export function keptServingsNote(
  servings: string | null | undefined,
): string | null {
  const count = parseFloat(servings || "1");
  if (!Number.isFinite(count) || count === 1) return null;
  return `This meal stays at ${count} servings on the plan.`;
}

/** The add pane's words, and the same pane's words when it changes a meal. */
export interface PickWords {
  /** On the picked row or button while the request is out. */
  busy: string;
  /** The allergy question's yes. */
  anyway: string;
  /** The allergy question itself. */
  ask: string;
  /** Under the suggestions. */
  pickNote: string;
}

export const ADD_WORDS: PickWords = {
  busy: "Adding…",
  anyway: "Add anyway",
  ask: "Add it to the plan anyway?",
  pickNote: "Pick one to add it to the plan.",
};

export const CHANGE_WORDS: PickWords = {
  busy: "Changing…",
  anyway: "Change anyway",
  ask: "Change the meal to it anyway?",
  pickNote: "Pick one to change the meal to it.",
};

/**
 * The saved recipes without the one a meal already is: it is not offered as
 * its own replacement. The total drops with it, so "N of M" stays true.
 */
export function withoutRecipe<T extends { id: number }>(
  list: { items: T[]; total: number },
  recipeId: number,
): { items: T[]; total: number } {
  const items = list.items.filter((recipe) => recipe.id !== recipeId);
  return {
    items,
    total: list.total - (list.items.length - items.length),
  };
}
