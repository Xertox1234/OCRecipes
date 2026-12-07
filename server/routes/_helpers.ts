/**
 * Generic utility functions used across route modules.
 *
 * Domain-specific concerns have been split into focused modules:
 * - `./_rate-limiters` — Rate limiter factory + instances
 * - `./_schemas` — Zod validation schemas
 * - `./_upload` — Multer upload configuration
 * - `./_admin` — Admin authorization
 */
import type { Request, Response } from "express";
import type { AuthenticatedRequest } from "../middleware/auth";
import { ZodError } from "zod";
import { storage } from "../storage";
import { GroceryListNotFoundError } from "../storage/grocery-list-errors";
import { sendError } from "../lib/api-errors";
import {
  AI_DAILY_CAPS,
  TIER_FEATURES,
  type AiCallKind,
  type PremiumFeatures,
} from "@shared/types/premium";
import { ErrorCode } from "@shared/constants/error-codes";
import { isAiConfigured, isOpenAIDirectConfigured } from "../lib/openai";
import { detectImageMimeType } from "../lib/image-mime";
import { logger, toError } from "../lib/logger";
import { reportError } from "../lib/error-reporter";
import {
  AiSharingRequiredError,
  isAiSharingAllowedFor,
} from "../lib/ai-sharing-gate";
import { isValidCalendarDate } from "../utils/date-validation";

// ============================================================================
// UTILITY FUNCTIONS
// ============================================================================

/**
 * Resolve the current user's premium features object.
 * Delegates tier resolution (including expired-premium downgrade) to the
 * canonical `storage.getEffectiveTierForUser` helper — the raw stored tier is
 * never reset on expiry and must not gate features directly.
 * Use this when you need the features object without gating on a specific boolean feature.
 */
export async function getPremiumFeatures(
  req: AuthenticatedRequest,
): Promise<PremiumFeatures> {
  const effectiveTier = await storage.getEffectiveTierForUser(req.userId);
  return TIER_FEATURES[effectiveTier];
}

/**
 * Guard that returns false (and sends 503) if AI features are not configured:
 * aiChat has no OpenRouter or Vertex route. Use at the top of route handlers
 * that call aiChat.
 */
export function checkAiConfigured(res: Response): boolean {
  return sendUnlessConfigured(res, isAiConfigured);
}

/** The same guard for the OpenAI-direct key (voice transcription). */
export function checkOpenAIDirectConfigured(res: Response): boolean {
  return sendUnlessConfigured(res, isOpenAIDirectConfigured);
}

function sendUnlessConfigured(res: Response, configured: boolean): boolean {
  if (!configured) {
    sendError(
      res,
      503,
      "AI features are not available. Please try again later.",
      ErrorCode.AI_NOT_CONFIGURED,
    );
    return false;
  }
  return true;
}

export function sendAiSharingRequired(
  res: Response,
  extra?: Record<string, unknown>,
): void {
  sendError(
    res,
    403,
    "Allow AI features to use this",
    ErrorCode.AI_SHARING_REQUIRED,
    extra,
  );
}

/**
 * Guard that returns false (and sends 403 AI_SHARING_REQUIRED) when the user
 * has not allowed AI sharing (privacy audit H3). Keyed on the request's own
 * user, so it holds whatever happens to the request context later; `aiChat`
 * checks again when the call is made. This one answers before any work
 * starts, and before a streaming route has sent its headers. Use next to
 * `checkAiConfigured`.
 */
export async function checkAiSharing(
  req: AuthenticatedRequest,
  res: Response,
): Promise<boolean> {
  if (await isAiSharingAllowedFor(req.userId)) return true;
  sendAiSharingRequired(res);
  return false;
}

/**
 * Check if the user has a premium feature. Returns the features object if granted,
 * or sends a 403 response and returns null if not.
 */
export async function checkPremiumFeature(
  req: Request,
  res: Response,
  featureKey: keyof PremiumFeatures,
  featureLabel: string,
): Promise<PremiumFeatures | null> {
  const features = await getPremiumFeatures(req);
  if (!features[featureKey]) {
    sendError(
      res,
      403,
      `${featureLabel} requires a premium subscription`,
      ErrorCode.PREMIUM_REQUIRED,
    );
    return null;
  }
  return features;
}

/**
 * Claim one paid AI call of `kind` against the user's DB-backed daily cap
 * (`AI_DAILY_CAPS`), BEFORE the paid call. Returns true when the call may
 * proceed; otherwise sends 429 DAILY_LIMIT_REACHED and returns false, and the
 * caller must return without touching the AI service. Counts the call
 * atomically - see `storage.claimDailyAiCall`.
 */
export async function claimAiCallOrReject(
  req: AuthenticatedRequest,
  res: Response,
  kind: AiCallKind,
  featureLabel: string,
): Promise<boolean> {
  const claimed = await storage.claimDailyAiCall(
    req.userId,
    kind,
    AI_DAILY_CAPS[kind],
  );
  if (!claimed) {
    sendError(
      res,
      429,
      `Daily ${featureLabel} limit reached`,
      ErrorCode.DAILY_LIMIT_REACHED,
    );
  }
  return claimed;
}

/**
 * Validate an uploaded image and return its base64 encoding.
 *
 * Performs the three-step upload guard shared by every photo endpoint:
 *   1. null-file check     → 400 + null
 *   2. magic-byte MIME check (don't trust client mimetype) → 400 + null
 *   3. base64 conversion   → return the encoded string
 *
 * Returns the base64 string on success, or `null` (having already sent the
 * error response) on failure. Callers use the early-return pattern:
 *   `const imageBase64 = requireValidImage(req, res); if (!imageBase64) return;`
 */
export function requireValidImage(
  req: AuthenticatedRequest,
  res: Response,
): string | null {
  if (!req.file) {
    sendError(res, 400, "No photo provided", ErrorCode.VALIDATION_ERROR);
    return null;
  }
  if (!detectImageMimeType(req.file.buffer)) {
    sendError(
      res,
      400,
      "Invalid image content. Only JPEG, PNG, and WebP allowed.",
      ErrorCode.VALIDATION_ERROR,
    );
    return null;
  }
  return req.file.buffer.toString("base64");
}

/**
 * Largest Postgres `integer` (and `serial`). An id past it makes the query
 * throw "out of range", which surfaced as a 500 (audit 2026-11-24, L101).
 * For body ids, `z.int32().positive()` checks the same range.
 */
export const PG_INTEGER_MAX = 2147483647;

/**
 * Parse a route parameter as a positive integer. Returns the parsed number,
 * or null if the value is not a valid positive integer (rejects NaN, 0,
 * negatives, and values past the Postgres integer range).
 * Accepts `string | string[]` to match Express 5's req.params type without requiring `as string` casts.
 */
export function parsePositiveIntParam(value: string | string[]): number | null {
  const str = Array.isArray(value) ? value[0] : value;
  if (!str) return null;
  const num = parseInt(str, 10);
  if (isNaN(num) || num <= 0 || num > PG_INTEGER_MAX) return null;
  return num;
}

/**
 * Parse a query string parameter as an integer with default, min, and max clamping.
 * Handles the `as string` cast internally so callers don't need it.
 */
export function parseQueryInt(
  value: unknown,
  options: { default: number; min?: number; max?: number },
): number {
  const num = typeof value === "string" ? parseInt(value, 10) : NaN;
  let result = isNaN(num) ? options.default : num;
  if (options.min !== undefined) result = Math.max(result, options.min);
  if (options.max !== undefined) result = Math.min(result, options.max);
  return result;
}

/**
 * Parse a strict `yyyy-mm-dd` calendar date from a query param, returning the
 * validated STRING rather than a `Date`.
 *
 * Returning a string is deliberate. A `Date` cannot express "calendar day": the
 * obvious `new Date("2026-09-02")` is UTC midnight, whose civil date in any
 * UTC-negative zone is 2026-09-01, so every downstream consumer that asks "what
 * day is this" gets the previous one for the whole of the Americas. Callers that
 * genuinely need an instant should convert explicitly with
 * `civilDateToInstant(dateStr, tz)` from `server/lib/civil-date`.
 *
 * The format is also validated rather than delegated to `new Date`, which
 * accepts forms V8 parses in the PROCESS timezone (`2026/09/02`,
 * `Sep 2, 2026`). Those round-trip to a different day depending on where the
 * server runs, and the Node process timezone is not pinned anywhere in this
 * repo — Railway merely happens to default to UTC.
 */
export function parseQueryDateString(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  return isValidCalendarDate(value) ? value : undefined;
}

// Lives in server/lib so services (the notification scheduler) can use it
// without importing the routes layer; re-exported for the route modules.
export { parseTimezone } from "../lib/civil-date";

/**
 * Parse a query string parameter as a trimmed string. Returns undefined if the
 * value is missing or not a string. Handles Express 5's `unknown` query type
 * without requiring an `as string` cast.
 */
export function parseQueryString(value: unknown): string | undefined {
  if (typeof value !== "string" || !value) return undefined;
  return value;
}

/**
 * Parse a route parameter as a string. Handles Express 5's `string | string[]`
 * param type without requiring an `as string` cast.
 */
export function parseStringParam(
  value: string | string[] | undefined,
): string | undefined {
  if (Array.isArray(value)) return value[0];
  return value;
}

/** Format Zod validation errors as a simple string */
export function formatZodError(error: ZodError): string {
  return error.issues
    .map((e) =>
      e.path.length ? `${e.path.join(".")}: ${e.message}` : e.message,
    )
    .join("; ");
}

/**
 * Standard catch handler for route endpoints with Zod validation.
 * Handles ZodError → 400, everything else → 500 with logging.
 */
export function handleRouteError(
  res: Response,
  error: unknown,
  context: string,
  extra?: Record<string, unknown>,
): void {
  if (error instanceof ZodError) {
    sendError(
      res,
      400,
      formatZodError(error),
      ErrorCode.VALIDATION_ERROR,
      extra,
    );
    return;
  }
  if (error instanceof AiSharingRequiredError) {
    sendAiSharingRequired(res, extra);
    return;
  }
  // A list deleted mid-request (reliability audit 2026-11-19, L-obs-2): the
  // user's own race, not a server fault — 404, no Sentry event.
  if (error instanceof GroceryListNotFoundError) {
    sendError(res, 404, "Grocery list not found", ErrorCode.NOT_FOUND, extra);
    return;
  }
  logger.error({ err: toError(error) }, `${context} error`);
  // Handled 5xx capture chokepoint: this convention responds directly and
  // never calls next(err), so Sentry's Express error handler never sees
  // these — report here instead (no-op without SENTRY_DSN / outside prod).
  reportError(error, context);
  sendError(res, 500, `Failed to ${context}`, ErrorCode.INTERNAL_ERROR, extra);
}
