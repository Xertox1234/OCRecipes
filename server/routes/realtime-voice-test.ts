/**
 * POST /api/realtime-voice-test/session — mints a one-minute OpenAI Realtime
 * client secret for the dev-only realtime voice test screen (Coach roadmap
 * V3, step 1). Answers 404 unless the test is switched on (see
 * isRealtimeVoiceTestEnabled), checked after sign-in and the rate limit
 * (the order /api/food/transcribe uses) and before any provider call.
 */
import type { Express, NextFunction, Request, Response } from "express";
import { ErrorCode } from "@shared/constants/error-codes";
import { requireAuth, type AuthenticatedRequest } from "../middleware/auth";
import { sendError } from "../lib/api-errors";
import { logger } from "../lib/logger";
import {
  isRealtimeVoiceTestEnabled,
  mintRealtimeTestSecret,
} from "../services/realtime-voice-test";
import { photoRateLimit } from "./_rate-limiters";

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
    // Ten a minute per user: each secret can start a paid session.
    photoRateLimit,
    requireRealtimeVoiceTestEnabled,
    async (_req: AuthenticatedRequest, res: Response) => {
      try {
        res.json(await mintRealtimeTestSecret());
      } catch (error) {
        // The provider's message can name the key; log the kind only.
        logger.warn(
          { errorName: error instanceof Error ? error.name : "unknown" },
          "realtime voice test: client secret mint failed",
        );
        sendError(
          res,
          502,
          "Realtime voice is unavailable",
          ErrorCode.INTERNAL_ERROR,
        );
      }
    },
  );
}
