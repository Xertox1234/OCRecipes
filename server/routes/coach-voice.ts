/**
 * Coach realtime voice (roadmap V3).
 * - GET /api/coach/voice/status tells the phone whether a voice call can be
 *   placed and how many minutes are left today.
 * - POST /api/coach/voice/session places the phone's call with OpenAI and
 *   returns the answer SDP.
 * - POST /api/coach/voice/session/:sessionId/end hangs the user's call up.
 * Switch off: the status route says "off" and the call routes answer 404.
 */
import type { Express, NextFunction, Request, Response } from "express";
import { isMainCoachConversation } from "@shared/lib/main-coach-conversation";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { ErrorCode } from "@shared/constants/error-codes";
import { AI_DAILY_CAPS, type PremiumFeatures } from "@shared/types/premium";
import { requireAuth, type AuthenticatedRequest } from "../middleware/auth";
import { storage } from "../storage";
import { sendError } from "../lib/api-errors";
import { logger } from "../lib/logger";
import { parseTimezone } from "../lib/civil-date";
import { isAiSharingAllowedFor } from "../lib/ai-sharing-gate";
import { isRealtimeVoiceEnabled } from "../services/realtime-voice/config";
import {
  buildVoiceInstructions,
  buildVoiceSession,
  CONFIRM_CARD_TOOL,
  toRealtimeTools,
  voiceToolOptions,
} from "../services/realtime-voice/session-config";
import {
  endSideband,
  hangUpCall,
  placeCall,
  startSideband,
} from "../services/realtime-voice/place-call";
import {
  cardRequestShape,
  cardTurnFlags,
  readFamilyPlanningEnabled,
} from "../services/coach-pro-chat/card-request";
import { deriveCardCapability } from "../services/coach-pro-chat/card-capability";
import { loadTurnContext } from "../services/coach-pro-chat/load-turn-context";
import type { CoachChatParams } from "../services/coach-pro-chat/types";
import { buildSystemPrompt } from "../services/coach-prompt";
import { getToolDefinitions } from "../services/coach-tools";
import {
  claimAiCallOrReject,
  formatZodError,
  getPremiumFeatures,
  handleRouteError,
  sendAiSharingRequired,
} from "./_helpers";
import { hasHealthConsent, sendHealthConsentRequired } from "./_health-consent";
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
 * js/missing-rate-limiting can trace them (same as family.ts). User-keyed
 * with the IP fallback (after requireAuth, so req.userId is set). The phone
 * polls status, and it makes no paid call, so its cap is generous. Each
 * session places a paid call: ten a minute, as the test route allows.
 */
const STATUS_LIMIT_WINDOW_MS = 60_000;
const STATUS_LIMIT_MAX = 60;
const SESSION_LIMIT_WINDOW_MS = 60_000;
const SESSION_LIMIT_MAX = 10;
const END_LIMIT_WINDOW_MS = 60_000;
const END_LIMIT_MAX = 30;

/** An SDP offer is a few kilobytes; anything near this is not one. */
const MAX_SDP_CHARS = 20_000;

const sessionBodySchema = z.object({
  conversationId: z.number().int().positive(),
  sdp: z.string().min(1).max(MAX_SDP_CHARS),
  ...cardRequestShape,
});

type VoiceGate =
  | { ok: true; features: PremiumFeatures }
  | { ok: false; reason: CoachVoiceUnavailableReason };

/** The checks every voice route makes, in order: switch, premium, sharing, consent. */
async function checkVoiceGate(req: AuthenticatedRequest): Promise<VoiceGate> {
  if (!isRealtimeVoiceEnabled()) return { ok: false, reason: "off" };
  const features = await getPremiumFeatures(req);
  if (!features.realtimeVoice) return { ok: false, reason: "premium" };
  if (!(await isAiSharingAllowedFor(req.userId))) {
    return { ok: false, reason: "ai_sharing" };
  }
  if (!(await hasHealthConsent(req.userId))) {
    return { ok: false, reason: "health_consent" };
  }
  return { ok: true, features };
}

function unavailable(reason: CoachVoiceUnavailableReason): CoachVoiceStatus {
  return { available: false, minutesLeftToday: 0, reason };
}

async function computeStatus(
  req: AuthenticatedRequest,
): Promise<CoachVoiceStatus> {
  const gate = await checkVoiceGate(req);
  if (!gate.ok) return unavailable(gate.reason);
  const used = await storage.countDailyAiCalls(
    req.userId,
    "realtimeVoiceMinute",
  );
  return {
    available: true,
    minutesLeftToday: Math.max(0, AI_DAILY_CAPS.realtimeVoiceMinute - used),
  };
}

/** Sends the refusal for a closed gate (the switch is handled before). */
function sendGateRefusal(
  res: Response,
  reason: Exclude<CoachVoiceUnavailableReason, "off">,
): void {
  if (reason === "premium") {
    sendError(
      res,
      403,
      "Coach voice calls require a premium subscription",
      ErrorCode.PREMIUM_REQUIRED,
    );
  } else if (reason === "ai_sharing") {
    sendAiSharingRequired(res);
  } else {
    sendHealthConsentRequired(res);
  }
}

function requireVoiceEnabled(
  _req: Request,
  res: Response,
  next: NextFunction,
): void {
  if (isRealtimeVoiceEnabled()) {
    next();
    return;
  }
  sendError(res, 404, "Not found", ErrorCode.NOT_FOUND);
}

/** The error's kind only: a provider or database message can carry values. */
function errorKind(error: unknown): string {
  return error instanceof Error ? error.name : "unknown";
}

async function startVoiceSession(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const gate = await checkVoiceGate(req);
  if (!gate.ok) {
    // The switch was checked by requireVoiceEnabled; a flip in between is
    // still a 404.
    if (gate.reason === "off") {
      sendError(res, 404, "Not found", ErrorCode.NOT_FOUND);
    } else {
      sendGateRefusal(res, gate.reason);
    }
    return;
  }
  const { features } = gate;

  const parsed = sessionBodySchema.safeParse(req.body);
  if (!parsed.success) {
    sendError(
      res,
      400,
      formatZodError(parsed.error),
      ErrorCode.VALIDATION_ERROR,
    );
    return;
  }
  const body = parsed.data;

  // Another user's conversation and the user's own non-coach one get the
  // same answer, so the route tells nobody which ids exist.
  const conversation = await storage.getChatConversation(
    body.conversationId,
    req.userId,
  );
  if (!conversation || conversation.type !== "coach") {
    sendError(res, 404, "Conversation not found", ErrorCode.NOT_FOUND);
    return;
  }

  const user = await storage.getUser(req.userId);
  if (!user) {
    sendError(res, 401, "Unauthorized", ErrorCode.UNAUTHORIZED);
    return;
  }

  // Everything unpaid happens before the minute is claimed, so only the
  // call itself sits between the claim and the answer.
  const tz = parseTimezone(req.headers["x-timezone"]);
  const familyPlanningEnabled = await readFamilyPlanningEnabled(
    req.userId,
    features,
  );
  const params: CoachChatParams = {
    conversationId: body.conversationId,
    userId: req.userId,
    content: "",
    mainConversation: isMainCoachConversation(conversation),
    // Writes are always cards in voice, so the prompt and tools agree.
    ...cardTurnFlags(
      { ...body, writeCards: true },
      features,
      familyPlanningEnabled,
    ),
    isCoachPro: !!features.coachPro,
    user: {
      dailyCalorieGoal: user.dailyCalorieGoal,
      dailyProteinGoal: user.dailyProteinGoal,
      dailyCarbsGoal: user.dailyCarbsGoal,
      dailyFatGoal: user.dailyFatGoal,
      weight: user.weight,
      goalWeight: user.goalWeight,
      measurementUnit: user.measurementUnit,
    },
    tz,
    isAborted: () => false,
  };
  const cap = deriveCardCapability(params);
  const toolOpts = voiceToolOptions(cap, !!params.familyRead);
  const turn = await loadTurnContext(params, {
    writeCards: cap.enabled,
    quickLog: cap.quickLog,
    dayProgressCard: cap.dayProgress,
    weekProgressCard: cap.weekProgress,
    // No scanButton: a spoken reply builds no card to tap.
    // No weekPlanCard, groceryListCard or myRecipeCard: a spoken reply builds
    // none of them, so the call would be told of a card that never shows.
    // No composedCard, for the same reason.
    moreCharts: cap.moreCharts,
    labelCompareCard: cap.labelCompare,
    weeklyReportCard: cap.weeklyReport,
    layoutPanelCard: cap.layoutPanel,
    intent: "personalized_advice",
  });
  const chatPrompt = buildSystemPrompt(turn.context, "personalized_advice", {
    now: turn.today,
    tz,
    tier: features.coachPro ? "pro" : "free",
  });
  const session = buildVoiceSession({
    instructions: buildVoiceInstructions(chatPrompt),
    // The chat's tools, plus the voice-only save on a spoken yes.
    tools: [
      ...toRealtimeTools(getToolDefinitions(toolOpts)),
      CONFIRM_CARD_TOOL,
    ],
  });

  if (!(await claimAiCallOrReject(req, res, "realtimeVoiceMinute", "voice"))) {
    return;
  }

  let placed: Awaited<ReturnType<typeof placeCall>>;
  try {
    placed = await placeCall(body.sdp, session);
  } catch (error) {
    // Kind only: a provider message can quote the key.
    logger.warn({ kind: errorKind(error) }, "coach voice call not placed");
    try {
      await storage.releaseDailyAiCall(req.userId, "realtimeVoiceMinute");
    } catch (releaseError) {
      logger.warn(
        { kind: errorKind(releaseError) },
        "coach voice minute not given back",
      );
    }
    sendError(
      res,
      502,
      "Couldn't start the voice call. Please try again.",
      ErrorCode.AI_UNAVAILABLE,
    );
    return;
  }

  // The call is live from here: nothing below may leave it running unmetered.
  // The count only times the "last minute today" warning, so a failed read
  // skips the warning, not the call; the claims still cap it.
  let minutesLeftToday: number | null = null;
  try {
    const used = await storage.countDailyAiCalls(
      req.userId,
      "realtimeVoiceMinute",
    );
    minutesLeftToday = Math.max(0, AI_DAILY_CAPS.realtimeVoiceMinute - used);
  } catch (error) {
    logger.warn({ kind: errorKind(error) }, "coach voice minutes not counted");
  }

  let sessionId: string;
  try {
    sessionId = startSideband(placed.callId, {
      userId: req.userId,
      conversationId: body.conversationId,
      tz,
      toolOpts,
      minutesLeftToday,
      expectedSession: session,
      // As the chat: the app lists `allergy`, with Coach Pro write cards on.
      allergyCard: cap.enabled && !!params.allergyCard,
    });
  } catch (error) {
    logger.warn({ kind: errorKind(error) }, "coach voice sideband not started");
    // The minute is kept: the call was placed.
    void hangUpCall(placed.callId).catch((hangupError: unknown) => {
      logger.warn(
        { kind: errorKind(hangupError) },
        "coach voice hangup failed",
      );
    });
    sendError(
      res,
      502,
      "Couldn't start the voice call. Please try again.",
      ErrorCode.AI_UNAVAILABLE,
    );
    return;
  }
  res.status(201).json({ sdp: placed.answerSdp, sessionId });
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
        handleRouteError(
          res,
          new Error(`coach voice status failed: ${errorKind(error)}`),
          "check Coach voice availability",
        );
      }
    },
  );

  app.post(
    "/api/coach/voice/session",
    requireAuth,
    rateLimit({
      windowMs: SESSION_LIMIT_WINDOW_MS,
      max: resolveRateLimitMax(SESSION_LIMIT_MAX, process.env),
      message: {
        error: "Too many voice calls. Please wait.",
        code: ErrorCode.RATE_LIMITED,
      },
      standardHeaders: true,
      legacyHeaders: false,
      keyGenerator: (req: Request) => req.userId || ipKeyGenerator(req),
    }),
    requireVoiceEnabled,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        await startVoiceSession(req, res);
      } catch (error) {
        handleRouteError(
          res,
          new Error(`coach voice session failed: ${errorKind(error)}`),
          "start a Coach voice call",
        );
      }
    },
  );

  app.post(
    "/api/coach/voice/session/:sessionId/end",
    requireAuth,
    rateLimit({
      windowMs: END_LIMIT_WINDOW_MS,
      max: resolveRateLimitMax(END_LIMIT_MAX, process.env),
      message: {
        error: "Too many requests. Please wait.",
        code: ErrorCode.RATE_LIMITED,
      },
      standardHeaders: true,
      legacyHeaders: false,
      keyGenerator: (req: Request) => req.userId || ipKeyGenerator(req),
    }),
    requireVoiceEnabled,
    (req: AuthenticatedRequest, res: Response) => {
      try {
        // Only the user's own call is ended; any other id is a no-op, and
        // the answer is the same either way.
        endSideband(String(req.params.sessionId), req.userId);
        res.status(204).end();
      } catch (error) {
        handleRouteError(
          res,
          new Error(`coach voice end failed: ${errorKind(error)}`),
          "end a Coach voice call",
        );
      }
    },
  );
}
