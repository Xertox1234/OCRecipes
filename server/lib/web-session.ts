import type { CookieOptions, Request, Response } from "express";

/**
 * The website's sign-in: the same 7-day JWT the phone sends in its
 * Authorization header, held in an HttpOnly cookie on the API host so page
 * script never sees it.
 * Spec: docs/superpowers/specs/2026-12-03-web-sign-in-design.md.
 *
 * One test decides everything here — is the request's Origin exactly the web
 * origin? Only then is the cookie set (so another site cannot sign a visitor
 * in) and only then is it honoured (so another site cannot act as them).
 * SameSite=Lax is NOT that defence: every *.ocrecipes.com host is the same
 * site.
 */

/** Lifetime of a session token and of the cookie that carries it. */
export const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;

/** The Astro dev server (web/). Used only outside production. */
const DEV_WEB_ORIGIN = "http://localhost:4321";

const isProduction = () => process.env.NODE_ENV === "production";

/**
 * The exact origin a browser request must carry to be treated as the web app.
 * `undefined` (production with WEB_ORIGIN unset) means there is no web app:
 * no cookie is ever set or honoured.
 */
export function webOrigin(): string | undefined {
  const configured = process.env.WEB_ORIGIN;
  if (configured) return configured;
  return isProduction() ? undefined : DEV_WEB_ORIGIN;
}

/**
 * True only when the request's Origin is exactly the web origin. Deliberately
 * NOT the CORS allowlist (server/lib/cors.ts), which also passes a missing
 * origin, `exp://` and EXPO_PUBLIC_DOMAIN.
 */
export function isWebRequest(req: Request): boolean {
  const expected = webOrigin();
  // The phone sends no Origin. Without this check an unset WEB_ORIGIN would
  // compare `undefined === undefined` and every phone request would be "web".
  if (expected === undefined) return false;
  return req.headers.origin === expected;
}

/**
 * `__Host-` makes the browser refuse the cookie unless it is Secure, has
 * Path=/ and has no Domain, so it can never be widened to a sibling
 * subdomain. It needs https, so local development uses the plain name.
 */
export function sessionCookieName(): string {
  return isProduction() ? "__Host-ocr_session" : "ocr_session";
}

// No `domain`: the cookie stays host-only on the API host.
function cookieAttributes(): CookieOptions {
  return {
    httpOnly: true,
    secure: isProduction(),
    sameSite: "lax",
    path: "/",
  };
}

export function setSessionCookie(res: Response, token: string): void {
  res.cookie(sessionCookieName(), token, {
    ...cookieAttributes(),
    maxAge: SESSION_TTL_SECONDS * 1000,
  });
  res.setHeader("Cache-Control", "no-store");
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(sessionCookieName(), cookieAttributes());
  res.setHeader("Cache-Control", "no-store");
}

/**
 * The session cookie's value, by exact name. Parsed by hand: this is the only
 * cookie the server reads, and a JWT needs no decoding.
 */
export function readSessionCookie(req: Request): string | undefined {
  const header = req.headers.cookie;
  if (!header) return undefined;
  const prefix = `${sessionCookieName()}=`;
  for (const part of header.split(";")) {
    // Space and tab only. trim() would also strip U+00A0 and let a
    // look-alike name (one the browser's __Host- rules do not cover) match.
    const pair = part.replace(/^[ \t]+/, "");
    if (pair.startsWith(prefix)) return pair.slice(prefix.length) || undefined;
  }
  return undefined;
}

/**
 * The only way a route answers with a session. The website gets the token in
 * the cookie and never in the body (nor a trust key: there is no "trust this
 * browser" yet); every other caller gets exactly the body it got before.
 */
export function sendSession<T extends { token: string; trustKey?: string }>(
  req: Request,
  res: Response,
  session: T,
  status = 200,
): void {
  if (!isWebRequest(req)) {
    res.status(status).json(session);
    return;
  }
  const { token, trustKey: _trustKey, ...body } = session;
  setSessionCookie(res, token);
  res.status(status).json(body);
}
