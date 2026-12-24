import type { Express, Request, Response } from "express";
import { rateLimit } from "express-rate-limit";
import type { z } from "zod";
import { ErrorCode } from "@shared/constants/error-codes";
import {
  composedNeedsRequestSchema,
  composedTapSchema,
} from "@shared/schemas/composed-tap";
import { requireAuth, type AuthenticatedRequest } from "../middleware/auth";
import { sendError } from "../lib/api-errors";
import { parseTimezone } from "../lib/civil-date";
import {
  ComposedButtonNotFound,
  readNeedsNow,
  tapComposedCard,
} from "../services/composed-card/tap";
import { runAfterCommit, WriteCardEditError } from "../services/write-cards";
import { formatZodError, handleRouteError } from "./_helpers";
import { ipKeyGenerator, resolveRateLimitMax } from "./_rate-limiters";

/**
 * The buttons on a card the Coach put together (Coach v2 Phase 5). The body
 * points at a button on a saved card; what it does comes from the card. No
 * route here calls an AI model. Undo is the save cards' own route.
 */

const tooMany = {
  error: "Too many card requests. Please wait.",
  code: ErrorCode.RATE_LIMITED,
};

/** The parsed body; undefined once a 400 has been sent. */
function readBody<T extends z.ZodType>(
  schema: T,
  req: Request,
  res: Response,
): z.infer<T> | undefined {
  const body = schema.safeParse(req.body);
  if (body.success) return body.data;
  sendError(res, 400, formatZodError(body.error), ErrorCode.VALIDATION_ERROR);
  return undefined;
}

function refuse(res: Response, error: unknown, doing: string) {
  if (error instanceof ComposedButtonNotFound) {
    return sendError(res, 404, error.message, ErrorCode.NOT_FOUND);
  }
  // Its words are for the person who tapped.
  if (error instanceof WriteCardEditError) {
    return sendError(res, 400, error.message, ErrorCode.VALIDATION_ERROR);
  }
  return handleRouteError(res, error, doing);
}

export function register(app: Express): void {
  app.post(
    "/api/coach/composed/tap",
    requireAuth,
    // Inline, not a _rate-limiters factory: CodeQL can't trace the factory.
    rateLimit({
      windowMs: 60_000,
      max: resolveRateLimitMax(30, process.env),
      message: tooMany,
      standardHeaders: true,
      legacyHeaders: false,
      keyGenerator: (req: Request) => req.userId || ipKeyGenerator(req),
    }),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const tap = readBody(composedTapSchema, req, res);
        if (!tap) return;
        // Side effects outside the database wait for the save to commit.
        const afterCommit: (() => void)[] = [];
        const { status, used } = await tapComposedCard(tap, {
          userId: req.userId,
          tz: parseTimezone(req.headers["x-timezone"]),
          afterCommit: (fn) => afterCommit.push(fn),
        });
        runAfterCommit(afterCommit);
        res.status(status === "saved" ? 201 : 200).json(used);
      } catch (error) {
        refuse(res, error, "use a coach card's button");
      }
    },
  );

  // A read, by POST: it names a message, and the app sends it like a tap.
  app.post(
    "/api/coach/composed/needs",
    requireAuth,
    // More than the taps: the counter asks each time it comes to rest.
    rateLimit({
      windowMs: 60_000,
      max: resolveRateLimitMax(60, process.env),
      message: tooMany,
      standardHeaders: true,
      legacyHeaders: false,
      keyGenerator: (req: Request) => req.userId || ipKeyGenerator(req),
    }),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const ask = readBody(composedNeedsRequestSchema, req, res);
        if (!ask) return;
        res.json(
          await readNeedsNow(ask, {
            userId: req.userId,
            tz: parseTimezone(req.headers["x-timezone"]),
          }),
        );
      } catch (error) {
        refuse(res, error, "read a coach card's ingredients");
      }
    },
  );
}
