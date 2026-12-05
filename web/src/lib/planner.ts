// The web planner's own logic: what the address bar selects, which four days
// show, and how far ahead the plan reaches. Everything about meals themselves
// (the grid, macros, who a meal is for) is the phone's code in shared/.
// Spec: docs/superpowers/specs/2026-12-02-web-meal-planner-design.md.
//
// No browser and no React in this file, so it is tested as plain functions
// (planner.test.ts).
import { toLocalDateString } from "@shared/lib/date";
import { countsTowardUser } from "@shared/lib/meal-plan/family";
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
  type ItemMacros,
  type MealType,
} from "@shared/lib/meal-plan/items";
import type { Allergy, FamilyProfile } from "@shared/schema";
import {
  isFamilyPlanningActive,
  type MealAudience,
} from "@shared/types/family";
import type { MealPlanItemWithRelations } from "@shared/types/meal-plan";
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
  const max =
    plan === "premium" ? PREMIUM_MAX_DAYS_FORWARD : FREE_MAX_DAYS_FORWARD;
  const next = addDays(windowStart, WINDOW_DAYS);
  if (!isBeyondForwardLimit(next, today, max)) return { allowed: true };
  switch (plan) {
    case "loading":
      return { allowed: false, reason: null };
    case "failed":
      return {
        allowed: false,
        reason:
          "We couldn’t check how far ahead you can plan. Reload the page to try again.",
      };
    case "premium":
      return {
        allowed: false,
        reason: `You can plan up to ${PREMIUM_MAX_DAYS_FORWARD} days ahead.`,
      };
    case "free":
      return {
        allowed: false,
        reason: `The free plan covers the next ${FREE_MAX_DAYS_FORWARD} days. Upgrade in the phone app to plan up to ${PREMIUM_MAX_DAYS_FORWARD} days ahead.`,
      };
  }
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
 * day instead, and so does one of a meal type the planner does not draw. An
 * empty slot shows the day until the add menu exists (S3).
 */
export function paneFor(
  selection: Selection,
  items: MealPlanItemWithRelations[] | undefined,
): Pane {
  const dayPane: Pane = { kind: "day", day: selection.day };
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

export type MealAction = "remove" | "audience" | "confirm";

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
    return action === "confirm"
      ? "Already marked as eaten"
      : "This meal is already marked as eaten, so it can’t move to someone else.";
  }
  if (code === "PREMIUM_REQUIRED") {
    return UPGRADE_NOTE[action === "confirm" ? "confirm" : "audience"];
  }
  if (code === "FAMILY_PLANNING_OFF") {
    return "Family meal planning is turned off. Turn it on in the phone app.";
  }
  if (reply.status === 404) return "This meal is no longer in your plan.";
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
