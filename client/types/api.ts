/**
 * Shared API response types for the OCRecipes client.
 * These types represent the JSON responses from the server API.
 *
 * Note: Dates come as ISO strings over JSON, not Date objects.
 */

/**
 * API response type for scanned items.
 * Used in history list, item detail, and dashboard views.
 */
export type ScannedItemResponse = {
  id: number;
  productName: string;
  brandName?: string | null;
  barcode?: string | null;
  servingSize?: string | null;
  calories?: string | null;
  protein?: string | null;
  carbs?: string | null;
  fat?: string | null;
  fiber?: string | null;
  sugar?: string | null;
  sodium?: string | null;
  imageUrl?: string | null;
  scannedAt: string; // ISO string
  isFavourited: boolean;
};

/**
 * Generic paginated response wrapper for list endpoints.
 */
export type PaginatedResponse<T> = {
  items: T[];
  total: number;
};

/**
 * Daily summary response from /api/daily-summary.
 * Contains aggregated nutrition totals for a specific day.
 */
export type DailySummaryResponse = {
  totalCalories: number;
  totalProtein: number;
  totalCarbs: number;
  totalFat: number;
  itemCount: number;
  plannedCalories?: number;
  plannedProtein?: number;
  plannedCarbs?: number;
  plannedFat?: number;
  plannedItemCount?: number;
  confirmedMealPlanItemIds?: number[];
};

/**
 * Goals response from GET /api/goals (server/routes/goals.ts), field for
 * field. A goal the user has not set is null.
 */
export type GoalsResponse = {
  dailyCalorieGoal: number | null;
  dailyProteinGoal: number | null;
  dailyCarbsGoal: number | null;
  dailyFatGoal: number | null;
  goalsCalculatedAt: string | null;
};

/**
 * A chat conversation from GET/POST/PATCH /api/chat/conversations. Lives here,
 * not in useChat.ts, so mutation-defaults.ts can type its pin mutation without
 * importing the hook module that imports it (an import cycle).
 */
export type ChatConversation = {
  id: number;
  userId: string;
  title: string;
  type: string; // 'coach' | 'recipe' | 'remix'
  /** A remix chat's source recipe (remixConversationMetadataSchema). */
  metadata?: unknown;
  isPinned: boolean;
  pinnedAt: string | null; // ISO string
  createdAt: string; // ISO string
  updatedAt: string; // ISO string
};
