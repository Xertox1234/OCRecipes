import type { Express, Response } from "express";
import { z } from "zod";
import { storage } from "../storage";
import { requireAuth, type AuthenticatedRequest } from "../middleware/auth";
import { sendError } from "../lib/api-errors";
import { ErrorCode } from "@shared/constants/error-codes";
import { MAX_GROCERY_LIST_ITEMS } from "@shared/constants/grocery";
import { crudRateLimit } from "./_rate-limiters";
import { nullableNumericStringField } from "./_schemas";
import {
  formatZodError,
  handleRouteError,
  parsePositiveIntParam,
} from "./_helpers";

/**
 * Removing items from a grocery list (smarter grocery list, slice 2):
 * swipe-to-remove, the ⋯ menu's clear, and the Undo that puts removed rows
 * back. Each removal answers with the removed rows whole; Undo sends them
 * back to `…/items/restore`.
 */

const clearSchema = z.object({ which: z.enum(["checked", "all"]) });

/** A removed row as the phone holds it, bounded like the add route. */
const restoredItemSchema = z.object({
  id: z.number().int().positive(),
  name: z.string().min(1).max(200),
  quantity: nullableNumericStringField,
  unit: z.string().max(50).nullable(),
  category: z.string().max(50).nullable(),
  isChecked: z.boolean().nullable(),
  isManual: z.boolean().nullable(),
  addedToPantry: z.boolean().nullable(),
  checkedAt: z.coerce.date().nullable(),
});

const restoreSchema = z.object({
  items: z.array(restoredItemSchema).min(1).max(MAX_GROCERY_LIST_ITEMS),
});

/** Parse the list id and answer 404 unless the list is the user's. */
async function ownedListId(
  req: AuthenticatedRequest,
  res: Response,
): Promise<number | null> {
  const listId = parsePositiveIntParam(req.params.id);
  if (!listId) {
    sendError(res, 400, "Invalid list ID", ErrorCode.VALIDATION_ERROR);
    return null;
  }
  if (!(await storage.verifyGroceryListOwnership(listId, req.userId))) {
    sendError(res, 404, "Grocery list not found", ErrorCode.NOT_FOUND);
    return null;
  }
  return listId;
}

export function register(app: Express): void {
  // DELETE /api/meal-plan/grocery-lists/:id/items/:itemId — Swipe-to-remove
  app.delete(
    "/api/meal-plan/grocery-lists/:id/items/:itemId",
    requireAuth,
    crudRateLimit,
    async (req: AuthenticatedRequest, res: Response): Promise<void> => {
      try {
        const itemId = parsePositiveIntParam(req.params.itemId);
        if (!itemId) {
          sendError(res, 400, "Invalid ID", ErrorCode.VALIDATION_ERROR);
          return;
        }
        const listId = await ownedListId(req, res);
        if (!listId) return;

        const removed = await storage.removeGroceryListItemForUser(
          itemId,
          listId,
          req.userId,
        );
        if (!removed) {
          sendError(res, 404, "Item not found", ErrorCode.NOT_FOUND);
          return;
        }
        res.json(removed);
      } catch (error) {
        handleRouteError(res, error, "remove grocery item");
      }
    },
  );

  // POST /api/meal-plan/grocery-lists/:id/items/clear — Clear ticked / all
  app.post(
    "/api/meal-plan/grocery-lists/:id/items/clear",
    requireAuth,
    crudRateLimit,
    async (req: AuthenticatedRequest, res: Response): Promise<void> => {
      try {
        const parsed = clearSchema.safeParse(req.body);
        if (!parsed.success) {
          sendError(
            res,
            400,
            formatZodError(parsed.error),
            ErrorCode.VALIDATION_ERROR,
          );
          return;
        }
        const listId = await ownedListId(req, res);
        if (!listId) return;

        const items = await storage.clearGroceryListItemsForUser(
          listId,
          req.userId,
          parsed.data.which,
        );
        res.json({ items });
      } catch (error) {
        handleRouteError(res, error, "clear grocery list");
      }
    },
  );

  // POST /api/meal-plan/grocery-lists/:id/items/restore — Undo a removal
  app.post(
    "/api/meal-plan/grocery-lists/:id/items/restore",
    requireAuth,
    crudRateLimit,
    async (req: AuthenticatedRequest, res: Response): Promise<void> => {
      try {
        const parsed = restoreSchema.safeParse(req.body);
        if (!parsed.success) {
          sendError(
            res,
            400,
            formatZodError(parsed.error),
            ErrorCode.VALIDATION_ERROR,
          );
          return;
        }
        const listId = await ownedListId(req, res);
        if (!listId) return;

        const { restored, skipped } =
          await storage.restoreGroceryListItemsForUser(
            listId,
            req.userId,
            parsed.data.items,
          );
        res.json({ items: restored, skipped });
      } catch (error) {
        handleRouteError(res, error, "restore grocery items");
      }
    },
  );
}
