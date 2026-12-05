// What the planner reads from the API, as TanStack queries.
// Spec: docs/superpowers/specs/2026-12-02-web-meal-planner-design.md.
//
// The query keys are the phone's (client/lib/query-keys.ts, client/hooks/
// useMealPlan.ts, useCalorieGoal.ts). The web may not import from client/, so
// they are repeated here; keep the two the same, so both apps invalidate the
// same way once the web starts changing meals.
import { QueryCache, QueryClient, useQuery } from "@tanstack/react-query";

import type { Allergy, FamilyProfile } from "@shared/schema";
import type { SubscriptionStatus } from "@shared/types/premium";

import { isItemList, isRecord } from "./planner";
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

export function createPlannerQueryClient(): QueryClient {
  return new QueryClient({
    queryCache: new QueryCache({
      // One place decides "the sign-in has ended": any read that says so
      // sends the person to sign in and back to this exact address.
      onError: (error) => {
        if (error instanceof ApiProblem && isSignedOut(error.reply)) {
          const here = `${window.location.pathname}${window.location.search}`;
          window.location.replace(signInUrl(here));
        }
      },
    }),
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
