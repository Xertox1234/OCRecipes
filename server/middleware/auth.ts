import { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import { isAccessTokenPayload } from "../lib/jwt-types";
import { storage } from "../storage";
import { sendError } from "../lib/api-errors";
import { setRequestUserId } from "../lib/request-context";
import { fireAndForget } from "../lib/fire-and-forget";
import { logger, toError } from "../lib/logger";
import { reportError } from "../lib/error-reporter";
import {
  SESSION_TTL_SECONDS,
  clearSessionCookie,
  isWebRequest,
  readSessionCookie,
} from "../lib/web-session";

// Extend Express Request type.
// userId is declared as non-optional because all routes that access it
// sit behind requireAuth middleware which guarantees it is set.
// Non-authenticated routes (login, register) do not read req.userId.
declare global {
  namespace Express {
    interface Request {
      userId: string;
    }
  }
}

/**
 * Semantic alias for routes behind requireAuth middleware.
 * Structurally identical to Request, but signals intent in handler signatures.
 */
export type AuthenticatedRequest = Request;

// Validate on module load - fail fast
const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) {
  throw new Error("JWT_SECRET environment variable is required");
}
// TypeScript now knows JWT_SECRET is defined after the check above
const jwtSecret: string = JWT_SECRET;

const JWT_ISSUER = "ocrecipes-api";
const JWT_AUDIENCE = "ocrecipes-client";

// In-memory cache for tokenVersion to avoid DB lookup on every request.
// Short TTL (60s) balances performance with revocation responsiveness.
// Cache is invalidated on logout via invalidateTokenVersionCache().
// WARNING: This cache is process-local. In a multi-instance deployment, replace with Redis or a shared cache.
const tokenVersionCache = new Map<
  string,
  { version: number; expiresAt: number }
>();
const TOKEN_VERSION_CACHE_TTL_MS = 60_000; // 60 seconds
const MAX_CACHE_SIZE = 10_000;

function getCachedTokenVersion(userId: string): number | undefined {
  const entry = tokenVersionCache.get(userId);
  if (!entry) return undefined;
  if (Date.now() > entry.expiresAt) {
    tokenVersionCache.delete(userId);
    return undefined;
  }
  return entry.version;
}

function setCachedTokenVersion(userId: string, version: number): void {
  // Evict oldest entry (first key in iteration order) when cache is full
  if (tokenVersionCache.size >= MAX_CACHE_SIZE) {
    const oldestKey = tokenVersionCache.keys().next().value;
    if (oldestKey !== undefined) {
      tokenVersionCache.delete(oldestKey);
    }
  }
  tokenVersionCache.set(userId, {
    version,
    expiresAt: Date.now() + TOKEN_VERSION_CACHE_TTL_MS,
  });
}

// Periodic sweep to remove expired entries (every 5 minutes).
// The cast to NodeJS.Timeout is needed because the shared tsconfig
// resolves setInterval to the DOM overload (returns number).
const sweepInterval = setInterval(
  () => {
    const now = Date.now();
    for (const [key, entry] of tokenVersionCache) {
      if (now > entry.expiresAt) {
        tokenVersionCache.delete(key);
      }
    }
  },
  5 * 60 * 1000,
) as unknown as NodeJS.Timeout;
sweepInterval.unref();

// Last time this process asked storage to record app activity per user, so a
// busy user costs one query an hour, not one per request. The real once-an-hour
// guard is in touchLastActive's SQL; this map only skips the round trip.
const ACTIVITY_WRITE_INTERVAL_MS = 60 * 60 * 1000;
const lastActivityWrite = new Map<string, number>();

/**
 * Record app use for the retention cleanup without ever affecting the
 * request: deferred so even a synchronous throw becomes a logged rejection,
 * never a 401 from requireAuth's catch.
 */
function recordAppActivity(userId: string): void {
  const now = Date.now();
  const last = lastActivityWrite.get(userId);
  if (last !== undefined && now - last < ACTIVITY_WRITE_INTERVAL_MS) return;
  if (lastActivityWrite.size >= MAX_CACHE_SIZE) lastActivityWrite.clear();
  lastActivityWrite.set(userId, now);
  fireAndForget(
    "record-app-activity",
    Promise.resolve().then(() => storage.touchLastActive(userId)),
  );
}

// Bumped by every invalidate. A cache miss notes it before its DB read and
// caches the result only if it is unchanged after: an invalidate that lands
// mid-read (reset, sign-out everywhere, delete) means the row it read may be
// the pre-revoke one, and caching it would let the old token pass for the TTL.
// Process-wide, not per user — invalidates are rare, a skipped fill only costs
// one extra read, and the counter needs no eviction.
let invalidationCount = 0;

/** Call on logout to immediately invalidate cached tokenVersion */
export function invalidateTokenVersionCache(userId: string): void {
  invalidationCount++;
  tokenVersionCache.delete(userId);
}

export async function requireAuth(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const authHeader = req.headers.authorization;
  let token: string;
  // The website's token arrives in an HttpOnly cookie instead of the header
  // (spec: docs/superpowers/specs/2026-12-03-web-sign-in-design.md §4).
  let fromCookie = false;

  if (authHeader !== undefined) {
    // A header decides on its own: a bad one never falls back to the cookie.
    if (!authHeader.startsWith("Bearer ")) {
      sendError(res, 401, "No token provided", "NO_TOKEN");
      return;
    }
    token = authHeader.slice(7);
  } else {
    const cookieToken = readSessionCookie(req);
    if (cookieToken === undefined) {
      sendError(res, 401, "No token provided", "NO_TOKEN");
      return;
    }
    // A browser sends the cookie whoever caused the request, so it counts
    // only when the request's Origin is exactly the web app's — on EVERY
    // method, so a link or navigation from another site never acts as the
    // user. This is the CSRF guard; SameSite is not (every *.ocrecipes.com
    // host is the same site). Never loosen it for one route.
    if (!isWebRequest(req)) {
      sendError(res, 403, "Origin not allowed", "ORIGIN_NOT_ALLOWED");
      return;
    }
    token = cookieToken;
    fromCookie = true;
  }

  // A dead token from the cookie would be re-sent on every request: clear it.
  const rejectToken = (message: string, code: string) => {
    if (fromCookie) clearSessionCookie(res);
    sendError(res, 401, message, code);
  };

  try {
    const payload = jwt.verify(token, jwtSecret, {
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
    });

    if (!isAccessTokenPayload(payload)) {
      rejectToken("Invalid token payload", "TOKEN_INVALID");
      return;
    }

    // NOTE: requireAuth does NOT gate on payload.emailVerified. The real gate is
    // the login endpoint withholding tokens from unverified users (when ON), so a
    // runtime claim-check here catches zero real threats — and would actively
    // strand users whose tokens were minted in the gate-OFF window (stale
    // `emailVerified: false` claim, DB grandfathered by the backfill but the
    // in-flight token can't be). The token still carries the claim for any future
    // token path (e.g. refresh tokens) that wants it.

    // Check tokenVersion — use cache to avoid DB hit on every request
    const cachedVersion = getCachedTokenVersion(payload.sub);
    if (cachedVersion !== undefined) {
      if (payload.tokenVersion !== cachedVersion) {
        rejectToken("Token has been revoked", "TOKEN_REVOKED");
        return;
      }
    } else {
      // Cache miss — query DB
      const invalidationsBeforeRead = invalidationCount;
      const user = await storage.getUser(payload.sub);
      if (!user) {
        rejectToken("User not found", "TOKEN_INVALID");
        return;
      }

      if (invalidationCount === invalidationsBeforeRead) {
        setCachedTokenVersion(payload.sub, user.tokenVersion);
      }

      if (payload.tokenVersion !== user.tokenVersion) {
        rejectToken("Token has been revoked", "TOKEN_REVOKED");
        return;
      }
    }

    req.userId = payload.sub;
    setRequestUserId(payload.sub);
    // Only after the tokenVersion check: a revoked token is not app use.
    recordAppActivity(payload.sub);
    next();
  } catch (err) {
    if (err instanceof jwt.TokenExpiredError) {
      rejectToken("Token expired", "TOKEN_EXPIRED");
      return;
    }
    // Signature, issuer, audience, not-before: the token itself is bad.
    if (err instanceof jwt.JsonWebTokenError) {
      rejectToken("Invalid token", "TOKEN_INVALID");
      return;
    }
    // Anything else (the tokenVersion read failing on a slow or down
    // database) says nothing about the token. A 401 here signs the user out.
    // Responds directly, so Sentry's Express handler never sees it: report.
    logger.error({ err: toError(err) }, "requireAuth error");
    reportError(err, "requireAuth");
    sendError(res, 500, "Internal server error", "INTERNAL_ERROR");
  }
}

export function generateToken(
  userId: string,
  tokenVersion: number,
  emailVerified: boolean,
): string {
  return jwt.sign({ sub: userId, tokenVersion, emailVerified }, jwtSecret, {
    expiresIn: SESSION_TTL_SECONDS,
    issuer: JWT_ISSUER,
    audience: JWT_AUDIENCE,
  });
}
