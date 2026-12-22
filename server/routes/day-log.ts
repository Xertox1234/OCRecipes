// server/routes/day-log.ts
import type { Express, Response } from "express";
import { ErrorCode } from "@shared/constants/error-codes";
import { requireAuth, type AuthenticatedRequest } from "../middleware/auth";
import { sendError } from "../lib/api-errors";
import { civilDateString } from "../lib/civil-date";
import { readDayLog } from "../services/day-log";
import { dayLogRateLimit } from "./_rate-limiters";
import {
  handleRouteError,
  parseQueryDateString,
  parseTimezone,
} from "./_helpers";

/**
 * GET /api/daily-log?date=YYYY-MM-DD — the meals logged on `date` (today in
 * the user's zone when left out), by name, oldest first, and the meals planned
 * for it but not eaten. The Coach's day log card re-reads its day with this;
 * /api/daily-summary has only the day's totals.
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
        res.json(await readDayLog(req.userId, date, tz));
      } catch (error) {
        handleRouteError(res, error, "fetch day log");
      }
    },
  );
}
