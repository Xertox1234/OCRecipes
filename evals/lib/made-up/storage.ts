/**
 * The app's storage, answered from the made-up people (./people.ts) while a
 * card eval runs. The real tools and the real card builder then run unchanged,
 * so their shapes can't drift from what the app sends the Coach.
 *
 * Every other storage call throws: an empty answer would read as "the Coach
 * chose not to use a card".
 */
import "./no-database";
import { AsyncLocalStorage } from "node:async_hooks";
import type { RecipeIngredient } from "@shared/schema";
import {
  createMockGroceryList,
  createMockGroceryListItem,
  createMockMealPlanItem,
} from "../../../server/__tests__/factories";
import {
  initSearchIndex,
  resetSearchIndex,
} from "../../../server/services/recipe-search";
import { storage } from "../../../server/storage";
import { getDayBounds } from "../../../server/storage/helpers";
import { COMMUNITY, PEOPLE, day, type Person, type PlannedRow } from "./people";

const everyone: Person[] = Object.values(PEOPLE);

function personOf(userId: string): Person {
  const found = everyone.find((p) => p.user.id === userId);
  if (!found) throw new Error(`No made-up person ${userId}`);
  return found;
}

/** The app's word match: every word somewhere in the text, in any order. */
function hasEvery(text: string, words: readonly string[]): boolean {
  const plain = (s: string) => s.toLowerCase().replace(/[’‘]/g, "'");
  return words.every((w) => plain(text).includes(plain(w)));
}

const within = (at: Date, from?: Date, until?: Date) =>
  (!from || at >= from) && (!until || at < until);

const MEALS = ["breakfast", "lunch", "dinner", "snack"];

/** A person's planned meals from one day to another, in the app's order. */
function plannedMeals(userId: string, from: string, to: string) {
  const p = personOf(userId);
  return p.planned
    .filter((m) => m.plannedDate >= from && m.plannedDate <= to)
    .sort(
      (a, b) =>
        a.plannedDate.localeCompare(b.plannedDate) ||
        MEALS.indexOf(a.mealType) - MEALS.indexOf(b.mealType),
    )
    .map((meal: PlannedRow) => {
      const recipe = p.recipes.find((r) => r.id === meal.recipeId);
      if (!recipe) throw new Error(`Planned meal ${meal.id} has no recipe`);
      return { meal, recipe };
    });
}

const goingOff = (userId: string, from: Date, to: (at: Date) => boolean) =>
  personOf(userId)
    .pantry.filter((i) => i.expiresAt && i.expiresAt >= from && to(i.expiresAt))
    .sort((a, b) => a.expiresAt!.getTime() - b.expiresAt!.getTime());

type Storage = typeof storage;
/** Each storage call's answer, given at once; `later` makes it a promise. */
type MadeUp = {
  [K in keyof Storage]?: Storage[K] extends (
    ...args: infer Args
  ) => Promise<infer Answer>
    ? (...args: Args) => Answer
    : never;
};

/** Answers as a database read does: a promise, which rejects on a throw. */
const later =
  (answer: (...args: never[]) => unknown) =>
  (...args: never[]) =>
    Promise.resolve().then(() => answer(...args));

const madeUp = {
  getUser: (userId) => personOf(userId).user,
  getUserProfile: (userId) => personOf(userId).profile,
  getFamilyProfiles: (userId) => {
    personOf(userId);
    return [];
  },

  getUserMealPlanRecipes: (userId, limit = 50, offset = 0, title) => {
    const words = (title ?? "").split(/\s+/).filter(Boolean);
    const found = personOf(userId).recipes.filter((r) =>
      hasEvery(r.title, words),
    );
    return { items: found.slice(offset, offset + limit), total: found.length };
  },
  getMealPlanRecipe: (id, userId) =>
    personOf(userId).recipes.find((r) => r.id === id),
  getMealPlanRecipesByIds: (ids, userId) =>
    personOf(userId).recipes.filter((r) => ids.includes(r.id)),
  getMealPlanRecipeWithIngredients: (id, userId) =>
    personOf(userId).recipes.find((r) => r.id === id),
  getRecipeIdsWithIngredients: (ids) =>
    new Set(
      everyone
        .flatMap((p) => p.recipes)
        .filter((r) => ids.includes(r.id) && r.ingredients.length > 0)
        .map((r) => r.id),
    ),
  getVisibleCommunityRecipesByIds: (ids) =>
    COMMUNITY.filter((r) => ids.includes(r.id)),

  // What the recipe search is built from.
  getAllMealPlanRecipes: () => everyone.flatMap((p) => p.recipes),
  getAllPublicCommunityRecipes: () => COMMUNITY,
  getAllRecipeIngredients: () =>
    new Map<number, RecipeIngredient[]>(
      everyone.flatMap((p) => p.recipes).map((r) => [r.id, r.ingredients]),
    ),

  getDailyLogItems: (userId, date, tz) => {
    const { startOfDay, endOfDay } = getDayBounds(date, tz);
    return personOf(userId).logs.filter((l) =>
      within(l.loggedAt, startOfDay, endOfDay),
    );
  },
  getDailySummary: (userId, date, tz) => {
    const { startOfDay, endOfDay } = getDayBounds(date, tz);
    const logs = personOf(userId).logs.filter((l) =>
      within(l.loggedAt, startOfDay, endOfDay),
    );
    const total = (key: "calories" | "protein" | "carbs" | "fat") =>
      logs.reduce((sum, l) => sum + (l[key] ?? 0), 0);
    return {
      totalCalories: total("calories"),
      totalProtein: total("protein"),
      totalCarbs: total("carbs"),
      totalFat: total("fat"),
      itemCount: logs.length,
    };
  },
  findLoggedFood: (userId, { words, from, until, limit }) => {
    const found = personOf(userId)
      .logs.filter(
        (l) => hasEvery(l.name ?? "", words) && within(l.loggedAt, from, until),
      )
      .reverse();
    return {
      foods: found.slice(0, limit).map((l) => ({
        name: l.name ?? "",
        mealType: l.mealType,
        loggedAt: l.loggedAt,
      })),
      hasMore: found.length > limit,
    };
  },
  findInCoachChat: (
    userId,
    { words, from, until, limit, except = [], leaveOut },
  ) => {
    const found = personOf(userId).chat.filter(
      (m) =>
        !except.includes(m.id) &&
        within(m.at, from, until) &&
        !leaveOut?.(m.text) &&
        (hasEvery(m.text, words) || m.onCards.some((c) => hasEvery(c, words))),
    );
    return {
      results: found.slice(0, limit).map((m) => ({
        messageId: m.id,
        createdAt: m.at.toISOString(),
        role: m.role,
        text: hasEvery(m.text, words) ? m.text : null,
        lines: m.onCards
          .filter((c) => hasEvery(c, words))
          .map((text) => ({ kind: "recipes" as const, text })),
      })),
      hasMore: found.length > limit,
    };
  },

  getDailyLogsInRange: (userId, from, to) =>
    personOf(userId).logs.filter((l) => within(l.loggedAt, from, to)),
  getMostEatenFoods: (userId, from, to, limit = 5) => {
    const times = new Map<string, number>();
    for (const l of personOf(userId).logs)
      if (l.name && within(l.loggedAt, from, to))
        times.set(l.name, (times.get(l.name) ?? 0) + 1);
    return [...times]
      .map(([name, timesLogged]) => ({ name, timesLogged }))
      .filter((f) => f.timesLogged >= 3)
      .sort(
        (a, b) => b.timesLogged - a.timesLogged || a.name.localeCompare(b.name),
      )
      .slice(0, limit);
  },

  // What a turn reads besides: notes, and cards still open in the chat.
  getActiveNotebookEntries: (userId) => personOf(userId).notebook,
  getCommitmentsWithDueFollowUp: () => [],
  getDayNotesForCoach: () => [],
  getLiveWriteCard: () => undefined,
  getLatestLoggedFoodCard: () => undefined,

  getPantryItems: (userId, limit = 200) =>
    personOf(userId).pantry.slice(0, limit),
  getExpiringPantryItems: (userId, withinDays) => {
    const last = Date.now() + withinDays * 86_400_000;
    return goingOff(userId, new Date(), (at) => at.getTime() <= last);
  },
  getPantryItemsExpiringBetween: (userId, from, to) =>
    goingOff(userId, from, (at) => at < to),

  getMealPlanItemSummaries: (userId, from, to) =>
    plannedMeals(userId, from, to).map(({ meal, recipe }) => ({
      ...createMockMealPlanItem({ ...meal, userId }),
      recipe,
      scannedItem: null,
    })),
  getPlannedMealsInRange: (userId, from, to) =>
    plannedMeals(userId, from, to).map(({ meal, recipe }) => ({
      id: meal.id,
      plannedDate: meal.plannedDate,
      mealType: meal.mealType,
      servings: "1",
      audience: "self",
      familyProfileId: null,
      name: recipe.title,
      calories: recipe.caloriesPerServing,
      recipeId: recipe.id,
      imageUrl: recipe.imageUrl,
      prepTimeMinutes: recipe.prepTimeMinutes,
      cookTimeMinutes: recipe.cookTimeMinutes,
      eaten: false,
    })),

  // No made-up log came from the plan, so every planned meal is still to eat.
  getUneatenPlannedMeals: (userId, date) =>
    plannedMeals(userId, date, date).map(({ meal, recipe }) => ({
      id: meal.id,
      name: recipe.title,
      mealType: meal.mealType,
      servings: "1",
      calories: recipe.caloriesPerServing,
      forFamily: false,
    })),

  getGroceryListsWithOpenItems: (userId, opts = {}) =>
    personOf(userId)
      .groceries.filter(
        (l) =>
          (opts.listId === undefined || l.id === opts.listId) &&
          (!opts.titleContains ||
            l.title.toLowerCase().includes(opts.titleContains.toLowerCase())),
      )
      .slice(0, opts.limit)
      .map((l) => ({
        ...createMockGroceryList({
          id: l.id,
          userId,
          title: l.title,
          dateRangeStart: day(-2),
          dateRangeEnd: day(4),
        }),
        items: l.open
          .map(([name, quantity, unit], i) =>
            createMockGroceryListItem({
              id: l.id * 100 + i,
              groceryListId: l.id,
              name,
              quantity,
              unit,
            }),
          )
          .slice(0, opts.itemsPerList),
        openCount: l.open.length,
        boughtCount: l.bought,
      })),

  getScannedItemsByIds: (ids, userId) =>
    personOf(userId).scans.filter((s) => ids.includes(s.id)),
  getScannedItems: (userId, limit = 50, offset = 0) => {
    const { scans } = personOf(userId);
    return {
      items: scans
        .slice(offset, offset + limit)
        .map((s) => ({ ...s, isFavourited: false })),
      total: scans.length,
    };
  },

  listWeeklyReports: (userId, limit = 60) =>
    personOf(userId)
      .reports.slice(0, limit)
      .map((r) => ({
        id: r.id,
        weekStart: r.weekStart,
        weekEnd: r.weekEnd,
        headline: r.content.headline,
        seenAt: r.seenAt,
        proteinDaysMet: r.facts.proteinDaysMet,
        daysActive: r.facts.daysActive,
        recipesAdded: r.facts.recipesAdded,
      })),
  getWeeklyReport: (userId, id) =>
    personOf(userId).reports.find((r) => r.id === id) ?? null,
} satisfies MadeUp;

/** What each run below asked for in vain; runs can go side by side. */
const misses = new AsyncLocalStorage<Set<string>>();

/**
 * Runs a turn, and fails it if the app asked for something the made-up people
 * don't have. Much of the app catches a failed read and goes on with less, so
 * the throw alone would not be seen.
 */
export async function stopOnMiss<T>(run: () => Promise<T>): Promise<T> {
  const missed = new Set<string>();
  const result = await misses.run(missed, run);
  if (missed.size === 0) return result;
  const names = [...missed].join(", ");
  throw new Error(`The card eval has no made-up answer for storage.${names}`);
}

/** Puts the made-up people in the storage's place. Returns the undo. */
export async function useMadeUpStorage(): Promise<() => void> {
  const real = { ...storage };
  const refuse = (name: string) => () => {
    misses.getStore()?.add(name);
    throw new Error(`The card eval has no made-up answer for storage.${name}`);
  };
  const answers: Partial<Record<string, (...args: never[]) => unknown>> =
    madeUp;
  for (const [name, call] of Object.entries(real)) {
    // The cooking sessions are an object, kept in memory already.
    if (typeof call !== "function") continue;
    Object.assign(storage, { [name]: later(answers[name] ?? refuse(name)) });
  }
  resetSearchIndex();
  await initSearchIndex();
  return () => {
    Object.assign(storage, real);
    resetSearchIndex();
  };
}
