import type { Express, Request, Response } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { ErrorCode } from "@shared/constants/error-codes";
import { sendError } from "../lib/api-errors";
import { requireAuth, type AuthenticatedRequest } from "../middleware/auth";
import { storage } from "../storage";
import { ipKeyGenerator, resolveRateLimitMax } from "./_rate-limiters";
import { PG_INTEGER_MAX, formatZodError, handleRouteError } from "./_helpers";

const pageQuery = z.strictObject({
  before: z.coerce.number().int().positive().max(PG_INTEGER_MAX).optional(),
});

/**
 * GET /api/user/ai-sends?before=<nextCursor> — what was sent to AI companies
 * for the signed-in user, newest first, 50 at a time. Free, and readable with
 * AI features off. Answer: `shared/schemas/ai-sends.ts`. Spec:
 * docs/superpowers/specs/2026-12-25-ai-send-log-design.md
 */
export function register(app: Express): void {
  app.get(
    "/api/user/ai-sends",
    requireAuth,
    // Inline, not a const from _rate-limiters: CodeQL's
    // js/missing-rate-limiting query cannot trace the factory.
    rateLimit({
      windowMs: 60 * 1000,
      max: resolveRateLimitMax(30, process.env),
      message: {
        error: "Too many requests. Please wait.",
        code: ErrorCode.RATE_LIMITED,
      },
      standardHeaders: true,
      legacyHeaders: false,
      keyGenerator: (req: Request) => req.userId || ipKeyGenerator(req),
    }),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const query = pageQuery.safeParse(req.query);
        if (!query.success) {
          return sendError(
            res,
            400,
            formatZodError(query.error),
            ErrorCode.VALIDATION_ERROR,
          );
        }
        const page = await storage.listAiSends(req.userId, query.data.before);
        res.json({
          // Field by field: the row also holds our own event id.
          sends: page.sends.map((send) => ({
            id: send.id,
            occasion: send.occasion,
            sent: send.sent,
            lookedUp: send.lookedUp,
            companies: send.companies,
            messageId: send.messageId,
            createdAt: send.createdAt,
          })),
          nextCursor: page.nextCursor,
        });
      } catch (error) {
        handleRouteError(res, error, "fetch what was sent to AI");
      }
    },
  );
}
