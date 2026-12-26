import { randomUUID } from "node:crypto";
import { AsyncLocalStorage } from "node:async_hooks";
import type { Request, Response, NextFunction } from "express";
import type { AiSendOccasion } from "@shared/lib/ai-sends";

export interface RequestContext {
  requestId: string;
  userId: string | null;
  /**
   * What the log of AI sends groups by. The server's own: a caller can choose
   * the request id, and two requests with one id would become one entry.
   */
  aiEventId: string;
  /** The chat turn this request is, once it is known to be one. */
  aiTurn?: { occasion: AiSendOccasion; messageId: number | null };
}

const als = new AsyncLocalStorage<RequestContext>();

/** Get the current request context, or undefined outside a request. */
export function getRequestContext(): RequestContext | undefined {
  return als.getStore();
}

/** Update the userId in the current request context (called by auth middleware). */
export function setRequestUserId(userId: string): void {
  const ctx = als.getStore();
  if (ctx) {
    ctx.userId = userId;
  }
}

/** From here on, this request's AI sends belong to one chat turn. */
export function setAiTurn(occasion: AiSendOccasion): void {
  const ctx = als.getStore();
  if (ctx) ctx.aiTurn = { occasion, messageId: null };
}

/** The user's message of this request's chat turn, once it is saved. */
export function setAiTurnMessage(messageId: number): void {
  const turn = als.getStore()?.aiTurn;
  if (turn) turn.messageId = messageId;
}

/**
 * Run work that belongs to one user but has no signed-in request, such as a
 * scheduled job, under a request id of its own. The AI-sharing gate and the
 * log of what was sent then see whose data it is.
 */
export function runForUser<T>(userId: string, fn: () => T): T {
  return als.run(
    { requestId: randomUUID(), userId, aiEventId: randomUUID() },
    fn,
  );
}

/**
 * Express middleware that creates an AsyncLocalStorage context per request.
 * Must be registered after pino-http (so req.id is available) and before routes.
 */
export function requestContextMiddleware(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  // Read the request ID already generated/validated by pino-http's genReqId.
  // pino-http globally augments req.id to ReqId (number | string | object);
  // our genReqId always returns a UUID string, so String() is a runtime no-op.
  const requestId = String(req.id);

  // Set request ID on response header for client-side correlation
  res.setHeader("X-Request-Id", requestId);

  als.run({ requestId, userId: null, aiEventId: randomUUID() }, () => {
    next();
  });
}
