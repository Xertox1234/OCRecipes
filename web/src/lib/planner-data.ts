// What the planner reads from the API, as TanStack queries.
// Spec: docs/superpowers/specs/2026-12-02-web-meal-planner-design.md.
//
// The query keys are the phone's (client/lib/query-keys.ts, client/hooks/
// useMealPlan.ts, useCalorieGoal.ts). The web may not import from client/, so
// they are repeated here; keep the two the same, so both apps invalidate the
// same way once the web starts changing meals.
import {
  keepPreviousData,
  MutationCache,
  QueryCache,
  QueryClient,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryKey,
} from "@tanstack/react-query";

import {
  getPickWarning,
  pickedFromIngredientNames,
  pickedFromRecipe,
  pickNeedsCheck,
  UNCHECKED_MEAL,
  type PickAudience,
  type PickFamily,
  type PickedMeal,
  type PickWarning,
} from "@shared/lib/meal-plan/pick-allergens";
import type { MealType } from "@shared/lib/meal-plan/items";
import type { Allergy, FamilyProfile } from "@shared/schema";
import type { SubscriptionStatus } from "@shared/types/premium";

import type { MealPlanItemWithRelations } from "@shared/types/meal-plan";

import {
  isFoodList,
  isItemList,
  isRecipeDetail,
  isRecipeList,
  isRecord,
  isSuggestionReply,
  recipesPath,
  withAudience,
  withConfirmed,
  withoutItem,
  type AudienceChoice,
} from "./planner";
import { call, isSignedOut, signInUrl, type Reply } from "./session";

/** A call the API answered with anything but success, or never answered. */
export class ApiProblem extends Error {
  readonly reply: Reply;
  constructor(reply: Reply) {
    super(`API replied ${reply.status}`);
    this.reply = reply;
  }
}

/**
 * `call` never throws; a query has to, or TanStack counts it as loaded. A
 * reply of the wrong shape counts as a failed load too: the page shows its
 * error instead of breaking on a field that is not there.
 */
async function get<T>(
  path: string,
  hasShape: (body: unknown) => body is T,
  headers?: Record<string, string>,
): Promise<T> {
  const reply = await call("GET", path, undefined, headers);
  if (reply.status < 200 || reply.status >= 300) throw new ApiProblem(reply);
  if (!hasShape(reply.body)) throw new ApiProblem(reply);
  return reply.body;
}

const isSubscription = (body: unknown): body is SubscriptionStatus =>
  isRecord(body) && typeof body.tier === "string" && isRecord(body.features);

const isDietaryProfile = (body: unknown): body is DietaryProfile | null =>
  body === null || isRecord(body);

interface FamilyProfiles {
  enabled: boolean;
  profiles: FamilyProfile[];
}
const isFamilyProfiles = (body: unknown): body is FamilyProfiles =>
  isRecord(body) &&
  Array.isArray(body.profiles) &&
  body.profiles.every(isRecord);

interface Goals {
  dailyCalorieGoal?: number | null;
}
const isGoals = (body: unknown): body is Goals =>
  isRecord(body) &&
  (body.dailyCalorieGoal == null || typeof body.dailyCalorieGoal === "number");

interface DailySummary {
  confirmedMealPlanItemIds?: number[];
}
const isDailySummary = (body: unknown): body is DailySummary =>
  isRecord(body) &&
  (body.confirmedMealPlanItemIds === undefined ||
    Array.isArray(body.confirmedMealPlanItemIds));

/** Only a lost connection or a fault on our side is worth a second try. */
function worthRetrying(error: unknown): boolean {
  if (!(error instanceof ApiProblem)) return false;
  return error.reply.status === 0 || error.reply.status >= 500;
}

/**
 * One place decides "the sign-in has ended": any read or change that says so
 * sends the person to sign in and back to this exact address.
 */
function leaveIfSignedOut(error: unknown): void {
  if (error instanceof ApiProblem && isSignedOut(error.reply)) {
    const here = `${window.location.pathname}${window.location.search}`;
    window.location.replace(signInUrl(here));
  }
}

export function createPlannerQueryClient(): QueryClient {
  return new QueryClient({
    queryCache: new QueryCache({ onError: leaveIfSignedOut }),
    mutationCache: new MutationCache({ onError: leaveIfSignedOut }),
    defaultOptions: {
      queries: {
        // These routes are rate limited: no refetch on every tab switch.
        staleTime: 60_000,
        refetchOnWindowFocus: false,
        retry: (failures, error) => failures < 1 && worthRetrying(error),
      },
    },
  });
}

/** The days' meals. Key: the phone's useMealPlanItems. */
export function useMealPlanItems(start: string, end: string, enabled: boolean) {
  return useQuery({
    queryKey: ["/api/meal-plan", start, end],
    queryFn: () => get(`/api/meal-plan?start=${start}&end=${end}`, isItemList),
    enabled,
  });
}

export function useSubscription() {
  return useQuery({
    queryKey: ["/api/subscription/status"],
    queryFn: () => get("/api/subscription/status", isSubscription),
  });
}

/** The part of the dietary profile the planner reads; null before one exists. */
export interface DietaryProfile {
  allergies?: Allergy[];
  familyPlanningEnabled?: boolean;
}

export function useDietaryProfile() {
  return useQuery({
    queryKey: ["/api/user/dietary-profile"],
    queryFn: () => get("/api/user/dietary-profile", isDietaryProfile),
  });
}

/**
 * The family profiles: asked for only while family planning is on, so a
 * lapsed or switched-off account never loads other people's details (the
 * phone's useFamilyContext).
 */
export function useFamilyProfiles(enabled: boolean) {
  return useQuery({
    queryKey: ["/api/family-profiles"],
    queryFn: () => get("/api/family-profiles", isFamilyProfiles),
    enabled,
  });
}

/** The phone's fallback when no goal has been set (useCalorieGoal). */
const DEFAULT_CALORIE_GOAL = 2000;

export function useCalorieGoal() {
  return useQuery({
    queryKey: ["/api/goals"],
    queryFn: () => get("/api/goals", isGoals),
    select: (goals) => goals.dailyCalorieGoal ?? DEFAULT_CALORIE_GOAL,
  });
}

/**
 * The meals of `day` already confirmed as eaten. The time zone goes with the
 * request: without it the API reads the day in UTC, which is the wrong day
 * for part of every evening in the Americas.
 */
export function useConfirmedIds(day: string, enabled: boolean) {
  return useQuery({
    queryKey: ["/api/daily-summary", day],
    queryFn: () =>
      get(`/api/daily-summary?date=${day}`, isDailySummary, {
        "X-Timezone": Intl.DateTimeFormat().resolvedOptions().timeZone,
      }),
    select: (summary) => new Set(summary.confirmedMealPlanItemIds ?? []),
    enabled,
  });
}

// --- Changing a planned meal (slice S2) -------------------------------------
//
// Each change shows at once and is undone if the server refuses it. Whatever
// the answer, the meals are then read again: a request that seemed to fail
// may still have arrived, and only the server knows which.

/** Every cached run of days starts with this (the phone's key). */
const PLAN_KEY = ["/api/meal-plan"] as const;
const SUMMARY_KEY = ["/api/daily-summary"] as const;

async function send(
  method: "POST" | "PATCH" | "DELETE",
  path: string,
  body?: Record<string, unknown>,
  headers?: Record<string, string>,
): Promise<void> {
  const reply = await call(method, path, body, headers);
  if (reply.status < 200 || reply.status >= 300) throw new ApiProblem(reply);
}

type Items = MealPlanItemWithRelations[];
type Snapshot = [QueryKey, unknown][];

/**
 * What the page does once a change is settled. Given to the hook, not to
 * each `mutate` call: TanStack runs per-call handlers only for the latest
 * call, so a second change started before the first answer would leave the
 * first one's failure unsaid.
 */
export interface Outcome<Input> {
  onDone: (input: Input) => void;
  onFailed: (input: Input, error: unknown) => void;
}

/** Applies `change` to every cached run of days; returns what was there. */
export async function changePlans(
  client: QueryClient,
  change: (items: Items) => Items,
): Promise<Snapshot> {
  // A read already on its way would put the old meals back over the change.
  await client.cancelQueries({ queryKey: PLAN_KEY });
  const before = client.getQueriesData({ queryKey: PLAN_KEY });
  client.setQueriesData({ queryKey: PLAN_KEY }, (old: unknown) =>
    isItemList(old) ? change(old) : old,
  );
  return before;
}

export function putBack(
  client: QueryClient,
  snapshot: Snapshot | undefined,
): void {
  for (const [key, data] of snapshot ?? []) client.setQueryData(key, data);
}

export interface RemoveInput {
  id: number;
  title: string;
}

/** DELETE /api/meal-plan/items/:id. */
export function useRemoveItem(outcome: Outcome<RemoveInput>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id }: RemoveInput) =>
      send("DELETE", `/api/meal-plan/items/${id}`),
    onMutate: ({ id }) =>
      changePlans(client, (items) => withoutItem(items, id)),
    onSuccess: (_data, input) => outcome.onDone(input),
    onError: (error, input, snapshot) => {
      putBack(client, snapshot);
      outcome.onFailed(input, error);
    },
    onSettled: () => client.invalidateQueries({ queryKey: PLAN_KEY }),
  });
}

export interface AudienceInput {
  id: number;
  choice: AudienceChoice;
}

/** PATCH /api/meal-plan/items/:id: who the meal is for. */
export function useSetAudience(outcome: Outcome<AudienceInput>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, choice }: AudienceInput) =>
      send("PATCH", `/api/meal-plan/items/${id}`, { ...choice }),
    onMutate: ({ id, choice }) =>
      changePlans(client, (items) => withAudience(items, id, choice)),
    onSuccess: (_data, input) => outcome.onDone(input),
    onError: (error, input, snapshot) => {
      putBack(client, snapshot);
      outcome.onFailed(input, error);
    },
    onSettled: () => client.invalidateQueries({ queryKey: PLAN_KEY }),
  });
}

export interface ConfirmInput {
  id: number;
  /** The meal's day: which day's eaten meals to mark at once. */
  day: string;
  title: string;
}

/**
 * POST /api/meal-plan/items/:id/confirm: the meal goes into the day's food
 * log. The time zone goes with it, as on the phone: the server reads the
 * meal's day in that zone.
 */
export function useConfirmItem(outcome: Outcome<ConfirmInput>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id }: ConfirmInput) =>
      send("POST", `/api/meal-plan/items/${id}/confirm`, undefined, {
        "X-Timezone": Intl.DateTimeFormat().resolvedOptions().timeZone,
      }),
    onMutate: async ({ id, day }) => {
      const key = [...SUMMARY_KEY, day];
      await client.cancelQueries({ queryKey: key });
      const before = client.getQueryData(key);
      // The cache holds the raw reply; the set of ids is made from it on read.
      client.setQueryData(key, (old: unknown) =>
        isDailySummary(old) ? withConfirmed(old, id) : old,
      );
      return { key, before };
    },
    onSuccess: (_data, input) => outcome.onDone(input),
    onError: (error, input, was) => {
      if (was) client.setQueryData(was.key, was.before);
      outcome.onFailed(input, error);
    },
    onSettled: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: SUMMARY_KEY }),
        client.invalidateQueries({ queryKey: PLAN_KEY }),
      ]),
  });
}

// --- Adding a meal from the saved recipes (slice S3) ------------------------

/** The phone's key for the saved recipes (useMealPlanRecipes). */
const RECIPES_KEY = ["/api/meal-plan/recipes"] as const;

/**
 * The person's saved recipes, newest first; the API sends 50 at most. With a
 * search word the server looks through every saved recipe's title. The key
 * for no search stays the phone's, so the invalidations below still reach it.
 */
export function useSavedRecipes(search = "") {
  const q = search.trim();
  return useQuery({
    queryKey: q === "" ? RECIPES_KEY : [...RECIPES_KEY, "search", q],
    queryFn: () => get(recipesPath(q), isRecipeList),
    // Keep the last list on screen while the next search loads.
    placeholderData: keepPreviousData,
  });
}

/**
 * The allergy check before a recipe goes into the plan, against whoever the
 * meal is for (the phone's useConfirmPlanPick). The list of recipes carries
 * no ingredients, and a recipe without ingredients stores an empty allergen
 * list that would read as "safe", so the one recipe is read first. A recipe
 * that cannot be read is "not checked", never safe. `people` is null while
 * the person's own allergies are not known: not checked either.
 */
export async function checkPick(
  client: QueryClient,
  recipeId: number,
  people: { choice: PickAudience; family: PickFamily } | null,
): Promise<PickWarning> {
  if (!people) return { kind: "unchecked" };
  if (!pickNeedsCheck(people.choice, people.family)) return null;
  let meal: PickedMeal;
  try {
    meal = pickedFromRecipe(
      await client.query({
        queryKey: [...RECIPES_KEY, recipeId],
        queryFn: () =>
          get(`/api/meal-plan/recipes/${recipeId}`, isRecipeDetail),
        staleTime: 60_000,
        retry: false,
      }),
    );
  } catch {
    meal = UNCHECKED_MEAL;
  }
  return getPickWarning(meal, people.choice, people.family);
}

/**
 * The same check for a meal that is not saved yet. A suggestion is checked
 * by its ingredient names, the derivation the server runs on save. A Simple
 * Entry keeps no ingredients (`null`): it is "not checked", never safe.
 */
export function checkUnsaved(
  ingredientNames: string[] | null,
  people: { choice: PickAudience; family: PickFamily } | null,
): PickWarning {
  if (!people) return { kind: "unchecked" };
  if (!pickNeedsCheck(people.choice, people.family)) return null;
  return getPickWarning(
    pickedFromIngredientNames(ingredientNames ?? []),
    people.choice,
    people.family,
  );
}

/** A saved recipe by its id, or a new recipe saved together with the meal. */
export type AddSource =
  | { recipeId: number }
  | { recipe: Record<string, unknown> };

export interface AddInput {
  /** Names what is being added, so its own button can say "Adding…". */
  key: string;
  source: AddSource;
  title: string;
  day: string;
  meal: MealType;
  choice: AudienceChoice;
  /** How many servings go on the plan; the server's one when left out. */
  servings?: number;
  /** "Allergens not checked", carried through to what is said afterwards. */
  note: string | null;
}

/** The body of `POST /api/meal-plan/items` for an add. */
export function addBody(input: AddInput): Record<string, unknown> {
  return {
    ...input.source,
    plannedDate: input.day,
    mealType: input.meal,
    ...(input.servings === undefined ? {} : { servings: input.servings }),
    ...input.choice,
  };
}

/**
 * POST /api/meal-plan/items with a saved recipe, or with a new one inline
 * (Simple Entry, a suggestion). Not shown before the server answers: the new
 * meal has no id until then. The call stays busy until the meals have been
 * read again, so the page can open the new meal the moment it reports done.
 * A 404 means the recipe is gone: the list is read again. A new recipe joins
 * the saved ones, so that list is read again after one too.
 */
export function useAddItem(outcome: {
  onDone: (input: AddInput, itemId: number | null) => void;
  onFailed: (input: AddInput, error: unknown) => void;
}) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (input: AddInput): Promise<number | null> => {
      const reply = await call("POST", "/api/meal-plan/items", addBody(input));
      if (reply.status < 200 || reply.status >= 300) {
        throw new ApiProblem(reply);
      }
      if ("recipe" in input.source) {
        void client.invalidateQueries({ queryKey: RECIPES_KEY, exact: true });
      }
      await client.invalidateQueries({ queryKey: PLAN_KEY });
      return isRecord(reply.body) && typeof reply.body.id === "number"
        ? reply.body.id
        : null;
    },
    onSuccess: (itemId, input) => outcome.onDone(input, itemId),
    onError: (error, input) => {
      // The request may still have arrived; only the server knows.
      void client.invalidateQueries({ queryKey: PLAN_KEY });
      if (error instanceof ApiProblem && error.reply.status === 404) {
        void client.invalidateQueries({ queryKey: RECIPES_KEY, exact: true });
      }
      outcome.onFailed(input, error);
    },
  });
}

// --- Change this meal (slice S5) --------------------------------------------

export interface ChangeInput {
  /** The planned meal that changes. */
  id: number;
  /** Names what it changes to, so its own button can say "Changing…". */
  key: string;
  source: AddSource;
  title: string;
  /** "Allergens not checked", carried through to what is said afterwards. */
  note: string | null;
}

/**
 * PUT /api/meal-plan/items/:id/recipe: the meal becomes another dish and
 * keeps its day, meal, servings, audience and place in the slot. The body is
 * the source alone; the server refuses anything else. Not shown before the
 * server answers (a new recipe has no id or picture until then); the call
 * stays busy until the meals have been read again. A 404 may mean the recipe
 * is gone and a 409 that the meal was eaten meanwhile, so both lists behind
 * those are read again.
 */
export function useChangeItem(outcome: Outcome<ChangeInput>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (input: ChangeInput): Promise<void> => {
      const reply = await call(
        "PUT",
        `/api/meal-plan/items/${input.id}/recipe`,
        { ...input.source },
      );
      if (reply.status < 200 || reply.status >= 300) {
        throw new ApiProblem(reply);
      }
      if ("recipe" in input.source) {
        void client.invalidateQueries({ queryKey: RECIPES_KEY, exact: true });
      }
      await client.invalidateQueries({ queryKey: PLAN_KEY });
    },
    onSuccess: (_data, input) => outcome.onDone(input),
    onError: (error, input) => {
      // The request may still have arrived; only the server knows.
      void client.invalidateQueries({ queryKey: PLAN_KEY });
      if (error instanceof ApiProblem && error.reply.status === 404) {
        void client.invalidateQueries({ queryKey: RECIPES_KEY, exact: true });
      }
      if (error instanceof ApiProblem && error.reply.status === 409) {
        void client.invalidateQueries({ queryKey: SUMMARY_KEY });
      }
      outcome.onFailed(input, error);
    },
  });
}

// --- Simple Entry and Suggest a meal (slice S4) -----------------------------
//
// Both ask an AI model, which costs money and, for suggestions, one of the
// day's ten. Neither is ever sent on its own: only a click starts one.

async function post<T>(
  path: string,
  body: Record<string, unknown>,
  hasShape: (reply: unknown) => reply is T,
  headers?: Record<string, string>,
): Promise<T> {
  const reply = await call("POST", path, body, headers);
  if (reply.status < 200 || reply.status >= 300) throw new ApiProblem(reply);
  // A reply that cannot be read is our fault, not the person's.
  if (!hasShape(reply.body)) throw new ApiProblem({ status: 500, body: null });
  return reply.body;
}

/** POST /api/food/parse-text: the foods in what was typed, with nutrition. */
export function useEstimateFood() {
  return useMutation({
    mutationFn: async (text: string) =>
      (await post("/api/food/parse-text", { text }, isFoodList)).items,
  });
}

/**
 * POST /api/meal-plan/suggest: three meals for a slot, sized to what is left
 * of that day. The time zone goes with it: the server reads the day's eaten
 * food in that zone.
 */
export function useSuggestions() {
  return useMutation({
    mutationFn: (slot: { day: string; meal: MealType }) =>
      post(
        "/api/meal-plan/suggest",
        { date: slot.day, mealType: slot.meal },
        isSuggestionReply,
        { "X-Timezone": Intl.DateTimeFormat().resolvedOptions().timeZone },
      ),
  });
}
