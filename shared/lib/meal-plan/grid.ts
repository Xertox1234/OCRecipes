import type { MealPlanItemWithRelations } from "@shared/types/meal-plan";
// Device-LOCAL basis, like the rest of the Plan tab: `planned_date` is the
// day the user tapped, so every key here comes from local getters.
import { toLocalDateString } from "@shared/lib/date";

import type { Allergy, FamilyProfile } from "@shared/schema";
import {
  type CellFamilyInfo,
  countsTowardUser,
  getCellFamilyInfo,
} from "./family";
import { type MealType, computeItemMacros } from "./items";

/** Row order of the grid; the phone's day screen lists its meals in the same order. */
export const GRID_MEAL_TYPES: readonly MealType[] = [
  "breakfast",
  "lunch",
  "snack",
  "dinner",
];

const DAY_MS = 24 * 60 * 60 * 1000;

export interface GridCell {
  /** Sorted by sortOrder, then id. */
  items: MealPlanItemWithRelations[];
  /** The first item's title; null when the slot is empty. */
  title: string | null;
  /** The first item's recipe image; null otherwise. */
  imageUrl: string | null;
  /** How many items sit behind the first one. */
  extraCount: number;
  /** Every item's calories, a profile's meal included (what the cell shows). */
  calories: number;
  /** The calories that count toward the user: profile meals left out. */
  userCalories: number;
  /** Who the slot is for and whether it clashes; only set when family planning is on. */
  family?: CellFamilyInfo;
}

/** The family context the grid's markers are built from. */
export interface GridFamily {
  profiles: FamilyProfile[];
  userAllergies: Allergy[];
}

export interface GridDay {
  date: Date;
  dateStr: string;
  isToday: boolean;
  cells: Record<MealType, GridCell>;
  /** Sum of the day's four cells, the user's own calories only. */
  calories: number;
}

export function addDays(date: Date, days: number): Date {
  const result = new Date(date);
  result.setDate(result.getDate() + days);
  return result;
}

/** The seven local midnights of `anchor`'s week, Sunday first (the phone's grid). */
export function getWeekDates(anchor: Date): Date[] {
  const weekStart = new Date(anchor);
  weekStart.setHours(0, 0, 0, 0);
  weekStart.setDate(weekStart.getDate() - weekStart.getDay());
  return Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
}

/**
 * `count` local midnights starting on `anchor`'s own day, with no snap to the
 * start of the week (the web planner's four days from today).
 */
export function getDayWindow(anchor: Date, count: number): Date[] {
  const start = new Date(anchor);
  start.setHours(0, 0, 0, 0);
  return Array.from({ length: count }, (_, i) => addDays(start, i));
}

const LOCAL_DATE_FORMAT = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Reads a YYYY-MM-DD string as that LOCAL calendar day (`new Date(string)`
 * would read it as UTC). Returns null for anything else, including a
 * well-formed string that is not a real day (2026-02-30).
 */
export function parseLocalDateString(value: unknown): Date | null {
  if (typeof value !== "string") return null;
  const match = LOCAL_DATE_FORMAT.exec(value);
  if (!match) return null;
  const date = new Date(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
  );
  return toLocalDateString(date) === value ? date : null;
}

function emptyCell(): GridCell {
  return {
    items: [],
    title: null,
    imageUrl: null,
    extraCount: 0,
    calories: 0,
    userCalories: 0,
  };
}

function isGridMealType(value: string): value is MealType {
  return (GRID_MEAL_TYPES as readonly string[]).includes(value);
}

/** Same rule as the day screen's rows (MealSlotSection). */
export function itemTitle(item: MealPlanItemWithRelations): string {
  return item.recipe?.title || item.scannedItem?.productName || "Unknown item";
}

function buildCell(
  items: MealPlanItemWithRelations[],
  family?: GridFamily,
): GridCell {
  if (items.length === 0) return emptyCell();
  const sorted = [...items].sort(
    (a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.id - b.id,
  );
  const first = sorted[0];
  const info = family
    ? {
        family: getCellFamilyInfo(
          sorted,
          { allergies: family.userAllergies },
          family.profiles,
        ),
      }
    : {};
  return {
    ...info,
    items: sorted,
    title: itemTitle(first),
    imageUrl: first.recipe?.imageUrl ?? null,
    extraCount: sorted.length - 1,
    calories: sorted.reduce(
      (sum, item) => sum + (computeItemMacros(item)?.calories ?? 0),
      0,
    ),
    userCalories: sorted.reduce(
      (sum, item) =>
        countsTowardUser(item)
          ? sum + (computeItemMacros(item)?.calories ?? 0)
          : sum,
      0,
    ),
  };
}

/**
 * Lays the items out as one day of four slots per date in `weekDates` (the
 * phone passes its week, the web four days). Items dated outside `weekDates`,
 * or with a meal type the grid has no row for, are left out.
 */
export function buildWeekGrid(
  items: MealPlanItemWithRelations[] | undefined,
  weekDates: Date[],
  today: Date,
  family?: GridFamily,
): GridDay[] {
  const todayStr = toLocalDateString(today);
  const bySlot = new Map<string, MealPlanItemWithRelations[]>();
  for (const item of items ?? []) {
    if (!isGridMealType(item.mealType)) continue;
    const key = `${item.plannedDate}|${item.mealType}`;
    const slot = bySlot.get(key);
    if (slot) slot.push(item);
    else bySlot.set(key, [item]);
  }

  return weekDates.map((date) => {
    const dateStr = toLocalDateString(date);
    const cells = {} as Record<MealType, GridCell>;
    let calories = 0;
    for (const mealType of GRID_MEAL_TYPES) {
      const cell = buildCell(
        bySlot.get(`${dateStr}|${mealType}`) ?? [],
        family,
      );
      cells[mealType] = cell;
      calories += cell.userCalories;
    }
    return { date, dateStr, isToday: dateStr === todayStr, cells, calories };
  });
}

/** Slots with at least one item. */
export function countPlannedSlots(days: GridDay[]): number {
  let count = 0;
  for (const day of days) {
    for (const mealType of GRID_MEAL_TYPES) {
      if (day.cells[mealType].items.length > 0) count += 1;
    }
  }
  return count;
}

/** Every slot the grid shows: four for each day. */
export function countTotalSlots(days: GridDay[]): number {
  return days.length * GRID_MEAL_TYPES.length;
}

/**
 * Whether moving the week to `nextAnchor` goes past the plan's forward limit.
 * Same rounding as the limit the Plan tab has always used.
 */
export function isBeyondForwardLimit(
  nextAnchor: Date,
  today: Date,
  maxDaysForward: number,
): boolean {
  const daysForward = Math.round(
    (nextAnchor.getTime() - today.getTime()) / DAY_MS,
  );
  return daysForward > maxDaysForward;
}

/**
 * Whether stepping one day at a time to `day` goes past the plan's forward
 * limit. The grid's limit moves whole weeks, so it shows every day of the
 * week holding today + `maxDaysForward`; the day arrows reach the same days.
 */
export function isDayBeyondForwardLimit(
  day: Date,
  today: Date,
  maxDaysForward: number,
): boolean {
  const lastWeekStart = getWeekDates(addDays(today, maxDaysForward))[0];
  return getWeekDates(day)[0].getTime() > lastWeekStart.getTime();
}

/** The column the grid opens on: today's when it is in the week, else the first. */
export function getInitialColumnIndex(days: GridDay[]): number {
  const index = days.findIndex((day) => day.isToday);
  return index === -1 ? 0 : index;
}

function weekdayName(date: Date): string {
  return date.toLocaleDateString("en-US", { weekday: "long" });
}

function formatCalories(calories: number): string {
  return calories.toLocaleString("en-US");
}

export function getCellAccessibilityLabel(
  day: GridDay,
  mealType: MealType,
): string {
  const cell = day.cells[mealType];
  const slot = `${weekdayName(day.date)} ${mealType}`;
  if (cell.title === null) return `${slot}, empty, add a meal`;
  const what =
    cell.extraCount > 0
      ? `${cell.title} and ${cell.extraCount} more`
      : cell.title;
  const audience = cell.family?.audienceLabel
    ? `, ${cell.family.audienceLabel}`
    : "";
  const warning = cell.family?.warning ? ", allergen warning" : "";
  return `${slot}, ${what}, ${formatCalories(cell.calories)} calories${audience}${warning}`;
}

export function getDayHeaderAccessibilityLabel(day: GridDay): string {
  const monthDay = day.date.toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
  });
  const name = `${weekdayName(day.date)} ${monthDay}`;
  return `${day.isToday ? "Today, " : ""}${name}, ${formatCalories(day.calories)} calories planned`;
}

/**
 * Start date to hand the pantry plan screen: a future week starts on its
 * first day; the current week and past weeks leave the screen's own default
 * (tomorrow) in place.
 */
export function getPantryPlanStartDate(
  weekDates: Date[],
  today: Date,
): string | undefined {
  const first = weekDates[0];
  if (!first) return undefined;
  const firstStr = toLocalDateString(first);
  return firstStr > toLocalDateString(today) ? firstStr : undefined;
}

/** "Tue, Nov 17" for a YYYY-MM-DD local day; empty for anything else. */
export function formatSheetDayLabel(dateStr: string): string {
  const date = parseLocalDateString(dateStr);
  if (!date) return "";
  return date.toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}
