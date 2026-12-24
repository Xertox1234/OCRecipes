import type { Express, Response } from "express";
import { rejectOverlapping } from "../lib/in-flight";
import { z } from "zod";
import { storage } from "../storage";
import { requireAuth, type AuthenticatedRequest } from "../middleware/auth";
import { sendError } from "../lib/api-errors";
import { ErrorCode } from "@shared/constants/error-codes";
import {
  MAX_GROCERY_AMOUNT,
  MAX_GROCERY_LIST_ITEMS,
} from "@shared/constants/grocery";
import {
  categorizeIngredient,
  isGroceryCategory,
} from "@shared/lib/grocery-categories";
import { groceryTotalAsString } from "@shared/lib/grocery-amount";
import { TIER_FEATURES, applyStreakUnlocks } from "@shared/types/premium";
import { resolveVerificationStreak } from "../services/verification-streak-cache";
import { isValidCalendarDate } from "../utils/date-validation";
import {
  generateGroceryItems,
  flagAllergenicGroceryItems,
} from "../services/grocery-generation";
import { getFamilyContext } from "../services/family-context";
import { deductPantryFromGrocery } from "../services/pantry-deduction";
import { parseUserAllergies } from "@shared/constants/allergens";
import { markDynamicKeyFields } from "../lib/dynamic-key-fields";
import {
  crudRateLimit,
  mealPlanRateLimit,
  pantryRateLimit,
} from "./_rate-limiters";
import { nullableNumericStringField } from "./_schemas";
import {
  checkPremiumFeature,
  formatZodError,
  handleRouteError,
  parsePositiveIntParam,
  parseQueryInt,
} from "./_helpers";

const generateGroceryListSchema = z.object({
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  title: z.string().min(1).max(200).optional(),
  deductPantry: z.boolean().optional(),
  /** Leave out planned meals already logged. */
  skipEaten: z.boolean().default(false),
});

/** Packs of a measured size ("2 × 500 g" is 2). */
const countField = z.number().int().min(1).max(MAX_GROCERY_AMOUNT);

/**
 * Either the tick and pantry flags (the tick's offline replay sends these),
 * or a whole amount from − / + or the Amount ▾ picker, never both: each is
 * its own write. The amount is absolute, so a retried request can't
 * double-apply. `remember` (the picker only) saves it as the user's default.
 */
const groceryItemFlagsSchema = z
  .object({
    isChecked: z.boolean().optional(),
    addedToPantry: z.boolean().optional(),
  })
  // Kept so the refine below can see the amount's fields (z.object strips
  // unknown keys first). The route reads only the two flags.
  .passthrough()
  // Not .strict(): other unknown fields stay tolerated, as before. Only the
  // amount's own fields are refused here, so an amount sent with the tick is
  // a 400 rather than a tick that silently drops the amount.
  .refine(
    (data) => !["quantity", "unit", "count", "remember"].some((k) => k in data),
    { message: "Send an amount or the item's flags, not both" },
  )
  .refine(
    (data) => data.isChecked !== undefined || data.addedToPantry !== undefined,
    {
      message: "At least one of isChecked or addedToPantry must be provided",
    },
  );

const groceryItemAmountSchema = z
  .object({
    // The column keeps 2 decimals: anything smaller would be stored as 0.
    quantity: z.number().min(0.01).max(MAX_GROCERY_AMOUNT),
    unit: z.string().trim().max(50).nullable(),
    count: countField,
    remember: z.boolean().optional(),
  })
  .strict();

const groceryItemUpdateSchema = z.union([
  groceryItemAmountSchema,
  groceryItemFlagsSchema,
]);

const addManualGroceryItemSchema = z.object({
  name: z.string().min(1).max(200),
  quantity: nullableNumericStringField.refine(
    (q) => q == null || parseFloat(q) <= MAX_GROCERY_AMOUNT,
    { message: `Quantity must be at most ${MAX_GROCERY_AMOUNT}` },
  ),
  unit: z.string().max(50).optional().nullable(),
  category: z.string().max(50).optional(),
  count: countField.optional(),
  /**
   * Typed (and, from the voice slice, spoken) adds send true: re-adding an
   * item already on the list then bumps it rather than adding a line, and a
   * remembered amount fills in. Every other caller keeps its own line (owner
   * ruling D, 2026-11-22), older app versions included.
   */
  bump: z.boolean().optional(),
});

export function register(app: Express): void {
  // POST /api/meal-plan/grocery-lists — Generate grocery list from date range
  app.post(
    "/api/meal-plan/grocery-lists",
    requireAuth,
    mealPlanRateLimit,
    // A double tap would create the list twice.
    rejectOverlapping((req) => `grocery-list-create:${req.userId}`),
    async (req: AuthenticatedRequest, res: Response): Promise<void> => {
      try {
        const parsed = generateGroceryListSchema.safeParse(req.body);
        if (!parsed.success) {
          sendError(
            res,
            400,
            formatZodError(parsed.error),
            ErrorCode.VALIDATION_ERROR,
          );
          return;
        }

        if (
          !isValidCalendarDate(parsed.data.startDate) ||
          !isValidCalendarDate(parsed.data.endDate)
        ) {
          sendError(
            res,
            400,
            "Invalid date format",
            ErrorCode.VALIDATION_ERROR,
          );
          return;
        }

        if (parsed.data.startDate > parsed.data.endDate) {
          sendError(
            res,
            400,
            "Start date must be before end date",
            ErrorCode.VALIDATION_ERROR,
          );
          return;
        }

        // Enforce date range limit based on subscription tier. A verification
        // streak can unlock extendedPlanRange for free-tier users, so the
        // feature set is resolved through applyStreakUnlocks. Tier resolution
        // (including expired-premium downgrade) goes through the canonical
        // `getEffectiveTierForUser` helper.
        const [effectiveTier, streak] = await Promise.all([
          storage.getEffectiveTierForUser(req.userId),
          resolveVerificationStreak(req.userId),
        ]);
        const features = applyStreakUnlocks(
          TIER_FEATURES[effectiveTier],
          streak,
        );
        const maxDays = features.extendedPlanRange ? 90 : 7;
        const start = new Date(parsed.data.startDate);
        const end = new Date(parsed.data.endDate);
        const daysDiff = Math.ceil(
          (end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24),
        );
        if (daysDiff > maxDays) {
          sendError(
            res,
            403,
            `Date range limited to ${maxDays} days on ${effectiveTier} plan`,
            ErrorCode.DATE_RANGE_LIMIT,
          );
          return;
        }

        // Fetch ingredients from planned meals; shared meals cover everyone
        // eating when family planning is active.
        const family = await getFamilyContext(req.userId, features);
        const ingredients = await storage.getMealPlanIngredientsForDateRange(
          req.userId,
          parsed.data.startDate,
          parsed.data.endDate,
          { active: family.active, profileCount: family.profileCount },
          { skipEaten: parsed.data.skipEaten },
        );

        // Aggregate
        let aggregated = generateGroceryItems(ingredients);

        // Optionally deduct pantry items (premium feature)
        if (parsed.data.deductPantry) {
          if (TIER_FEATURES[effectiveTier].pantryTracking) {
            const userPantry = await storage.getPantryItems(req.userId);
            aggregated = deductPantryFromGrocery(aggregated, userPantry);
          }
        }

        // Refused rather than cut short: a list missing some of the range's
        // ingredients would look complete.
        if (aggregated.length > MAX_GROCERY_LIST_ITEMS) {
          sendError(
            res,
            400,
            `These days need more than ${MAX_GROCERY_LIST_ITEMS} items. Choose fewer days.`,
            ErrorCode.LIMIT_REACHED,
          );
          return;
        }

        // Default title
        const title =
          parsed.data.title ||
          `Grocery List ${parsed.data.startDate} to ${parsed.data.endDate}`;

        // dateRangeStart/dateRangeEnd here are an intentionally different
        // basis from server/storage/batch.ts's auto-created list: they are
        // the client-supplied startDate/endDate strings, already validated as
        // yyyy-mm-dd by isValidCalendarDate above, passed through verbatim —
        // no server-clock derivation of THESE TWO COLUMN VALUES happens on
        // this path (the `new Date(...)` calls above are for the day-count
        // limit check only and never feed these columns), so there is no
        // UTC-vs-local basis to unify (see
        // docs/solutions/logic-errors/two-writers-of-one-date-column-must-share-a-normalisation-basis-2026-08-31.md).
        // Check count + create list + insert items in one transaction, under a
        // per-user advisory lock (see createGroceryListWithLimitCheck)
        const result = await storage.createGroceryListWithLimitCheck(
          {
            userId: req.userId,
            title,
            dateRangeStart: parsed.data.startDate,
            dateRangeEnd: parsed.data.endDate,
          },
          aggregated.map((agg) => ({
            name: agg.name,
            quantity: agg.quantity?.toString() || null,
            unit: agg.unit,
            category: agg.category,
          })),
          50,
        );

        if (!result) {
          sendError(
            res,
            400,
            "Maximum of 50 grocery lists reached",
            ErrorCode.GROCERY_LISTS_FULL,
          );
          return;
        }

        res.status(201).json({ ...result.list, items: result.items });
      } catch (error) {
        handleRouteError(res, error, "generate grocery list");
      }
    },
  );

  // GET /api/meal-plan/grocery-lists — List user's grocery lists
  app.get(
    "/api/meal-plan/grocery-lists",
    requireAuth,
    crudRateLimit,
    async (req: AuthenticatedRequest, res: Response): Promise<void> => {
      try {
        const limit = parseQueryInt(req.query.limit, { default: 50, max: 100 });
        const lists = await storage.getGroceryLists(req.userId, limit);
        res.json(lists);
      } catch (error) {
        handleRouteError(res, error, "fetch grocery lists");
      }
    },
  );

  // GET /api/meal-plan/grocery-lists/:id — Get list with items
  app.get(
    "/api/meal-plan/grocery-lists/:id",
    requireAuth,
    crudRateLimit,
    async (req: AuthenticatedRequest, res: Response): Promise<void> => {
      try {
        const id = parsePositiveIntParam(req.params.id);
        if (!id) {
          sendError(res, 400, "Invalid list ID", ErrorCode.VALIDATION_ERROR);
          return;
        }

        // Independent reads: run together (the profile is unused on a 404).
        const [list, profile] = await Promise.all([
          storage.getGroceryListWithItems(id, req.userId),
          storage.getUserProfile(req.userId),
        ]);
        if (!list) {
          sendError(res, 404, "Grocery list not found", ErrorCode.NOT_FOUND);
          return;
        }

        // Enrich with allergen flags if user has allergies
        const userAllergies = parseUserAllergies(profile?.allergies);

        let allergenFlags: Record<
          string,
          { allergenId: string; severity: string }
        > = {};
        if (userAllergies.length > 0 && list.items) {
          const flagMap = flagAllergenicGroceryItems(
            list.items.map((i: { name: string }) => ({
              name: i.name,
              quantity: null,
              unit: null,
              category: "",
            })),
            userAllergies,
          );
          for (const [name, match] of flagMap) {
            allergenFlags[name] = {
              allergenId: match.allergenId,
              severity: match.severity,
            };
          }
        }

        // allergenFlags is keyed by grocery-item name — see
        // server/lib/dynamic-key-fields.ts for why this is marked.
        markDynamicKeyFields(res, ["allergenFlags"]);
        res.json({ ...list, allergenFlags });
      } catch (error) {
        handleRouteError(res, error, "fetch grocery list");
      }
    },
  );

  // PUT /api/meal-plan/grocery-lists/:id/items/:itemId — Toggle item checked
  app.put(
    "/api/meal-plan/grocery-lists/:id/items/:itemId",
    requireAuth,
    crudRateLimit,
    async (req: AuthenticatedRequest, res: Response): Promise<void> => {
      try {
        const listId = parsePositiveIntParam(req.params.id);
        const itemId = parsePositiveIntParam(req.params.itemId);
        if (!listId || !itemId) {
          sendError(res, 400, "Invalid ID", ErrorCode.VALIDATION_ERROR);
          return;
        }

        // IDOR: verify list belongs to user (lightweight — no item fetch)
        const ownsList = await storage.verifyGroceryListOwnership(
          listId,
          req.userId,
        );
        if (!ownsList) {
          sendError(res, 404, "Grocery list not found", ErrorCode.NOT_FOUND);
          return;
        }

        const parsed = groceryItemUpdateSchema.safeParse(req.body);
        if (!parsed.success) {
          sendError(
            res,
            400,
            formatZodError(parsed.error),
            ErrorCode.VALIDATION_ERROR,
          );
          return;
        }

        // The union has passed; an amount body is the one the amount schema
        // takes (the flags schema refuses every amount field).
        const amountBody = groceryItemAmountSchema.safeParse(req.body);
        if (amountBody.success) {
          const { remember, ...amount } = amountBody.data;
          const updated = await storage.updateGroceryListItemAmountForUser(
            itemId,
            listId,
            req.userId,
            { ...amount, unit: amount.unit || null },
            { remember: remember ?? false },
          );
          if (!updated) {
            sendError(res, 404, "Item not found", ErrorCode.NOT_FOUND);
            return;
          }
          res.json(updated);
          return;
        }

        // Not an amount, and the union passed: a flags body.
        const flags = groceryItemFlagsSchema.parse(req.body);

        // Handle isChecked toggle (and addedToPantry with it, in one write)
        if (flags.isChecked !== undefined) {
          const updated = await storage.updateGroceryListItemChecked(
            itemId,
            listId,
            flags.isChecked,
            req.userId,
            { addedToPantry: flags.addedToPantry },
          );
          if (!updated) {
            sendError(res, 404, "Item not found", ErrorCode.NOT_FOUND);
            return;
          }
          res.json(updated);
          return;
        }

        // Handle addedToPantry flag only
        if (flags.addedToPantry !== undefined) {
          const updated = await storage.updateGroceryListItemPantryFlag(
            itemId,
            listId,
            flags.addedToPantry,
            req.userId,
          );
          if (!updated) {
            sendError(res, 404, "Item not found", ErrorCode.NOT_FOUND);
            return;
          }
          res.json(updated);
          return;
        }
      } catch (error) {
        handleRouteError(res, error, "toggle grocery item");
      }
    },
  );

  // POST /api/meal-plan/grocery-lists/:id/items/:itemId/add-to-pantry — Atomic grocery->pantry
  app.post(
    "/api/meal-plan/grocery-lists/:id/items/:itemId/add-to-pantry",
    requireAuth,
    pantryRateLimit,
    async (req: AuthenticatedRequest, res: Response): Promise<void> => {
      try {
        const features = await checkPremiumFeature(
          req,
          res,
          "pantryTracking",
          "Pantry tracking",
        );
        if (!features) return;

        const listId = parsePositiveIntParam(req.params.id);
        const itemId = parsePositiveIntParam(req.params.itemId);
        if (!listId || !itemId) {
          sendError(res, 400, "Invalid ID", ErrorCode.VALIDATION_ERROR);
          return;
        }

        // IDOR: the lookup joins the list's owner, so a foreign list or item
        // is simply not found.
        const groceryItem = await storage.getGroceryListItemForUser(
          itemId,
          listId,
          req.userId,
        );
        if (!groceryItem) {
          sendError(res, 404, "Grocery item not found", ErrorCode.NOT_FOUND);
          return;
        }

        // Atomically create pantry item and flag grocery item
        const pantryItem = await storage.addGroceryItemToPantryAtomically(
          {
            userId: req.userId,
            name: groceryItem.name,
            // The whole amount: a 2 × 500 g row is 1000 g in the pantry.
            quantity: groceryTotalAsString(groceryItem),
            unit: groceryItem.unit || null,
            category: groceryItem.category || "other",
            expiresAt: null,
          },
          itemId,
          listId,
        );
        if (pantryItem === "limit_reached") {
          sendError(
            res,
            400,
            "Maximum of 500 pantry items reached",
            ErrorCode.LIMIT_REACHED,
          );
          return;
        }
        if (!pantryItem) {
          sendError(res, 409, "Already added to pantry", ErrorCode.CONFLICT);
          return;
        }

        res.status(201).json(pantryItem);
      } catch (error) {
        handleRouteError(res, error, "add grocery item to pantry");
      }
    },
  );

  // POST /api/meal-plan/grocery-lists/:id/add-ticked-to-pantry — Every ticked
  // item not there yet, in one go. A full pantry takes what fits: `left` says
  // how many did not.
  app.post(
    "/api/meal-plan/grocery-lists/:id/add-ticked-to-pantry",
    requireAuth,
    pantryRateLimit,
    async (req: AuthenticatedRequest, res: Response): Promise<void> => {
      try {
        const features = await checkPremiumFeature(
          req,
          res,
          "pantryTracking",
          "Pantry tracking",
        );
        if (!features) return;

        const listId = parsePositiveIntParam(req.params.id);
        if (!listId) {
          sendError(res, 400, "Invalid list ID", ErrorCode.VALIDATION_ERROR);
          return;
        }

        const result = await storage.addTickedGroceryItemsToPantry(
          listId,
          req.userId,
        );
        if (!result) {
          sendError(res, 404, "Grocery list not found", ErrorCode.NOT_FOUND);
          return;
        }
        res.json(result);
      } catch (error) {
        handleRouteError(res, error, "add ticked grocery items to pantry");
      }
    },
  );

  // POST /api/meal-plan/grocery-lists/:id/items — Add manual item
  app.post(
    "/api/meal-plan/grocery-lists/:id/items",
    requireAuth,
    crudRateLimit,
    async (req: AuthenticatedRequest, res: Response): Promise<void> => {
      try {
        const listId = parsePositiveIntParam(req.params.id);
        if (!listId) {
          sendError(res, 400, "Invalid list ID", ErrorCode.VALIDATION_ERROR);
          return;
        }

        // IDOR: verify list belongs to user (lightweight — no item fetch)
        const ownsList = await storage.verifyGroceryListOwnership(
          listId,
          req.userId,
        );
        if (!ownsList) {
          sendError(res, 404, "Grocery list not found", ErrorCode.NOT_FOUND);
          return;
        }

        const parsed = addManualGroceryItemSchema.safeParse(req.body);
        if (!parsed.success) {
          sendError(
            res,
            400,
            formatZodError(parsed.error),
            ErrorCode.VALIDATION_ERROR,
          );
          return;
        }

        const { name, quantity, unit, count, bump } = parsed.data;
        // A manual item goes under its aisle. A client may name one; any
        // other value (older app versions send "food") is guessed here.
        const category = isGroceryCategory(parsed.data.category)
          ? parsed.data.category
          : categorizeIngredient(name);
        const listFull = () =>
          sendError(
            res,
            400,
            `This list is full (${MAX_GROCERY_LIST_ITEMS} items)`,
            ErrorCode.LIMIT_REACHED,
          );

        if (bump) {
          const result = await storage.addGroceryItemWithBump(
            listId,
            req.userId,
            {
              name,
              quantity: quantity == null ? null : parseFloat(quantity),
              unit: unit || null,
              count: count ?? 1,
              category,
            },
          );
          if (result.kind === "full") {
            listFull();
            return;
          }
          res.status(result.kind === "bumped" ? 200 : 201).json({
            ...result.item,
            bumped: result.kind === "bumped",
            usedDefault: result.usedDefault,
          });
          return;
        }

        const {
          created: [item],
        } = await storage.insertGroceryListItemsUnderCap(listId, req.userId, [
          {
            name,
            quantity,
            unit: unit || null,
            category,
            isManual: true,
            ...(count !== undefined && { count }),
          },
        ]);
        if (!item) {
          listFull();
          return;
        }

        res.status(201).json(item);
      } catch (error) {
        handleRouteError(res, error, "add grocery item");
      }
    },
  );

  // DELETE /api/meal-plan/grocery-lists/:id — Delete grocery list
  app.delete(
    "/api/meal-plan/grocery-lists/:id",
    requireAuth,
    crudRateLimit,
    async (req: AuthenticatedRequest, res: Response): Promise<void> => {
      try {
        const id = parsePositiveIntParam(req.params.id);
        if (!id) {
          sendError(res, 400, "Invalid list ID", ErrorCode.VALIDATION_ERROR);
          return;
        }

        const deleted = await storage.deleteGroceryList(id, req.userId);
        if (!deleted) {
          sendError(res, 404, "Grocery list not found", ErrorCode.NOT_FOUND);
          return;
        }

        res.status(204).send();
      } catch (error) {
        handleRouteError(res, error, "delete grocery list");
      }
    },
  );
}
