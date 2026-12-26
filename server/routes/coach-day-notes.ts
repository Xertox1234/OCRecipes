// server/routes/coach-day-notes.ts
import type { Express, Response } from "express";
import { z } from "zod";
import { ErrorCode } from "@shared/constants/error-codes";
import { allowsLookingBack } from "@shared/lib/ai-sharing";
import type { DayNotesResponse } from "@shared/schemas/day-notes";
import { requireAuth, type AuthenticatedRequest } from "../middleware/auth";
import { sendError } from "../lib/api-errors";
import { parseTimezone } from "../lib/civil-date";
import { storage } from "../storage";
import { crudRateLimit } from "./_rate-limiters";
import { formatZodError, handleRouteError } from "./_helpers";

const PATH = "/api/coach/day-notes";
const switchBody = z.object({ enabled: z.boolean() }).strict();
const dayParam = z.iso.date();

/**
 * "Past days" on "What Coach knows": the Coach's notes about days chatted
 * (Coach v2 Phase 5). Every plan can read and delete them, also after Pro has
 * ended or a permission was taken back. No AI call.
 */
export function register(app: Express): void {
  app.get(
    PATH,
    requireAuth,
    crudRateLimit,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const [saved, paused, ai] = await Promise.all([
          storage.getDayNotes(req.userId),
          storage.areCoachNotesPaused(req.userId),
          storage.getAiSharingStatus(req.userId),
        ]);
        const isAiAllowed = !!ai && allowsLookingBack(ai);
        res.json({
          ...saved,
          waitingFor: paused ? "health" : isAiAllowed ? null : "ai",
        } satisfies DayNotesResponse);
      } catch (error) {
        handleRouteError(res, error, "list day notes");
      }
    },
  );

  app.put(
    PATH,
    requireAuth,
    crudRateLimit,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const parsed = switchBody.safeParse(req.body);
        if (!parsed.success) {
          return sendError(
            res,
            400,
            formatZodError(parsed.error),
            ErrorCode.VALIDATION_ERROR,
          );
        }
        const isSet = await storage.setDayNotesEnabled(
          req.userId,
          parsed.data.enabled,
          { tz: parseTimezone(req.headers["x-timezone"]), now: new Date() },
        );
        if (!isSet) {
          return sendError(res, 404, "Profile not found", ErrorCode.NOT_FOUND);
        }
        res.status(204).end();
      } catch (error) {
        handleRouteError(res, error, "switch day notes");
      }
    },
  );

  // "Forget all of these days".
  app.delete(
    PATH,
    requireAuth,
    crudRateLimit,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        await storage.forgetDayNotes(req.userId);
        res.status(204).end();
      } catch (error) {
        handleRouteError(res, error, "forget all day notes");
      }
    },
  );

  app.delete(
    `${PATH}/:day`,
    requireAuth,
    crudRateLimit,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const day = dayParam.safeParse(req.params.day);
        if (!day.success) {
          return sendError(res, 400, "Invalid day", ErrorCode.VALIDATION_ERROR);
        }
        if (!(await storage.forgetDayNote(req.userId, day.data))) {
          return sendError(res, 404, "Note not found", ErrorCode.NOT_FOUND);
        }
        res.status(204).end();
      } catch (error) {
        handleRouteError(res, error, "forget a day note");
      }
    },
  );
}
