/**
 * Hard cap on items (bought or not) on one grocery list, enforced on every
 * insert path by `insertGroceryListItemsUnderCap`. A real week's shop is well
 * under 100 lines; 500 leaves room for a 90-day generated list while bounding
 * every read of a whole list (security audit 2026-11-18, C2).
 */
export const MAX_GROCERY_LIST_ITEMS = 500;

/** The most items a saved grocery list card holds (Coach v2 Phase 4). */
export const GROCERY_CARD_MAX_ITEMS = 20;

/**
 * Highest amount (quantity or count) a grocery row takes: the routes refuse
 * more, and a re-add bump stops growing a row here (smarter grocery list,
 * slice 3).
 */
export const MAX_GROCERY_AMOUNT = 9999;

/**
 * Most remembered amounts (`user_grocery_defaults` rows) one user keeps.
 * Saving one past it drops the least recently updated; the save is never
 * refused.
 */
export const MAX_REMEMBERED_GROCERY_AMOUNTS = 500;
