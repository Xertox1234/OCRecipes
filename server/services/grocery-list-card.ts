// server/services/grocery-list-card.ts
/**
 * The grocery list card (Coach v2 Phase 4). The model names a list by the id
 * get_grocery_lists gave it, or none for the newest, and never its items; this
 * reads them for the user.
 */
import { GROCERY_CARD_MAX_ITEMS } from "@shared/constants/grocery";
import type { GroceryListBlock } from "@shared/schemas/coach-blocks";
import { cutText } from "../lib/cut-text";
import { storage } from "../storage";
import type { GroceryListRequest } from "./day-progress-request";

/** The longest title or name, and unit, a saved card keeps. */
const CARD_TEXT_MAX = 200;
const CARD_UNIT_MAX = 50;

/**
 * The card for one list, its text cut to what a card may hold, since a stored
 * card that doesn't parse is lost whole. Throws when there is no such list
 * (not this user's, deleted, or no lists at all), so no card is shown.
 */
export async function buildGroceryListBlock(
  { listId }: GroceryListRequest,
  userId: string,
): Promise<GroceryListBlock> {
  const [list] = await storage.getGroceryListsWithOpenItems(userId, {
    listId,
    limit: 1,
    itemsPerList: GROCERY_CARD_MAX_ITEMS,
  });
  if (!list) {
    throw new Error(
      listId === undefined
        ? "the user has no grocery lists"
        : `list ${listId} is not one of this user's lists`,
    );
  }
  return {
    type: "grocery_list",
    listId: list.id,
    snapshot: {
      title: cutText(list.title, CARD_TEXT_MAX),
      openCount: list.openCount,
      boughtCount: list.boughtCount,
      items: list.items.map(({ id, name, quantity, unit, count }) => ({
        id,
        name: cutText(name, CARD_TEXT_MAX),
        // The database sends decimals as strings.
        quantity: quantity === null ? null : Number(quantity),
        unit: unit && cutText(unit, CARD_UNIT_MAX),
        count,
      })),
    },
  };
}
