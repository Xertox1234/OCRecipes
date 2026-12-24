export const QUERY_KEYS = {
  scannedItems: ["/api/scanned-items"] as const,
  // Under the scannedItems prefix, so every scannedItems invalidation refreshes it.
  scannedItemsFavourites: ["/api/scanned-items", "favourites"] as const,
  dailySummary: ["/api/daily-summary"] as const,
  frequentItems: ["/api/scanned-items/frequent"] as const,
  // Bare prefix: matches the undated (Home) and every dated (Plan) variant.
  dailyBudget: ["/api/daily-budget"] as const,
  dietaryProfile: ["/api/user/dietary-profile"] as const,
  aiSharing: ["/api/user/ai-sharing"] as const,
  // Last known tier: persisted (24h, cleared on logout) so a relaunch that hits
  // a 429/network error on this read still restores the previous tier.
  subscriptionStatus: ["/api/subscription/status"] as const,
} as const;

/**
 * A day's meals by name (`useDayLog` adds the date). Under the dailySummary
 * prefix, so every food log's refresh reaches it, and so App.tsx persists it
 * with the scanned items and the summary. It also lists the day's planned
 * meals: refresh it wherever the meal plan changes (`isPlannedMealsQuery`).
 */
export const DAY_LOG_KEY = [...QUERY_KEYS.dailySummary, "log"] as const;

/**
 * What was done on each day, counted, in the Coach chat (useCoachDays). Refresh
 * it wherever something is saved or undone inside the chat. Not under the
 * timeline's key: a card saved there reads every page again. Not a QUERY_KEYS
 * entry: App.tsx persists every QUERY_KEYS key.
 */
export const COACH_DAYS_KEY = ["/api/chat/days"] as const;

/** Every query that shows planned meals: the plan's days and the day log. */
export function isPlannedMealsQuery(query: { queryKey: readonly unknown[] }) {
  const [first, second] = query.queryKey;
  return (
    first === "/api/meal-plan" ||
    (first === DAY_LOG_KEY[0] && second === DAY_LOG_KEY[1])
  );
}

/**
 * Prefixes of `useRecipeSearch`'s key, to invalidate after a write that changes
 * search results. TanStack matches the params object partially, so `pantry`
 * reaches every pantry search and no other. Use the narrowest one: each
 * on-screen search refetches every page it has loaded, against a 20/min limit.
 * Not QUERY_KEYS entries: App.tsx persists every QUERY_KEYS key.
 */
export const RECIPE_SEARCH_KEYS = {
  /** A recipe was added: any search may now return it. */
  all: ["/api/recipes/search"],
  /** The user's pantry changed. */
  pantry: ["/api/recipes/search", { pantry: true }],
  /** The user's allergies changed. */
  safeForMe: ["/api/recipes/search", { safeForMe: true }],
} as const;

/**
 * A community recipe's stats (tried count, triedByMe). A per-recipe key, so
 * deliberately NOT a QUERY_KEYS entry — App.tsx persists every QUERY_KEYS key.
 */
export function recipeStatsKey(recipeId: number) {
  return [`/api/recipes/${recipeId}/stats`] as const;
}

/**
 * A chat conversation's messages. One builder for every reader and writer of
 * this key (useChat's query, invalidations and cache reads, CoachChat), so a
 * hand-typed copy can't drift. Not a QUERY_KEYS entry: never persisted.
 * Accepts `null` for a disabled query with no conversation yet — the key is
 * then the same string the hand-typed template produced.
 */
export function chatMessagesKey(conversationId: number | null) {
  return [`/api/chat/conversations/${conversationId}/messages`] as const;
}

/**
 * The family profile list (other people's names, allergies and notes). One
 * builder for every reader and writer. Not a QUERY_KEYS entry: App.tsx persists
 * every QUERY_KEYS key, and this health data stays out of the on-device cache.
 */
export function familyProfilesKey() {
  return ["/api/family-profiles"] as const;
}
