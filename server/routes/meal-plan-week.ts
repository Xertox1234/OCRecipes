// server/routes/meal-plan-week.ts
import type { Express, Response } from "express";
import { ErrorCode } from "@shared/constants/error-codes";
import { requireAuth, type AuthenticatedRequest } from "../middleware/auth";
import { sendError } from "../lib/api-errors";
import { civilDateString } from "../lib/civil-date";
import { getFamilyContext } from "../services/family-context";
import { readWeekPlan } from "../services/week-plan";
import { weekPlanRateLimit } from "./_rate-limiters";
import {
  getPremiumFeatures,
  handleRouteError,
  parseQueryDateString,
  parseTimezone,
} from "./_helpers";

/**
 * GET /api/meal-plan/week?start=YYYY-MM-DD — seven days of planned meals from
 * `start` (today in the user's zone when left out), each with its picture and
 * whether it was eaten. For every plan: it makes no AI call. GET
 * /api/meal-plan sends whole recipes and doesn't say what was eaten.
 */
export function register(app: Express): void {
  app.get(
    "/api/meal-plan/week",
    requireAuth,
    weekPlanRateLimit,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const asked = parseQueryDateString(req.query.start);
        if (req.query.start !== undefined && asked === undefined) {
          sendError(
            res,
            400,
            "start must be a valid yyyy-mm-dd calendar date",
            ErrorCode.VALIDATION_ERROR,
          );
          return;
        }
        const start =
          asked ??
          civilDateString(new Date(), parseTimezone(req.headers["x-timezone"]));
        const features = await getPremiumFeatures(req);
        // As on the Plan screen: one family member's meals only while family
        // planning is on.
        const family = await getFamilyContext(req.userId, features);
        res.json(
          await readWeekPlan(req.userId, start, {
            includeProfileMeals: family.active,
          }),
        );
      } catch (error) {
        handleRouteError(res, error, "fetch week plan");
      }
    },
  );
}
