/**
 * Turns the phone read itself, sent into the Coach chat:
 *
 * - POST /api/chat/conversations/:id/barcode — a barcode the app's camera
 *   decoded. The product comes from the barcode lookup, with the same allergy
 *   check a scan gets.
 * - POST /api/chat/conversations/:id/label — a nutrition label the app's text
 *   reader read from a photo (Coach roadmap V5). The photo stays on the
 *   phone; only the numbers are sent.
 *
 * Either way the reply is a stored assistant message carrying a one-serving
 * food log card; nothing is logged until the user taps the card.
 *
 * No AI model is called, so these routes need no AI consent and spend no
 * photo credit. Each is still a Coach turn (daily message limit), still Coach
 * Pro's because the reply is a write card, and has its own daily count.
 */
import { labelEnergyAgrees } from "@shared/lib/label-energy";
import type { Express, Request, Response } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { storage } from "../storage";
import { requireAuth, type AuthenticatedRequest } from "../middleware/auth";
import { sendError } from "../lib/api-errors";
import { logger, toError } from "../lib/logger";
import { rejectOverlappingChatTurn } from "../lib/in-flight";
import { parseTimezone } from "../lib/civil-date";
import { toClientChatMessage } from "../lib/ai-call-metadata";
import { ErrorCode } from "@shared/constants/error-codes";
import { isValidBarcode } from "@shared/constants/classification";
import { AI_DAILY_CAPS, type AiCallKind } from "@shared/types/premium";
import {
  handleRouteError,
  checkPremiumFeature,
  parsePositiveIntParam,
  formatZodError,
} from "./_helpers";
import { limitCheckOptions, prepareOpeningBrief } from "./chat-admit";
import { ipKeyGenerator, resolveRateLimitMax } from "./_rate-limiters";
import { CONVERSATION_CONFIG } from "../services/chat-turn";
import { isRecipeOfferEnabled } from "../services/recipe-finder";
import {
  scannedBarcodeReply,
  scannedLabelReply,
} from "../services/coach-scan-reply";
import {
  photoCardProposal,
  BARCODE_LOOKUP_DOWN_TEXT,
  COACH_BARCODE_USER_TEXT,
  COACH_PHOTO_USER_TEXT,
  type PhotoReply,
} from "../services/coach-photo";
import { createWriteCardBlock } from "../services/coach-pro-chat/write-card-context";
import type { CoachBlock } from "@shared/schemas/coach-blocks";

const SCAN_CAP_TEXT = "Daily scan limit reached";
const CARD_FAILED_TEXT =
  "I found the product but couldn't make the card just now. Please scan it again.";
const LABEL_FAILED_TEXT =
  "I couldn't make a card from that label just now. Please send it again.";
const LABEL_CARD_FAILED_TEXT =
  "I read your label but couldn't make the card just now. Please send it again.";

// Which opening brief the new chat showed, as on a typed first message.
const openingBrief = z.enum(["full", "short"]).optional();

// The app's label parser reads no value above 10,000; the food card's own,
// tighter limits are applied when the card is made.
const amount = z.number().finite().min(0).max(10000);
export const labelReadSchema = z
  .object({
    calories: amount,
    protein: amount,
    carbs: amount,
    fat: amount,
    servingSize: z.string().trim().min(1).max(100),
  })
  .strict()
  // The phone checks this before it sends; checked again here, so a
  // misread figure never reaches a card. A 400 makes the app send the
  // photo instead.
  .refine(
    (l) =>
      labelEnergyAgrees(l.calories, {
        protein: l.protein,
        carbs: l.carbs,
        fat: l.fat,
      }),
    { message: "These label numbers don't add up." },
  );

export const barcodeBodySchema = z
  .object({
    // The shapes the app's scanner sends (UPC-E, EAN-8, UPC-A, EAN-13). The
    // phone's decoder has already checked the symbol's own checksum.
    barcode: z.string().refine(isValidBarcode, "Invalid barcode"),
    // The pack's nutrition label, read on the phone in the scanner's label
    // step: the card carries these numbers under the product's name.
    label: labelReadSchema.optional(),
    openingBrief,
  })
  .strict();

const labelBodySchema = z
  .object({
    label: labelReadSchema,
    openingBrief,
  })
  .strict();

export interface PhoneReadTurn {
  /**
   * The id of a chat the route already passed through
   * `checkCoachConversation`; absent, `answerPhoneRead` checks it itself.
   */
  checkedConversationId?: number;
  /** What the stored user turn says. */
  userText: string;
  /** The turn's own daily count. */
  capKind: AiCallKind;
  /** The premium gate's wording. */
  featureName: string;
  /**
   * An AI model reads a photo in this turn (the front of the pack): the
   * plan must include photo analysis.
   */
  photo?: boolean;
  /** The 429's error text when the day's count is spent (logs only: the app shows its own copy). */
  capText: string;
  /** Said when the reply could not be made at all. */
  failedText: string;
  /** Said when the card was read but could not be stored. */
  cardFailedText: string;
  /** For the wrong-chat refusal ("Barcodes can only be sent to the Coach"). */
  noun: string;
  logLabel: string;
  reply: (ctx: {
    tz: string;
    now: Date;
    userId: string;
  }) => Promise<PhotoReply>;
}

/**
 * The chat's id once it is the user's own Coach chat. Otherwise answers 400
 * (bad id, or a recipe/remix chat) or 404 (not the user's: never 403, so an
 * id's existence is not revealed) and returns null. A route that reads an
 * upload calls this first and passes the id on as `checkedConversationId`.
 */
export async function checkCoachConversation(
  req: AuthenticatedRequest,
  res: Response,
  noun: string,
): Promise<number | null> {
  const id = parsePositiveIntParam(req.params.id);
  if (!id) {
    sendError(res, 400, "Invalid conversation ID", ErrorCode.VALIDATION_ERROR);
    return null;
  }

  const conversation = await storage.getChatConversation(id, req.userId);
  if (!conversation) {
    sendError(res, 404, "Conversation not found", ErrorCode.NOT_FOUND);
    return null;
  }
  if (conversation.type === "recipe" || conversation.type === "remix") {
    sendError(
      res,
      400,
      `${noun} can only be sent to the Coach`,
      ErrorCode.VALIDATION_ERROR,
    );
    return null;
  }
  return id;
}

/** Everything after the body is read: the chat, the plan, the limits, the card. */
export async function answerPhoneRead(
  req: AuthenticatedRequest,
  res: Response,
  brief: "full" | "short" | undefined,
  turn: PhoneReadTurn,
): Promise<void> {
  const id =
    turn.checkedConversationId ??
    (await checkCoachConversation(req, res, turn.noun));
  if (!id) return;

  // The reply is a write card, and write cards are Coach Pro's.
  const features = await checkPremiumFeature(
    req,
    res,
    "coachPro",
    turn.featureName,
  );
  if (!features) return;
  if (turn.photo && !features.photoAnalysis)
    return sendError(
      res,
      403,
      "Photo analysis requires a premium subscription",
      ErrorCode.PREMIUM_REQUIRED,
    );

  // Saved by the limit check, with the user's turn (audit L98).
  const openingBrief = brief
    ? await prepareOpeningBrief(req, id, features, brief)
    : undefined;

  // The turn's own count, claimed first: a spent count stores no chat row
  // (the app says the limit inline). LIMIT_REACHED, not DAILY_LIMIT_REACHED,
  // which is the message limit and its banner.
  const claimed = await storage.claimDailyAiCall(
    req.userId,
    turn.capKind,
    AI_DAILY_CAPS[turn.capKind],
  );
  if (!claimed)
    return sendError(res, 429, turn.capText, ErrorCode.LIMIT_REACHED);

  // A Coach turn: it counts toward the daily message limit, checked and
  // stored atomically like a typed message (chat-admit.ts).
  const dailyLimit = CONVERSATION_CONFIG.coach.dailyLimit(features);
  const userMessage = await storage.createChatMessageWithLimitCheck(
    id,
    req.userId,
    turn.userText,
    dailyLimit,
    "coach",
    ...limitCheckOptions(isRecipeOfferEnabled(), openingBrief),
  );
  if (!userMessage) {
    // Refused before any work: the claim above is given back, so a turn the
    // message limit refuses spends no count.
    await storage.releaseDailyAiCall(req.userId, turn.capKind);
    return sendError(
      res,
      429,
      CONVERSATION_CONFIG.coach.limitMessage(features),
      ErrorCode.DAILY_LIMIT_REACHED,
    );
  }

  // The user's turn is stored, so every outcome from here answers it in the
  // conversation rather than leaving a question with no reply.
  const tz = parseTimezone(req.headers["x-timezone"]);
  let text = turn.failedText;
  let blocks: CoachBlock[] = [];
  try {
    const reply = await turn.reply({
      tz,
      now: new Date(),
      userId: req.userId,
    });
    const { payload } = reply;
    const card = payload
      ? await createWriteCardBlock(
          photoCardProposal(payload),
          { conversationId: id, userId: req.userId, tz },
          payload,
        )
      : null;
    if (card) blocks = [card];
    text = payload && !card ? turn.cardFailedText : reply.text;
  } catch (err) {
    logger.error({ err: toError(err) }, `coach ${turn.logLabel} failed`);
  }

  const assistantMessage = await storage.createChatMessage(
    id,
    req.userId,
    "assistant",
    text,
    blocks.length > 0
      ? {
          blocks,
          // Marked, so a search among photos finds it.
          ...(turn.userText === COACH_PHOTO_USER_TEXT && { photo: true }),
        }
      : null,
  );
  res.status(201).json({
    userMessage: toClientChatMessage(userMessage),
    assistantMessage: toClientChatMessage(assistantMessage),
  });
}

export function register(app: Express): void {
  app.post(
    "/api/chat/conversations/:id/barcode",
    requireAuth,
    // Inline, not a factory const: CodeQL's js/missing-rate-limiting query
    // cannot trace the factory. Same limits as the Scan screen's barcode
    // lookup: 15/min, keyed by user with the IP fallback.
    rateLimit({
      windowMs: 60 * 1000,
      max: resolveRateLimitMax(15, process.env),
      message: {
        error: "Too many scans. Please wait.",
        code: ErrorCode.RATE_LIMITED,
      },
      standardHeaders: true,
      legacyHeaders: false,
      keyGenerator: (req: Request) => req.userId || ipKeyGenerator(req),
    }),
    rejectOverlappingChatTurn,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const body = barcodeBodySchema.safeParse(req.body ?? {});
        if (!body.success)
          return sendError(
            res,
            400,
            formatZodError(body.error),
            ErrorCode.VALIDATION_ERROR,
          );
        const { barcode, label } = body.data;
        await answerPhoneRead(req, res, body.data.openingBrief, {
          userText: COACH_BARCODE_USER_TEXT,
          capKind: "coachBarcodeScan",
          capText: SCAN_CAP_TEXT,
          featureName: "Scanning in Coach chat",
          failedText: BARCODE_LOOKUP_DOWN_TEXT,
          cardFailedText: CARD_FAILED_TEXT,
          noun: "Barcodes",
          logLabel: "barcode lookup",
          reply: (ctx) => scannedBarcodeReply(barcode, ctx, label),
        });
      } catch (error) {
        handleRouteError(res, error, "send coach barcode");
      }
    },
  );

  app.post(
    "/api/chat/conversations/:id/label",
    requireAuth,
    // Inline for CodeQL, as above. The photo route's limit: 10/min.
    rateLimit({
      windowMs: 60 * 1000,
      max: resolveRateLimitMax(10, process.env),
      message: {
        error: "Too many photos. Please wait.",
        code: ErrorCode.RATE_LIMITED,
      },
      standardHeaders: true,
      legacyHeaders: false,
      keyGenerator: (req: Request) => req.userId || ipKeyGenerator(req),
    }),
    rejectOverlappingChatTurn,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const body = labelBodySchema.safeParse(req.body ?? {});
        if (!body.success)
          return sendError(
            res,
            400,
            formatZodError(body.error),
            ErrorCode.VALIDATION_ERROR,
          );
        const { label } = body.data;
        await answerPhoneRead(req, res, body.data.openingBrief, {
          // The user sent a photo; the phone read it.
          userText: COACH_PHOTO_USER_TEXT,
          capKind: "coachLabelRead",
          capText: SCAN_CAP_TEXT,
          featureName: "Photos in Coach chat",
          failedText: LABEL_FAILED_TEXT,
          cardFailedText: LABEL_CARD_FAILED_TEXT,
          noun: "Photos",
          logLabel: "phone label read",
          reply: (ctx) => scannedLabelReply(label, ctx),
        });
      } catch (error) {
        handleRouteError(res, error, "send coach label");
      }
    },
  );
}
