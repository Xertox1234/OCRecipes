/**
 * Everything a composed card's request names, read for the signed-in user in
 * one go, each thing once. An id that isn't theirs to see is simply missing
 * here, exactly like one that doesn't exist.
 */
import type {
  CommunityRecipe,
  MealPlanRecipe,
  PantryItem,
} from "@shared/schema";
import type {
  ComposedRecipe,
  ComposedRecipeRef,
} from "@shared/schemas/composed-card";
import { toTotalTimeMinutes } from "@shared/lib/recipe-time";
import {
  addCivilDays,
  civilDateString,
  civilDateToInstant,
} from "../../lib/civil-date";
import { cutText } from "../../lib/cut-text";
import { isSafeCommunityRecipe } from "../../lib/safe-community-recipe";
import { storage } from "../../storage";
import { MAX_PANTRY_ITEMS } from "../../storage/pantry";
import {
  generateGroceryItems,
  normalizeIngredientName,
  type AggregatedGroceryItem,
} from "../grocery-generation";
import { readIntakeWindow, type IntakeWindow } from "../intake-window";
import { WINDOW_DAYS } from "../layout-panel";
import { groupPantryByKey } from "../pantry-deduction";
import type {
  ComposedLeafRequest,
  ComposedPartRequest,
  ComposedRequest,
} from "./request";

export interface ComposedContext {
  userId: string;
  tz: string;
  now?: Date;
}

export interface RecipeSource {
  recipe: ComposedRecipe;
  servings: number | null;
  /** Grams per serving; null unless all three are stated. */
  macros: { protein: number; carbs: number; fat: number } | null;
  hasSteps: boolean;
  /** Null: not read for this card, or the recipe lists none. */
  ingredients: AggregatedGroceryItem[] | null;
}

type PlannedMeal = Awaited<
  ReturnType<typeof storage.getPlannedMealsInRange>
>[number];
type LoggedMeal = Awaited<ReturnType<typeof storage.getDailyLogItems>>[number];

export interface ComposedSources {
  /** The user's calendar day. */
  today: string;
  intake: IntakeWindow | null;
  recipes: ReadonlyMap<string, RecipeSource>;
  pantry: ReadonlyMap<string, PantryItem[]>;
  expiring: { name: string; expiresOn: string }[];
  planned: ReadonlyMap<number, PlannedMeal>;
  /** Logged meals by day, oldest first. */
  days: ReadonlyMap<string, LoggedMeal[]>;
}

/** The longest name, and picture address, a saved card keeps. */
const NAME_MAX = 200;
const IMAGE_URL_MAX = 2000;
/** "Go off soon" is within this many days, today counted. */
const EXPIRING_DAYS = 7;
/** How far around today a planned meal named by id is looked for. */
const PLANNED_BACK_DAYS = 30;
const PLANNED_AHEAD_DAYS = 60;

export const recipeKey = (ref: ComposedRecipeRef) => `${ref.source}:${ref.id}`;

/** A stored name as a card may hold it; blank ones get a plain word. */
export const cardName = (name: string, fallback = "Unnamed item") =>
  cutText(name.trim(), NAME_MAX) || fallback;

/** The database sends decimals as strings. Not stated stays not stated. */
export const wholeOrNull = (figure: string | number | null) =>
  figure === null ? null : Math.round(Number(figure));

/** Every leaf of a request, in reading order. */
export function leavesOf(
  parts: readonly ComposedPartRequest[],
): ComposedLeafRequest[] {
  return parts.flatMap((p) => ("parts" in p ? leavesOf(p.parts) : [p]));
}

/** A recipe's ingredients to compare with the pantry, in the recipe's order. */
function toNeeds(
  ingredients: Parameters<typeof generateGroceryItems>[0],
): AggregatedGroceryItem[] {
  const names = ingredients.map((i) => normalizeIngredientName(i.name));
  // The grocery list sorts by aisle.
  return generateGroceryItems(ingredients).sort(
    (a, b) => names.indexOf(a.name) - names.indexOf(b.name),
  );
}

function toSource(
  source: ComposedRecipeRef["source"],
  r: MealPlanRecipe | CommunityRecipe,
  ingredients: AggregatedGroceryItem[] | null,
): RecipeSource {
  const [protein, carbs, fat] = [
    wholeOrNull(r.proteinPerServing),
    wholeOrNull(r.carbsPerServing),
    wholeOrNull(r.fatPerServing),
  ];
  return {
    recipe: {
      source,
      id: r.id,
      title: cardName(r.title, "Untitled recipe"),
      calories: wholeOrNull(r.caloriesPerServing),
      protein,
      // One part of the time is not the whole, and 0 is not a time.
      minutes: toTotalTimeMinutes(r) || null,
      imageUrl:
        r.imageUrl && r.imageUrl.length <= IMAGE_URL_MAX ? r.imageUrl : null,
    },
    servings: r.servings && r.servings > 0 ? r.servings : null,
    macros:
      protein !== null && carbs !== null && fat !== null
        ? { protein, carbs, fat }
        : null,
    hasSteps: (r.instructions?.length ?? 0) > 0,
    ingredients: ingredients?.length ? ingredients : null,
  };
}

/** What the request names, before anything is read. */
function wanted(request: ComposedRequest) {
  const recipes = new Map<string, ComposedRecipeRef>();
  /** The recipes whose ingredients are compared with the pantry. */
  const compared = new Set<string>();
  const dates = new Set<string>();
  const planned = new Set<number>();
  let plannedButtons = false;
  let intake = false;
  let expiring = false;
  const add = (ref: ComposedRecipeRef, compare = false) => {
    recipes.set(recipeKey(ref), ref);
    if (compare) compared.add(recipeKey(ref));
  };

  const leaves = leavesOf(request.parts);
  const buysChoice = request.buttons.some(
    (b) => b.action === "add_to_groceries" && b.recipe === "choice",
  );
  for (const leaf of leaves) {
    if ("figure" in leaf && leaf.figure) intake = true;
    if (leaf.part === "macro_bar" && !leaf.recipe) intake = true;
    if ("recipe" in leaf && leaf.recipe) {
      add(leaf.recipe, leaf.part === "list");
    }
    if (leaf.part === "choice") {
      const compare = buysChoice || leaf.facts.includes("to_buy");
      leaf.recipes.forEach((r) => add(r, compare));
    }
    if (leaf.part !== "list") continue;
    if (leaf.of === "recipes") leaf.recipes.forEach((r) => add(r));
    if (leaf.of === "expiring_pantry") expiring = true;
    if (leaf.of === "logged") dates.add(leaf.date);
    if (leaf.of === "planned") {
      leaf.ids.forEach((id) => planned.add(id));
      plannedButtons ||= !!leaf.button;
    }
  }
  for (const b of request.buttons) {
    if ("recipe" in b && b.recipe !== "choice") {
      add(b.recipe, b.action === "add_to_groceries");
    }
    if (b.action === "log_again") dates.add(b.date);
  }
  return {
    recipes,
    compared,
    dates,
    planned,
    plannedButtons,
    intake,
    expiring,
  };
}

async function readRecipes(
  userId: string,
  refs: ReadonlyMap<string, ComposedRecipeRef>,
  compared: ReadonlySet<string>,
): Promise<Map<string, RecipeSource>> {
  const out = new Map<string, RecipeSource>();
  const all = [...refs.values()];
  const mine = all.filter((r) => r.source === "mine").map((r) => r.id);
  const community = all
    .filter((r) => r.source === "community")
    .map((r) => r.id);

  if (mine.length > 0) {
    for (const r of await storage.getMealPlanRecipesByIds(mine, userId)) {
      const key = recipeKey({ source: "mine", id: r.id });
      const full = compared.has(key)
        ? await storage.getMealPlanRecipeWithIngredients(r.id, userId)
        : undefined;
      out.set(
        key,
        toSource("mine", r, full ? toNeeds(full.ingredients) : null),
      );
    }
  }
  if (community.length > 0) {
    const [rows, profile] = await Promise.all([
      storage.getVisibleCommunityRecipesByIds(community, userId),
      storage.getUserProfile(userId),
    ]);
    for (const r of rows) {
      if (!isSafeCommunityRecipe(r, profile?.allergies ?? [])) continue;
      const key = recipeKey({ source: "community", id: r.id });
      // Only when the pantry is read too: against none, all of it is missing.
      const items = compared.has(key)
        ? toNeeds(
            r.ingredients.map((i) => ({
              name: i.name,
              quantity: i.quantity || null,
              unit: i.unit || null,
              category: null,
            })),
          )
        : null;
      out.set(key, toSource("community", r, items));
    }
  }
  return out;
}

/** Reads only what the request needs. Throws when a read fails. */
export async function readSources(
  request: ComposedRequest,
  { userId, tz, now = new Date() }: ComposedContext,
): Promise<ComposedSources> {
  const today = civilDateString(now, tz);
  const want = wanted(request);

  const readDays = async () => {
    const days = new Map<string, LoggedMeal[]>();
    // One at a time, so a card holds one connection for them.
    for (const date of want.dates) {
      days.set(
        date,
        await storage.getDailyLogItems(
          userId,
          civilDateToInstant(date, tz),
          tz,
        ),
      );
    }
    return days;
  };

  const [intake, recipes, pantry, expiring, planned, days] = await Promise.all([
    want.intake
      ? readIntakeWindow(userId, tz, today, WINDOW_DAYS[request.window])
      : null,
    readRecipes(userId, want.recipes, want.compared),
    want.compared.size > 0
      ? storage.getPantryItems(userId, MAX_PANTRY_ITEMS)
      : [],
    want.expiring
      ? storage.getPantryItemsExpiringBetween(
          userId,
          civilDateToInstant(today, tz),
          civilDateToInstant(addCivilDays(today, EXPIRING_DAYS), tz),
        )
      : [],
    // Family members' meals stay out: the saved card is described to the AI.
    want.planned.size > 0
      ? storage.getPlannedMealsInRange(
          userId,
          addCivilDays(today, -PLANNED_BACK_DAYS),
          addCivilDays(today, PLANNED_AHEAD_DAYS),
        )
      : [],
    readDays(),
  ]);

  const shown = planned.filter((m) => want.planned.has(m.id));
  // A planned meal's button acts on its recipe: is it there, has it steps?
  const behind = new Map<string, ComposedRecipeRef>();
  for (const { recipeId } of want.plannedButtons ? shown : []) {
    if (recipeId === null) continue;
    const ref = { source: "mine" as const, id: recipeId };
    if (!recipes.has(recipeKey(ref))) behind.set(recipeKey(ref), ref);
  }
  for (const [key, source] of await readRecipes(userId, behind, new Set())) {
    recipes.set(key, source);
  }

  return {
    today,
    intake,
    recipes,
    // In stock to the end of its last day, as the "go off soon" list has it.
    pantry: groupPantryByKey(
      pantry,
      new Date(civilDateToInstant(today, tz).getTime() - 1),
    ),
    expiring: expiring.flatMap((item) =>
      item.expiresAt
        ? [
            {
              name: cardName(item.name),
              expiresOn: civilDateString(item.expiresAt, tz),
            },
          ]
        : [],
    ),
    planned: new Map(shown.map((m) => [m.id, m])),
    days,
  };
}
