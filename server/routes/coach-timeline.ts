// server/routes/coach-timeline.ts
import type { Express, Request, Response } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { requireAuth, type AuthenticatedRequest } from "../middleware/auth";
import { sendError } from "../lib/api-errors";
import { ErrorCode } from "@shared/constants/error-codes";
import { storage } from "../storage";
import { ConversationLimitError } from "../storage/chat-errors";
import { enrichWriteCardBlocks } from "../services/write-cards/enrich";
import { parseTimezone } from "../lib/civil-date";
import { ipKeyGenerator } from "./_rate-limiters";
import { PG_INTEGER_MAX, formatZodError, handleRouteError } from "./_helpers";

const DEFAULT_PAGE = 50;
const MAX_PAGE = 100;

const timelineQuery = z
  .object({
    before: z.coerce.number().int().positive().max(PG_INTEGER_MAX).optional(),
    limit: z.coerce.number().int().min(1).max(MAX_PAGE).optional(),
  })
  .strict();

/**
 * Coach v2 one continuous chat (Phase 2). Spec:
 * docs/superpowers/specs/2026-12-16-coach-v2-phase2-home-design.md
 *
 * POST /api/chat/main — the user's main coach conversation, created on first
 * use (a write, so POST). New Coach messages go here.
 *
 * GET /api/chat/timeline?before=<messageId>&limit=<1-100> — the user's coach
 * messages across all their coach conversations, newest first, a cursor page
 * at a time. `hasMore` says an older page waits.
 */
export function register(app: Express): void {
  app.post(
    "/api/chat/main",
    requireAuth,
    // Idempotent and unpaid, and the app opens it on every Coach visit: the
    // read budget, so it never eats into sends.
    // Inline (not the chatReadRateLimit const) so CodeQL's
    // js/missing-rate-limiting query can trace it (see coach-context.ts).
    // Same as chatReadRateLimit: 60/min, user-keyed with the IP fallback.
    rateLimit({
      windowMs: 60 * 1000,
      max: 60,
      message: {
        error: "Too many chat requests. Please wait.",
        code: ErrorCode.RATE_LIMITED,
      },
      standardHeaders: true,
      legacyHeaders: false,
      keyGenerator: (req: Request) => req.userId || ipKeyGenerator(req),
    }),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        res.json(await storage.getOrCreateMainCoachConversation(req.userId));
      } catch (error) {
        if (error instanceof ConversationLimitError) {
          return sendError(
            res,
            409,
            "You have the most chats allowed. Delete some to start the Coach chat.",
            ErrorCode.LIMIT_REACHED,
          );
        }
        handleRouteError(res, error, "open main coach chat");
      }
    },
  );

  app.get(
    "/api/chat/timeline",
    requireAuth,
    // Inline (not the chatReadRateLimit const) so CodeQL's
    // js/missing-rate-limiting query can trace it (see coach-context.ts).
    // Same as chatReadRateLimit: 60/min, user-keyed with the IP fallback.
    rateLimit({
      windowMs: 60 * 1000,
      max: 60,
      message: {
        error: "Too many chat requests. Please wait.",
        code: ErrorCode.RATE_LIMITED,
      },
      standardHeaders: true,
      legacyHeaders: false,
      keyGenerator: (req: Request) => req.userId || ipKeyGenerator(req),
    }),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const parsed = timelineQuery.safeParse(req.query);
        if (!parsed.success) {
          return sendError(
            res,
            400,
            formatZodError(parsed.error),
            ErrorCode.VALIDATION_ERROR,
          );
        }
        const page = await storage.getCoachTimeline(req.userId, {
          before: parsed.data.before,
          limit: parsed.data.limit ?? DEFAULT_PAGE,
        });
        if (!page) {
          return sendError(
            res,
            400,
            "Unknown timeline cursor",
            ErrorCode.VALIDATION_ERROR,
          );
        }
        // Same card status and receipts as the messages route.
        const messages = await enrichWriteCardBlocks(
          page.messages,
          req.userId,
          async () => {
            const savedTz = (await storage.getUser(req.userId))?.timezone;
            return savedTz ? parseTimezone(savedTz) : null;
          },
        );
        res.json({ messages, hasMore: page.hasMore });
      } catch (error) {
        handleRouteError(res, error, "fetch coach timeline");
      }
    },
  );
}
