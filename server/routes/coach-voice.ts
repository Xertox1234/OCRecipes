/**
 * Coach realtime voice (roadmap V3). GET /api/coach/voice/status tells the
 * phone whether a voice call can be placed and how many minutes are left
 * today. Call-placing routes join this router in a later step.
 */
import type { Express, Request, Response } from "express";
import { rateLimit } from "express-rate-limit";
import { ErrorCode } from "@shared/constants/error-codes";
import { AI_DAILY_CAPS } from "@shared/types/premium";
import { requireAuth, type AuthenticatedRequest } from "../middleware/auth";
import { storage } from "../storage";
import { isAiSharingAllowedFor } from "../lib/ai-sharing-gate";
import { isRealtimeVoiceEnabled } from "../services/realtime-voice/config";
import { handleRouteError, getPremiumFeatures } from "./_helpers";
import { hasHealthConsent } from "./_health-consent";
import { ipKeyGenerator, resolveRateLimitMax } from "./_rate-limiters";

export type CoachVoiceUnavailableReason =
  | "off"
  | "premium"
  | "ai_sharing"
  | "health_consent";

export interface CoachVoiceStatus {
  available: boolean;
  minutesLeftToday: number;
  reason?: CoachVoiceUnavailableReason;
}

/**
 * Built with rateLimit() inline, not the _rate-limiters factory, so CodeQL's
 * js/missing-rate-limiting can trace it (same as family.ts). User-keyed with
 * the IP fallback (after requireAuth, so req.userId is set). The phone polls
 * this, and it makes no paid call, so the cap is generous.
 */
const STATUS_LIMIT_WINDOW_MS = 60_000;
const STATUS_LIMIT_MAX = 60;

function unavailable(reason: CoachVoiceUnavailableReason): CoachVoiceStatus {
  return { available: false, minutesLeftToday: 0, reason };
}

async function computeStatus(
  req: AuthenticatedRequest,
): Promise<CoachVoiceStatus> {
  if (!isRealtimeVoiceEnabled()) return unavailable("off");
  if (!(await getPremiumFeatures(req)).realtimeVoice) {
    return unavailable("premium");
  }
  if (!(await isAiSharingAllowedFor(req.userId))) {
    return unavailable("ai_sharing");
  }
  if (!(await hasHealthConsent(req.userId))) {
    return unavailable("health_consent");
  }
  const used = await storage.countDailyAiCalls(
    req.userId,
    "realtimeVoiceMinute",
  );
  return {
    available: true,
    minutesLeftToday: Math.max(0, AI_DAILY_CAPS.realtimeVoiceMinute - used),
  };
}

export function register(app: Express): void {
  app.get(
    "/api/coach/voice/status",
    requireAuth,
    rateLimit({
      windowMs: STATUS_LIMIT_WINDOW_MS,
      max: resolveRateLimitMax(STATUS_LIMIT_MAX, process.env),
      message: {
        error: "Too many voice status checks. Please wait.",
        code: ErrorCode.RATE_LIMITED,
      },
      standardHeaders: true,
      legacyHeaders: false,
      keyGenerator: (req: Request) => req.userId || ipKeyGenerator(req),
    }),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        res.json(await computeStatus(req));
      } catch (error) {
        // Log the kind only: a database or provider message can carry values.
        const kind = error instanceof Error ? error.name : "unknown";
        handleRouteError(
          res,
          new Error(`coach voice status failed: ${kind}`),
          "check Coach voice availability",
        );
      }
    },
  );
}
