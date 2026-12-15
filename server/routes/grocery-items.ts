import type { Express, Request, Response } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { storage } from "../storage";
import { requireAuth, type AuthenticatedRequest } from "../middleware/auth";
import { sendError } from "../lib/api-errors";
import { ErrorCode } from "@shared/constants/error-codes";
import {
  MAX_GROCERY_AMOUNT,
  MAX_GROCERY_LIST_ITEMS,
} from "@shared/constants/grocery";
import { isGroceryCategory } from "@shared/lib/grocery-categories";
import {
  groceryUndoReceiptMatches,
  signGroceryUndoReceipt,
} from "../lib/grocery-undo-receipt";
import { ipKeyGenerator, resolveRateLimitMax } from "./_rate-limiters";
import { nullableNumericStringField } from "./_schemas";
import {
  formatZodError,
  handleRouteError,
  parsePositiveIntParam,
} from "./_helpers";

/**
 * Removing items from a grocery list (smarter grocery list, slice 2):
 * swipe-to-remove, the ⋯ menu's clear, and the Undo that puts removed rows
 * back. Each removal answers `{ items, receipt }`: the removed rows whole and
 * a signed receipt for their ids. Undo sends both back to `…/items/restore`,
 * which takes only the ids the receipt covers, so nobody can claim ids
 * another user freed.
 */

/*
 * The limiter is a direct rateLimit() call ahead of requireAuth on each
 * route, so CodeQL's js/missing-rate-limiting can see it (it can't trace the
 * _rate-limiters factory, and it wants the limiter before authorization).
 * Owner's choice (2026-12-15) over dismissing the alerts: the cost is that
 * requests are counted per IP address, not per user, since req.userId isn't
 * set yet. Same budget as crudRateLimit.
 */
const groceryItemLimit = {
  windowMs: 60 * 1000,
  max: resolveRateLimitMax(30, process.env),
  message: {
    error: "Too many requests. Please wait.",
    code: ErrorCode.RATE_LIMITED,
  },
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req: Request) => ipKeyGenerator(req),
};

const clearSchema = z.object({ which: z.enum(["checked", "all"]) });

/** A removed row as the phone holds it, bounded like the add route. */
const restoredItemSchema = z.object({
  id: z.number().int().positive(),
  name: z.string().min(1).max(200),
  quantity: nullableNumericStringField,
  unit: z.string().max(50).nullable(),
  // Packs of a measured size. A row held by an app from before the amounts
  // slice has none, and its count was 1.
  count: z.number().int().min(1).max(MAX_GROCERY_AMOUNT).default(1),
  category: z.string().max(50).nullable(),
  isChecked: z.boolean().nullable(),
  isManual: z.boolean().nullable(),
  addedToPantry: z.boolean().nullable(),
  checkedAt: z.coerce.date().nullable(),
});

const restoreSchema = z.object({
  items: z.array(restoredItemSchema).min(1).max(MAX_GROCERY_LIST_ITEMS),
  receipt: z.string().length(64),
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
    rateLimit(groceryItemLimit),
    requireAuth,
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
        res.json({
          items: [removed],
          receipt: signGroceryUndoReceipt(req.userId, listId, [removed.id]),
        });
      } catch (error) {
        handleRouteError(res, error, "remove grocery item");
      }
    },
  );

  // POST /api/meal-plan/grocery-lists/:id/items/clear — Clear ticked / all
  app.post(
    "/api/meal-plan/grocery-lists/:id/items/clear",
    rateLimit(groceryItemLimit),
    requireAuth,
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
        res.json({
          items,
          receipt: signGroceryUndoReceipt(
            req.userId,
            listId,
            items.map((i) => i.id),
          ),
        });
      } catch (error) {
        handleRouteError(res, error, "clear grocery list");
      }
    },
  );

  // POST /api/meal-plan/grocery-lists/:id/items/restore — Undo a removal
  app.post(
    "/api/meal-plan/grocery-lists/:id/items/restore",
    rateLimit(groceryItemLimit),
    requireAuth,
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
        const { receipt } = parsed.data;
        // The rows come from the phone: a category the app doesn't know is
        // filed under "other", as the add route does.
        const items = parsed.data.items.map((item) => ({
          ...item,
          category:
            item.category && !isGroceryCategory(item.category)
              ? "other"
              : item.category,
        }));
        if (
          !groceryUndoReceiptMatches(
            receipt,
            req.userId,
            listId,
            items.map((i) => i.id),
          )
        ) {
          sendError(
            res,
            403,
            "These items can't be put back",
            ErrorCode.UNDO_EXPIRED,
          );
          return;
        }

        const { restored, skipped } =
          await storage.restoreGroceryListItemsForUser(
            listId,
            req.userId,
            items,
          );
        res.json({ items: restored, skipped });
      } catch (error) {
        handleRouteError(res, error, "restore grocery items");
      }
    },
  );
}
