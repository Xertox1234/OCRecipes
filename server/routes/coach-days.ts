// server/routes/coach-days.ts
import type { Express, Response } from "express";
import { z } from "zod";
import { ErrorCode } from "@shared/constants/error-codes";
import type { CoachDaysResponse } from "@shared/schemas/coach-days";
import { requireAuth, type AuthenticatedRequest } from "../middleware/auth";
import { sendError } from "../lib/api-errors";
import { parseTimezone } from "../lib/civil-date";
import { storage } from "../storage";
import { chatReadRateLimit } from "./_rate-limiters";
import { formatZodError, handleRouteError } from "./_helpers";

const daysQuery = z
  .object({
    month: z.string().regex(/^20[2-9]\d-(0[1-9]|1[0-2])$/, {
      error: "must be a month as yyyy-mm",
    }),
  })
  .strict();

/**
 * GET /api/chat/days?month=YYYY-MM — the days of a month where the phone is
 * that have anything on them, counted: the Coach's calendar and the line under
 * each day (Coach v2 Phase 5). No AI and no calories, so every plan has it.
 */
export function register(app: Express): void {
  app.get(
    "/api/chat/days",
    requireAuth,
    chatReadRateLimit,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const parsed = daysQuery.safeParse(req.query);
        if (!parsed.success) {
          return sendError(
            res,
            400,
            formatZodError(parsed.error),
            ErrorCode.VALIDATION_ERROR,
          );
        }
        const days = await storage.getCoachDays(
          req.userId,
          parsed.data.month,
          parseTimezone(req.headers["x-timezone"]),
        );
        res.json({ days } satisfies CoachDaysResponse);
      } catch (error) {
        handleRouteError(res, error, "fetch coach days");
      }
    },
  );
}
