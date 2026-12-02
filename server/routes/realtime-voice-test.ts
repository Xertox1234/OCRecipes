/**
 * POST /api/realtime-voice-test/session — mints a one-minute OpenAI Realtime
 * client secret for the dev-only realtime voice test screen (Coach roadmap
 * V3, step 1). Answers 404 unless the test is switched on (see
 * isRealtimeVoiceTestEnabled), checked after sign-in and the rate limit
 * (the order /api/food/transcribe uses) and before any provider call.
 */
import type { Express, NextFunction, Request, Response } from "express";
import { rateLimit } from "express-rate-limit";
import { ErrorCode } from "@shared/constants/error-codes";
import { requireAuth, type AuthenticatedRequest } from "../middleware/auth";
import { sendError } from "../lib/api-errors";
import {
  isRealtimeVoiceTestEnabled,
  mintRealtimeTestSecret,
} from "../services/realtime-voice-test";
import { handleRouteError } from "./_helpers";
import { ipKeyGenerator, resolveRateLimitMax } from "./_rate-limiters";

/**
 * Built with rateLimit() inline, not the _rate-limiters factory, so CodeQL's
 * js/missing-rate-limiting can trace it (same as family.ts). User-keyed with
 * the IP fallback (after requireAuth, so req.userId is set). Ten a minute:
 * each secret can start a paid session.
 */
const SESSION_LIMIT_WINDOW_MS = 60_000;
const SESSION_LIMIT_MAX = 10;

function requireRealtimeVoiceTestEnabled(
  _req: Request,
  res: Response,
  next: NextFunction,
): void {
  if (isRealtimeVoiceTestEnabled()) {
    next();
    return;
  }
  sendError(res, 404, "Not found", ErrorCode.NOT_FOUND);
}

export function register(app: Express): void {
  app.post(
    "/api/realtime-voice-test/session",
    requireAuth,
    rateLimit({
      windowMs: SESSION_LIMIT_WINDOW_MS,
      max: resolveRateLimitMax(SESSION_LIMIT_MAX, process.env),
      message: {
        error: "Too many realtime voice sessions. Please wait.",
        code: ErrorCode.RATE_LIMITED,
      },
      standardHeaders: true,
      legacyHeaders: false,
      keyGenerator: (req: Request) => req.userId || ipKeyGenerator(req),
    }),
    requireRealtimeVoiceTestEnabled,
    async (_req: AuthenticatedRequest, res: Response) => {
      try {
        res.json(await mintRealtimeTestSecret());
      } catch (error) {
        // The provider's message can name the key, and handleRouteError's log
        // redaction covers database values, not keys: pass on the kind only.
        const kind = error instanceof Error ? error.name : "unknown";
        handleRouteError(
          res,
          new Error(`realtime client secret mint failed: ${kind}`),
          "start a realtime voice session",
        );
      }
    },
  );
}
