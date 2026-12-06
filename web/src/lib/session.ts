// The website's sign-in, seen from the browser.
// Spec: docs/superpowers/specs/2026-12-03-web-sign-in-design.md (Web design).
//
// The sign-in itself is an HttpOnly cookie on the API host: page script never
// sees a token. This module owns the three things every signed-in page needs:
// calling the API with that cookie, knowing when the sign-in has ended, and
// where to send the person when it has.
//
// Everything above `call` is plain logic with no browser in it, so it is
// tested with Node's own runner (session.test.ts).

/** What came back from the API. `status: 0` = the request never arrived. */
export type Reply = { status: number; body: unknown };

/**
 * The four replies that mean "you are not signed in" (the phone's three at
 * client/lib/query-client.ts, plus NO_TOKEN, which the phone never meets).
 * Other 401s — a wrong password, a wrong or expired code — are answers to the
 * form on screen and must not move the person off the page.
 */
const SIGNED_OUT_CODES = new Set([
  "NO_TOKEN",
  "TOKEN_EXPIRED",
  "TOKEN_REVOKED",
  "TOKEN_INVALID",
]);

// Where a sign-in lands when nothing else was asked for.
const HOME = "/meal-plan/";
const SIGN_IN = "/sign-in";

function field(body: unknown, key: string): unknown {
  return typeof body === "object" && body !== null
    ? (body as Record<string, unknown>)[key]
    : undefined;
}

const codeOf = (reply: Reply) => field(reply.body, "code");

export function isSignedOut(reply: Reply): boolean {
  const code = codeOf(reply);
  return (
    reply.status === 401 &&
    typeof code === "string" &&
    SIGNED_OUT_CODES.has(code)
  );
}

/** True when a browser on this site would stay on it when sent to `target`. */
function staysOnSite(target: string, siteOrigin: string): boolean {
  try {
    return new URL(target, siteOrigin).origin === siteOrigin;
  } catch {
    return false;
  }
}

/**
 * Where to go after signing in. `next` comes from the address bar, so anyone
 * can write it: it is used only when it is a path on this site.
 *
 * Two checks, because one is not enough. The value is parsed and must land on
 * this site (`/\evil.example` and a tab between the slashes only show after
 * parsing). Then the path that will be handed to the browser is checked the
 * same way, because parsing can itself produce an off-site address:
 * `/.//evil.example` parses as this site with the path `//evil.example`,
 * which a browser reads as another site.
 */
export function safeNext(
  raw: string | null | undefined,
  siteOrigin: string,
): string {
  if (!raw || !raw.startsWith("/")) return HOME;
  let url: URL;
  try {
    url = new URL(raw, siteOrigin);
  } catch {
    return HOME;
  }
  if (url.origin !== siteOrigin) return HOME;
  // Landing back on the sign-in page would loop.
  if (url.pathname === SIGN_IN || url.pathname === `${SIGN_IN}/`) return HOME;
  const target = `${url.pathname}${url.search}${url.hash}`;
  if (target.startsWith("//") || !staysOnSite(target, siteOrigin)) return HOME;
  return target;
}

/** The sign-in address that comes back to `currentPath` afterwards. */
export function signInUrl(currentPath: string): string {
  // Only the bare page counts: a day in the address is worth coming back to.
  const page = currentPath.replace(/\/$/, "");
  if (page === HOME.replace(/\/$/, "") || page === SIGN_IN) return SIGN_IN;
  return `${SIGN_IN}?next=${encodeURIComponent(currentPath)}`;
}

export type Problem =
  | "wrong_details"
  | "email_not_verified"
  | "too_many"
  | "wrong_code"
  | "code_expired"
  | "wrong_reset_code"
  | "weak_password"
  | "breached_password"
  | "invalid"
  | "setup"
  | "offline"
  | "server";

const PROBLEM_BY_CODE: Record<string, Problem> = {
  UNAUTHORIZED: "wrong_details",
  EMAIL_NOT_VERIFIED: "email_not_verified",
  RATE_LIMITED: "too_many",
  INVALID_SECOND_FACTOR: "wrong_code",
  MFA_CHALLENGE_EXPIRED: "code_expired",
  INVALID_RESET_CODE: "wrong_reset_code",
  PASSWORD_TOO_SHORT: "weak_password",
  PASSWORD_BREACHED: "breached_password",
  VALIDATION_ERROR: "invalid",
  // The API did not see this site's address: a fault in how the site is set
  // up, not something the person did.
  ORIGIN_NOT_ALLOWED: "setup",
};

/** Why a call did not succeed. Read from the reply's `code`, not its status. */
export function problemOf(reply: Reply): Problem {
  if (reply.status === 0) return "offline";
  const code = codeOf(reply);
  if (typeof code === "string" && code in PROBLEM_BY_CODE) {
    return PROBLEM_BY_CODE[code];
  }
  if (reply.status === 429) return "too_many";
  return "server";
}

const PROBLEM_TEXT: Record<Problem, string> = {
  // One message for an unknown account and a wrong password: the server
  // answers both the same way, so neither tells a stranger who has an account.
  wrong_details: "That email or username and password don’t match.",
  email_not_verified: "Confirm your email first.",
  too_many: "Too many tries. Wait a few minutes, then try again.",
  wrong_code: "That code isn’t right. Check the email and try again.",
  code_expired: "That code has expired. Sign in again to get a new one.",
  wrong_reset_code: "That code is incorrect or expired.",
  weak_password: "Use at least 8 characters.",
  breached_password:
    "That password has appeared in a data breach. Choose a different one.",
  invalid: "Check what you entered and try again.",
  setup:
    "Sign-in isn’t working on this site right now. Please try again later.",
  offline: "We couldn’t reach OCRecipes. Check your connection and try again.",
  server: "Something went wrong on our side. Please try again.",
};

export function problemText(problem: Problem): string {
  return PROBLEM_TEXT[problem];
}

type Failed = { kind: "problem"; problem: Problem };
const failed = (problem: Problem): Failed => ({ kind: "problem", problem });

const isOk = (reply: Reply) => reply.status >= 200 && reply.status < 300;

// When the API does not see this site's exact origin it answers the phone's
// way: the token in the body and no cookie. Such a reply is never a sign-in
// here, and the token is never kept.
const carriesSecret = (reply: Reply) =>
  field(reply.body, "token") !== undefined ||
  field(reply.body, "trustKey") !== undefined;

const hasUser = (reply: Reply) =>
  typeof field(field(reply.body, "user"), "username") === "string";

export type LoginOutcome =
  | { kind: "signed_in" }
  | { kind: "code"; challenge: string; emailHint: string; codeSent: boolean }
  | Failed;

/** POST /api/auth/login. */
export function readLogin(reply: Reply): LoginOutcome {
  if (!isOk(reply)) return failed(problemOf(reply));
  if (carriesSecret(reply)) return failed("setup");
  if (field(reply.body, "status") === "mfa_required") {
    const challenge = field(reply.body, "challenge");
    const emailHint = field(reply.body, "emailHint");
    if (typeof challenge !== "string" || typeof emailHint !== "string") {
      return failed("server");
    }
    return {
      kind: "code",
      challenge,
      emailHint,
      codeSent: field(reply.body, "codeSent") === true,
    };
  }
  return hasUser(reply) ? { kind: "signed_in" } : failed("server");
}

/** POST /api/auth/mfa/verify. */
export function readVerify(reply: Reply): { kind: "signed_in" } | Failed {
  if (!isOk(reply)) return failed(problemOf(reply));
  if (carriesSecret(reply)) return failed("setup");
  return hasUser(reply) ? { kind: "signed_in" } : failed("server");
}

export type MeOutcome =
  | { kind: "user"; username: string; email: string | undefined }
  | { kind: "signed_out" }
  | Failed;

/** GET /api/auth/me: the one answer to "am I signed in?". */
export function readMe(reply: Reply): MeOutcome {
  if (isSignedOut(reply)) return { kind: "signed_out" };
  if (!isOk(reply)) return failed(problemOf(reply));
  const username = field(reply.body, "username");
  if (typeof username !== "string") return failed("server");
  const email = field(reply.body, "email");
  return {
    kind: "user",
    username,
    email: typeof email === "string" ? email : undefined,
  };
}

// --- The browser half ------------------------------------------------------

/**
 * The API's address. A production build with nothing set talks to the real
 * API, so a built page never carries a localhost address.
 */
export function apiOrigin(): string {
  const configured: unknown = import.meta.env.PUBLIC_API_ORIGIN;
  if (typeof configured === "string" && configured !== "") return configured;
  return import.meta.env.DEV
    ? "http://localhost:3000"
    : "https://api.ocrecipes.com";
}

/**
 * One API call with the sign-in cookie. Always `fetch` with credentials: a
 * bare `src` or `href` sends the cookie without an `Origin`, and the API
 * refuses that. Never throws: a request that never arrived is `status: 0`.
 */
export async function call(
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
  path: string,
  body?: Record<string, unknown>,
  headers?: Record<string, string>,
): Promise<Reply> {
  try {
    const response = await fetch(`${apiOrigin()}${path}`, {
      method,
      credentials: "include",
      cache: "no-store",
      headers: {
        ...(body ? { "Content-Type": "application/json" } : {}),
        ...headers,
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const parsed: unknown = await response.json().catch(() => null);
    return { status: response.status, body: parsed };
  } catch {
    return { status: 0, body: null };
  }
}
