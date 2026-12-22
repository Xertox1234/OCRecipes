import { GOALS_QUERY_KEY } from "@/hooks/useCalorieGoal";
import type { QueryKey } from "@tanstack/react-query";
import {
  DAY_LOG_KEY,
  QUERY_KEYS,
  RECIPE_SEARCH_KEYS,
  familyProfilesKey,
} from "@/lib/query-keys";
import type { WriteCardKind } from "@shared/schemas/coach-write-cards";
import type { CoachBlock } from "@shared/schemas/coach-blocks";
import { filterValidBlocks } from "@/components/coach/coach-chat-utils";

const GROCERY_LISTS = ["/api/meal-plan/grocery-lists"] as const;

/**
 * The queries the rest of the app reads a Coach write card's data from, per
 * card kind: a save or an undo in the chat invalidates them so the Plan tab,
 * grocery lists, pantry and the day's totals show the change without a manual
 * refresh. Each key is a prefix: `["/api/meal-plan"]` matches every dated plan
 * query, and not `["/api/meal-plan/recipes"]`, whose first element differs.
 */
export function writeCardRefreshKeys(
  kind: WriteCardKind | undefined,
): readonly QueryKey[] {
  switch (kind) {
    case "food":
      return [
        QUERY_KEYS.scannedItems,
        QUERY_KEYS.dailySummary,
        QUERY_KEYS.dailyBudget,
      ];
    case "grocery":
      return [GROCERY_LISTS];
    case "plan":
      // A plan card can also copy a community recipe into the user's own,
      // changes the day's planned calories, and can add its meals' shopping
      // to a list.
      return [
        ["/api/meal-plan"],
        ["/api/meal-plan/recipes"],
        ["/api/recipes/browse"],
        RECIPE_SEARCH_KEYS.all,
        QUERY_KEYS.dailyBudget,
        GROCERY_LISTS,
        DAY_LOG_KEY,
      ];
    case "pantry":
      return [
        ["/api/pantry"],
        ["/api/pantry/expiring"],
        RECIPE_SEARCH_KEYS.pantry,
      ];
    case "goals":
      // The same three GoalSetupScreen refreshes after its own save.
      return [GOALS_QUERY_KEY, QUERY_KEYS.dailySummary, QUERY_KEYS.dailyBudget];
    case "allergy":
      return [QUERY_KEYS.dietaryProfile, RECIPE_SEARCH_KEYS.safeForMe];
    case "reminders":
      // The Coach Reminders screen reads the mutes from the dietary profile.
      return [QUERY_KEYS.dietaryProfile];
    case "family":
      // Undo deletes the person, and their own planned meals with them.
      return [familyProfilesKey(), ["/api/meal-plan"], DAY_LOG_KEY];
    default:
      return [];
  }
}

/**
 * Coach roadmap T2: a reply's blocks can carry a food log the Coach already
 * applied (no Save tap ran its refresh). The queries to refresh when such a
 * reply arrives; none otherwise.
 */
export function arrivedSavedRefreshKeys(
  blocks: readonly CoachBlock[],
): readonly QueryKey[] {
  const logged = blocks.some(
    (b) => b.type === "write_card" && b.loggedAtOnce && b.status === "saved",
  );
  return logged ? writeCardRefreshKeys("food") : [];
}

/**
 * The same refresh for a turn whose stream failed: the server may have logged
 * the food (and saved the reply) before the stream died, so the reply shows up
 * only in the re-read thread. `after` is the newest reply id before the turn;
 * only a newer reply, still the newest row, counts.
 */
export function refetchedSavedRefreshKeys(
  messages: readonly { id: number; role: string; metadata: unknown }[],
  after: number | null,
): readonly QueryKey[] {
  const last = messages[messages.length - 1];
  if (!last || last.role !== "assistant") return [];
  if (after !== null && last.id <= after) return [];
  const raw = (last.metadata as { blocks?: unknown } | null)?.blocks;
  if (!Array.isArray(raw)) return [];
  return arrivedSavedRefreshKeys(filterValidBlocks(raw));
}

/**
 * What a screen reader should hear for a food log the Coach applied at once:
 * the card mounts already saved, so no Save tap announces its receipt. Null
 * when the reply carries none.
 */
export function loggedAtOnceReceipt(
  blocks: readonly CoachBlock[],
): string | null {
  for (const b of blocks) {
    if (b.type === "write_card" && b.loggedAtOnce && b.status === "saved") {
      const receipt = (b.receipt ?? "Logged").replace(/^✓\s*/, "");
      return `${receipt}. Undo is on the card.`;
    }
  }
  return null;
}
