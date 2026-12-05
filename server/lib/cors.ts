import type { RequestHandler } from "express";

/**
 * Which other sites may call the API from a browser, and with what. Reads the
 * environment when called (at server start), not per request.
 */
export function corsMiddleware(): RequestHandler {
  const ALLOWED_ORIGIN_PATTERNS = [
    /^exp:\/\/.+$/,
    // Dev origins — only allowed outside production. localhost included: a
    // hostile page served on a victim's machine must not be able to make
    // credentialed CORS requests against the prod API.
    ...(process.env.NODE_ENV !== "production"
      ? [
          /^https?:\/\/localhost(:\d+)?$/,
          /^https:\/\/.+\.loca\.lt$/,
          /^https:\/\/.+\.ngrok\.io$/,
        ]
      : []),
  ];

  const publicDomain = process.env.EXPO_PUBLIC_DOMAIN;
  // Web frontend origin (https://ocrecipes.com). Set at web launch; the bare
  // origin with no trailing slash. The website signs in with an HttpOnly
  // session cookie, so Access-Control-Allow-Credentials must stay. CORS is
  // NOT what protects that cookie: requireAuth honours it only when the
  // request's Origin is exactly this origin (server/lib/web-session.ts;
  // spec docs/superpowers/specs/2026-12-03-web-sign-in-design.md).
  const webOrigin = process.env.WEB_ORIGIN;

  function isAllowedOrigin(origin: string | undefined): boolean {
    if (!origin) return true; // Allow requests with no origin (mobile apps, curl)
    if (publicDomain && origin === publicDomain) return true;
    if (webOrigin && origin === webOrigin) return true;
    return ALLOWED_ORIGIN_PATTERNS.some((pattern) => pattern.test(origin));
  }

  return (req, res, next) => {
    const origin = req.header("origin");

    // Vary unconditionally so shared caches (Railway edge / CDN) never serve
    // one origin's ACAO grant to a different origin, even for no-origin
    // responses (mobile/curl) that carry no ACAO header.
    res.vary("Origin");

    if (isAllowedOrigin(origin)) {
      // Only reflect a specific origin when credentials are enabled.
      // Browsers reject Access-Control-Allow-Origin: * with credentials.
      // For no-origin requests (mobile apps, curl), omit the header entirely
      // rather than sending "*" which is incompatible with credentials.
      if (origin) {
        res.header("Access-Control-Allow-Origin", origin);
        res.header("Access-Control-Allow-Credentials", "true");
      }
      res.header(
        "Access-Control-Allow-Methods",
        "GET, POST, PUT, PATCH, DELETE, OPTIONS",
      );
      // X-Timezone: the website sends it, as the phone does, so a day is read
      // in the person's time zone (/api/daily-summary and others).
      res.header(
        "Access-Control-Allow-Headers",
        "Content-Type, Authorization, X-Timezone",
      );
    }

    if (req.method === "OPTIONS") {
      return res.sendStatus(200);
    }

    next();
  };
}
