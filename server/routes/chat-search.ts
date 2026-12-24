// server/routes/chat-search.ts
import type { Express, Request, Response } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { CHAT_SEARCH_KINDS } from "@shared/constants/chat-search";
import { ErrorCode } from "@shared/constants/error-codes";
import { CHAT_SEARCH_MAX, searchWords } from "@shared/lib/chat-search";
import type { ChatSearchResponse } from "@shared/schemas/chat-search";
import { requireAuth, type AuthenticatedRequest } from "../middleware/auth";
import { sendError } from "../lib/api-errors";
import { storage } from "../storage";
import { ipKeyGenerator, resolveRateLimitMax } from "./_rate-limiters";
import { PG_INTEGER_MAX, formatZodError, handleRouteError } from "./_helpers";

const searchQuery = z
  .object({
    q: z
      .string()
      .max(CHAT_SEARCH_MAX)
      // Postgres takes no NUL in text.
      .refine((q) => !q.includes("\0"), {
        error: "has a character not allowed",
      })
      .transform(searchWords)
      .refine((words) => words.length > 0, {
        error: "needs at least two letters",
      }),
    kinds: z
      .string()
      .transform((kinds) => kinds.split(","))
      .pipe(z.array(z.enum(CHAT_SEARCH_KINDS)).max(CHAT_SEARCH_KINDS.length))
      .optional(),
    before: z.coerce.number().int().positive().max(PG_INTEGER_MAX).optional(),
  })
  .strict();

/**
 * GET /api/chat/search?q=<words>&kinds=<meals,recipes,plans,photos>&before=<messageId>
 * — the user's Coach messages with every word, newest first, 30 at a time
 * (Coach v2 Phase 5). With `kinds`, only names on cards of those kinds. No AI,
 * so every plan has it. The request log keeps no query strings.
 */
export function register(app: Express): void {
  app.get(
    "/api/chat/search",
    requireAuth,
    // Inline, not the chatReadRateLimit factory const: CodeQL's
    // js/missing-rate-limiting query cannot trace the factory. Same limits,
    // counted on its own: 60/min, keyed by user with the IP fallback.
    rateLimit({
      windowMs: 60 * 1000,
      max: resolveRateLimitMax(60, process.env),
      message: {
        error: "Too many searches. Please wait.",
        code: ErrorCode.RATE_LIMITED,
      },
      standardHeaders: true,
      legacyHeaders: false,
      keyGenerator: (req: Request) => req.userId || ipKeyGenerator(req),
    }),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const parsed = searchQuery.safeParse(req.query);
        if (!parsed.success) {
          return sendError(
            res,
            400,
            formatZodError(parsed.error),
            ErrorCode.VALIDATION_ERROR,
          );
        }
        const { q: words, kinds = [], before } = parsed.data;
        const found = await storage.searchCoachChat(req.userId, {
          words,
          kinds,
          before,
        });
        res.json(found satisfies ChatSearchResponse);
      } catch (error) {
        handleRouteError(res, error, "search coach chat");
      }
    },
  );
}
