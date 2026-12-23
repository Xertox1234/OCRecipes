import type { Express, NextFunction, Request, Response } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { storage } from "../storage";
import { ipKeyGenerator } from "../lib/ip-key";
import { createServiceLogger, toError } from "../lib/logger";
import {
  renderRecipeReviewMessage,
  renderRecipeReviewPage,
} from "../lib/recipe-review-page";
import { verifyRecipeReviewToken } from "../lib/recipe-review-token";

const logger = createServiceLogger("recipe-review");

// The page behind the link in a recipe report email. No sign-in: the signed
// token is the permission, for one recipe
// (docs/superpowers/specs/2026-12-22-recipe-takedown-design.md).
//
// SECURITY INVARIANT: like /verify-email, these routes stay OUTSIDE `/api`.
// The token is in the address, and the request log skips everything else.

// Inlined, not a _rate-limiters.ts const, so CodeQL's js/missing-rate-limiting
// query can trace it. One recipe takes three requests.
const limiter = () =>
  rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 60,
    message: "Too many requests. Please wait a few minutes.",
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: ipKeyGenerator,
  });

function pageHeaders(_req: Request, res: Response, next: NextFunction): void {
  const r2PublicBase = process.env.R2_PUBLIC_BASE_URL;
  const images = [
    "'self'",
    ...(r2PublicBase ? [new URL(r2PublicBase).origin] : []),
  ];
  res.set({
    "Cache-Control": "no-store",
    // Replaces helmet's, which would block pictures from our image host.
    "Content-Security-Policy": [
      "default-src 'none'",
      `img-src ${images.join(" ")}`,
      "style-src 'unsafe-inline'",
      "form-action 'self'",
      "base-uri 'none'",
      "frame-ancestors 'none'",
    ].join("; "),
    // The token must not reach the image host.
    "Referrer-Policy": "no-referrer",
    "X-Robots-Tag": "noindex",
  });
  next();
}

const decisionSchema = z.object({
  token: z.string(),
  action: z.enum(["take_down", "put_back"]),
});

const sendMessage = (
  res: Response,
  status: number,
  state: Parameters<typeof renderRecipeReviewMessage>[0],
) => res.status(status).type("html").send(renderRecipeReviewMessage(state));

export function register(app: Express): void {
  // Only shows. Mail scanners open links by themselves, so a change takes the
  // button's POST.
  app.get(
    "/recipe-review",
    pageHeaders,
    limiter(),
    async (req: Request, res: Response): Promise<void> => {
      try {
        const token =
          typeof req.query.token === "string" ? req.query.token : "";
        const recipeId = verifyRecipeReviewToken(token);
        if (recipeId === null) {
          sendMessage(res, 400, "invalid");
          return;
        }
        const recipe = await storage.getRecipeForReview(recipeId);
        if (!recipe) {
          sendMessage(res, 404, "deleted");
          return;
        }
        res
          .status(200)
          .type("html")
          .send(
            renderRecipeReviewPage(
              recipe,
              token,
              process.env.R2_PUBLIC_BASE_URL ?? null,
            ),
          );
      } catch (error) {
        // HTML, not handleRouteError's JSON: a browser is reading it.
        logger.error({ err: toError(error) }, "recipe review page failed");
        sendMessage(res, 500, "error");
      }
    },
  );

  app.post(
    "/recipe-review",
    pageHeaders,
    limiter(),
    async (req: Request, res: Response): Promise<void> => {
      try {
        const parsed = decisionSchema.safeParse(req.body);
        const recipeId = parsed.success
          ? verifyRecipeReviewToken(parsed.data.token)
          : null;
        if (!parsed.success || recipeId === null) {
          sendMessage(res, 400, "invalid");
          return;
        }
        const { token, action } = parsed.data;
        const changed =
          action === "take_down"
            ? await storage.takeDownRecipe(recipeId)
            : await storage.putBackRecipe(recipeId);
        logger.info({ recipeId, action, changed }, "recipe review decision");
        // Back to the page, which shows where the recipe stands now. A verified
        // token has only URL-safe characters.
        res.redirect(303, `/recipe-review?token=${token}`);
      } catch (error) {
        logger.error({ err: toError(error) }, "recipe review decision failed");
        sendMessage(res, 500, "error");
      }
    },
  );
}
