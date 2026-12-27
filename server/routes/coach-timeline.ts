// server/routes/coach-timeline.ts
import type { Express, Request, Response } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { requireAuth, type AuthenticatedRequest } from "../middleware/auth";
import { sendError } from "../lib/api-errors";
import { ErrorCode } from "@shared/constants/error-codes";
import { fireAndForget } from "../lib/fire-and-forget";
import { toClientChatMessage } from "../lib/ai-call-metadata";
import { storage } from "../storage";
import { ConversationLimitError } from "../storage/chat-errors";
import { writeDayNotes } from "../services/day-notes/write-day-notes";
import { withUsedButtons } from "../services/composed-card/used";
import { enrichWriteCardBlocks } from "../services/write-cards/enrich";
import { civilDateToInstant, parseTimezone } from "../lib/civil-date";
import { ipKeyGenerator, resolveRateLimitMax } from "./_rate-limiters";
import {
  PG_INTEGER_MAX,
  formatZodError,
  handleRouteError,
  parseQueryDateString,
} from "./_helpers";

const DEFAULT_PAGE = 50;
const MAX_PAGE = 100;

const messageId = z.coerce
  .number()
  .int()
  .positive()
  .max(PG_INTEGER_MAX)
  .optional();

const timelineQuery = z
  .object({
    before: messageId,
    after: messageId,
    around: messageId,
    from: z
      .string()
      .refine((day) => parseQueryDateString(day) !== undefined, {
        error: "must be a valid yyyy-mm-dd calendar date",
      })
      .optional(),
    limit: z.coerce.number().int().min(1).max(MAX_PAGE).optional(),
  })
  .strict()
  .refine(
    ({ limit: _, ...place }) =>
      Object.values(place).filter((v) => v !== undefined).length <= 1,
    { error: "Give only one of before, after, around and from" },
  );

/**
 * Coach v2 one continuous chat (Phase 2). Spec:
 * docs/superpowers/specs/2026-12-16-coach-v2-phase2-home-design.md
 *
 * POST /api/chat/main — the user's main coach conversation, created on first
 * use (a write, so POST). New Coach messages go here. With `X-Timezone` it also
 * starts the missing notes about past days (Phase 5), which can ask the AI.
 *
 * DELETE /api/chat/coach — the whole Coach chat, every coach conversation, for
 * good (Settings → Delete Coach chat).
 *
 * GET /api/chat/timeline?before=<messageId>&limit=<1-100> — the user's coach
 * messages across all their coach conversations, newest first, a cursor page
 * at a time. `hasMore` says an older page waits, `hasNewer` a newer one.
 * In place of `before`: `after=<messageId>` pages forward, `around=<messageId>`
 * opens at a message, `from=YYYY-MM-DD` at the first message on or after a day
 * where the phone is (Phase 5).
 */
export function register(app: Express): void {
  app.post(
    "/api/chat/main",
    requireAuth,
    // Idempotent, and the app opens it on every Coach visit (the notes it can
    // start are claimed, so asking again pays for nothing twice): the read
    // limits, so it never eats into sends. Inline, not the
    // chatReadRateLimit factory const: CodeQL's js/missing-rate-limiting
    // query cannot trace the factory. 60/min, counted on its own.
    rateLimit({
      windowMs: 60 * 1000,
      max: resolveRateLimitMax(60, process.env),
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
        const main = await storage.getOrCreateMainCoachConversation(req.userId);
        // The first opening on a later day: the notes about the days before.
        // Only with the phone's own time zone. A day settled by the wrong
        // midnight stays that way, and an app that sends none is from before
        // the notes. Nobody waits for it.
        const zone = req.headers["x-timezone"];
        const tz = parseTimezone(zone);
        if (tz === zone) {
          fireAndForget("coach day notes", writeDayNotes(req.userId, { tz }));
        }
        res.json(main);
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

  app.delete(
    "/api/chat/coach",
    requireAuth,
    // Inline for CodeQL, as above.
    rateLimit({
      windowMs: 60 * 1000,
      max: resolveRateLimitMax(20, process.env),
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
        await storage.deleteCoachChat(req.userId);
        res.status(204).send();
      } catch (error) {
        handleRouteError(res, error, "delete coach chat");
      }
    },
  );

  app.get(
    "/api/chat/timeline",
    requireAuth,
    // Inline for CodeQL, as above.
    rateLimit({
      windowMs: 60 * 1000,
      max: resolveRateLimitMax(60, process.env),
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
        const { from, limit = DEFAULT_PAGE, ...place } = parsed.data;
        const page = await storage.getCoachTimeline(req.userId, {
          ...place,
          ...(from !== undefined && {
            from: civilDateToInstant(
              from,
              parseTimezone(req.headers["x-timezone"]),
            ),
          }),
          limit,
        });
        // Same card status and receipts as the messages route.
        const messages = await enrichWriteCardBlocks(
          page.messages,
          req.userId,
          async () => {
            const savedTz = (await storage.getUser(req.userId))?.timezone;
            return savedTz ? parseTimezone(savedTz) : null;
          },
        );
        const marked = await withUsedButtons(
          messages,
          req.userId,
          parseTimezone(req.headers["x-timezone"]),
        );
        // metadata.ai is for us, never the app (Coach v2 step 1).
        res.json({
          messages: marked.map(toClientChatMessage),
          hasMore: page.hasMore,
          hasNewer: page.hasNewer,
        });
      } catch (error) {
        handleRouteError(res, error, "fetch coach timeline");
      }
    },
  );
}
