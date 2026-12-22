// server/routes/day-log.ts
import type { Express, Response } from "express";
import type { DayLogResponse } from "@shared/schemas/day-log";
import { ErrorCode } from "@shared/constants/error-codes";
import { requireAuth, type AuthenticatedRequest } from "../middleware/auth";
import { sendError } from "../lib/api-errors";
import { civilDateString, civilDateToInstant } from "../lib/civil-date";
import { storage } from "../storage";
import { dayLogRateLimit } from "./_rate-limiters";
import {
  handleRouteError,
  parseQueryDateString,
  parseTimezone,
} from "./_helpers";

/** A nutrient as a number: the database's sums can arrive as strings. */
const amount = (value: number | null) =>
  value === null ? null : Number(value);

/**
 * GET /api/daily-log?date=YYYY-MM-DD — the meals logged on `date` (today in
 * the user's zone when left out), by name, oldest first. The Coach's day log
 * card lists them; /api/daily-summary has only the day's totals.
 */
export function register(app: Express): void {
  app.get(
    "/api/daily-log",
    requireAuth,
    dayLogRateLimit,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const tz = parseTimezone(req.headers["x-timezone"]);
        const asked = parseQueryDateString(req.query.date);
        if (req.query.date !== undefined && asked === undefined) {
          sendError(
            res,
            400,
            "date must be a valid yyyy-mm-dd calendar date",
            ErrorCode.VALIDATION_ERROR,
          );
          return;
        }
        const date = asked ?? civilDateString(new Date(), tz);
        const logs = await storage.getDailyLogItems(
          req.userId,
          civilDateToInstant(date, tz),
          tz,
        );
        const body: DayLogResponse = {
          date,
          items: logs.map((log) => ({
            id: log.id,
            mealPlanItemId: log.mealPlanItemId,
            name: log.name,
            mealType: log.mealType,
            servings: log.servings === null ? 1 : Number(log.servings),
            calories: amount(log.calories),
            protein: amount(log.protein),
            carbs: amount(log.carbs),
            fat: amount(log.fat),
            loggedAt: log.loggedAt.toISOString(),
          })),
        };
        res.json(body);
      } catch (error) {
        handleRouteError(res, error, "fetch day log");
      }
    },
  );
}
