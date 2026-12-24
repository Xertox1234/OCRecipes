/**
 * Recipe search index — cross-cutting module owning the MiniSearch singleton
 * and its mutation primitives. Both `server/storage/` (writers) and
 * `server/services/recipe-search.ts` (readers + init) depend on this module,
 * preserving the `routes → services → storage` dependency direction and
 * satisfying the Storage Layer Purity pattern.
 */
import MiniSearch from "minisearch";
import { logger, toError } from "./logger";
import type { SearchableRecipe } from "@shared/types/recipe-search";
import type { MealPlanRecipe, CommunityRecipe } from "@shared/schema";
import { toTotalTimeMinutes } from "@shared/lib/recipe-time";

/**
 * Columns needed to hydrate a meal-plan search-index entry. Omits heavy JSONB
 * columns (`instructions`) that the index never reads.
 */
export type SearchIndexableMealPlanRecipe = Pick<
  MealPlanRecipe,
  | "id"
  | "userId"
  | "title"
  | "description"
  | "cuisine"
  | "dietTags"
  | "mealTypes"
  | "allergens"
  | "dietConflicts"
  | "spiceLevel"
  | "difficulty"
  | "prepTimeMinutes"
  | "cookTimeMinutes"
  | "caloriesPerServing"
  | "proteinPerServing"
  | "carbsPerServing"
  | "fatPerServing"
  | "servings"
  | "imageUrl"
  | "sourceUrl"
  | "createdAt"
>;

/**
 * Columns needed to hydrate a community search-index entry. Omits heavy JSONB
 * columns (`instructions`) that the index never reads.
 */
export type SearchIndexableCommunityRecipe = Pick<
  CommunityRecipe,
  | "id"
  | "title"
  | "description"
  | "ingredients"
  | "dietTags"
  | "mealTypes"
  | "allergens"
  | "dietConflicts"
  | "spiceLevel"
  | "difficulty"
  | "timeEstimate"
  | "servings"
  | "caloriesPerServing"
  | "proteinPerServing"
  | "carbsPerServing"
  | "fatPerServing"
  | "imageUrl"
  | "isCanonical"
  | "createdAt"
>;

// ────────────────────────────────────────────────────────────────────────────
// Helpers
// ────────────────────────────────────────────────────────────────────────────

function parseNum(val: string | null | undefined): number | null {
  if (val === null || val === undefined) return null;
  const n = parseFloat(val);
  return isNaN(n) ? null : n;
}

// ────────────────────────────────────────────────────────────────────────────
// Normalizers
// ────────────────────────────────────────────────────────────────────────────

export function mealPlanToSearchable(
  recipe: MealPlanRecipe | SearchIndexableMealPlanRecipe,
  ingredientNames: string[],
): SearchableRecipe {
  const prep = recipe.prepTimeMinutes ?? null;
  const cook = recipe.cookTimeMinutes ?? null;
  return {
    id: `personal:${recipe.id}`,
    source: "personal",
    userId: recipe.userId,
    title: recipe.title,
    description: recipe.description ?? null,
    ingredients: ingredientNames,
    cuisine: recipe.cuisine ?? null,
    dietTags: recipe.dietTags ?? [],
    mealTypes: recipe.mealTypes ?? [],
    // Pass `null` ("not yet derived") through unchanged — coercing to `[]`
    // here would mask un-analyzed recipes as safe in the search predicate.
    allergens: recipe.allergens ?? null,
    // Same contract as `allergens`: `null` = not checked.
    dietConflicts: recipe.dietConflicts ?? null,
    spiceLevel: recipe.spiceLevel ?? null,
    difficulty: recipe.difficulty ?? null,
    prepTimeMinutes: prep,
    cookTimeMinutes: cook,
    // One total-time rule app-wide: prep + cook only when BOTH are known.
    totalTimeMinutes: toTotalTimeMinutes({
      prepTimeMinutes: prep,
      cookTimeMinutes: cook,
    }),
    caloriesPerServing: parseNum(recipe.caloriesPerServing),
    proteinPerServing: parseNum(recipe.proteinPerServing),
    carbsPerServing: parseNum(recipe.carbsPerServing),
    fatPerServing: parseNum(recipe.fatPerServing),
    servings: recipe.servings ?? null,
    imageUrl: recipe.imageUrl ?? null,
    sourceUrl: recipe.sourceUrl ?? null,
    createdAt: recipe.createdAt ? recipe.createdAt.toISOString() : null,
    isCanonical: false,
  };
}

export function communityToSearchable(
  recipe: CommunityRecipe | SearchIndexableCommunityRecipe,
): SearchableRecipe {
  const ingredientList = recipe.ingredients ?? [];
  return {
    id: `community:${recipe.id}`,
    source: "community",
    userId: null,
    title: recipe.title,
    description: recipe.description ?? null,
    ingredients: ingredientList.map((i) => i.name),
    cuisine: null,
    dietTags: recipe.dietTags ?? [],
    mealTypes: recipe.mealTypes ?? [],
    // Pass `null` ("not yet derived") through unchanged — coercing to `[]`
    // here would mask un-analyzed recipes as safe in the search predicate.
    allergens: recipe.allergens ?? null,
    // Same contract as `allergens`: `null` = not checked.
    dietConflicts: recipe.dietConflicts ?? null,
    spiceLevel: recipe.spiceLevel ?? null,
    difficulty: recipe.difficulty ?? null,
    prepTimeMinutes: null,
    cookTimeMinutes: null,
    // Community recipes have no prep/cook columns — read the free-text
    // `timeEstimate` ("20 min"); unreadable → null.
    totalTimeMinutes: toTotalTimeMinutes({
      timeEstimate: recipe.timeEstimate,
    }),
    caloriesPerServing: parseNum(recipe.caloriesPerServing),
    proteinPerServing: parseNum(recipe.proteinPerServing),
    carbsPerServing: parseNum(recipe.carbsPerServing),
    fatPerServing: parseNum(recipe.fatPerServing),
    servings: recipe.servings ?? null,
    imageUrl: recipe.imageUrl ?? null,
    sourceUrl: null,
    createdAt: recipe.createdAt ? recipe.createdAt.toISOString() : null,
    isCanonical: recipe.isCanonical ?? false,
  };
}

// ────────────────────────────────────────────────────────────────────────────
// MiniSearch index singleton
// ────────────────────────────────────────────────────────────────────────────

let index: MiniSearch<SearchableRecipe> | null = null;
let documentStore: Map<string, SearchableRecipe> = new Map();
let initialized = false;
// Removed before the first load finished: that load may already have read them
// from the database, so it must leave them out.
let removedWhileLoading = new Set<string>();

function createIndex(): MiniSearch<SearchableRecipe> {
  return new MiniSearch<SearchableRecipe>({
    idField: "id",
    fields: ["title", "ingredients", "description", "cuisine", "dietTags"],
    searchOptions: {
      boost: { title: 3, ingredients: 2 },
      fuzzy: 0.2,
      prefix: true,
    },
    extractField(document, fieldName) {
      const val = (document as unknown as Record<string, unknown>)[fieldName];
      if (Array.isArray(val)) return val.join(" ");
      if (val === null || val === undefined) return "";
      return String(val);
    },
  });
}

export function getIndex(): MiniSearch<SearchableRecipe> {
  if (!index) {
    index = createIndex();
  }
  return index;
}

export function getDocumentStore(): Map<string, SearchableRecipe> {
  return documentStore;
}

export function isIndexInitialized(): boolean {
  return initialized;
}

export function markIndexInitialized(): void {
  initialized = true;
  removedWhileLoading.clear();
}

/** Whether a load in progress must leave this document out. */
export function wasRemovedWhileLoading(id: string): boolean {
  return removedWhileLoading.has(id);
}

// ────────────────────────────────────────────────────────────────────────────
// Mutation primitives — called by storage after writes commit
// ────────────────────────────────────────────────────────────────────────────

export function addToIndex(doc: SearchableRecipe): void {
  removedWhileLoading.delete(doc.id);
  if (!index) return;
  // Remove existing before re-adding (update)
  if (documentStore.has(doc.id)) {
    try {
      index.remove({ id: doc.id } as SearchableRecipe);
    } catch (err) {
      // Best effort; the add below still runs. Logged so a systematic fault
      // is not invisible (reliability audit 2026-11-19, L-obs-1).
      logger.warn(
        { err: toError(err), id: doc.id },
        "search index: remove before re-add failed",
      );
    }
  }
  index.add(doc);
  documentStore.set(doc.id, doc);
}

export function removeFromIndex(id: string): void {
  if (!initialized) removedWhileLoading.add(id);
  if (!index) return;
  if (documentStore.has(id)) {
    const doc = documentStore.get(id)!;
    try {
      index.remove(doc);
    } catch (err) {
      logger.warn({ err: toError(err), id }, "search index: remove failed");
    }
    documentStore.delete(id);
  }
}

export function resetSearchIndex(): void {
  index = null;
  documentStore = new Map();
  initialized = false;
  removedWhileLoading = new Set();
}
