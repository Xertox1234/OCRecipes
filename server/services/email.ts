import { Resend } from "resend";
import type { CreateEmailOptions, ErrorResponse } from "resend";
import { emailVerificationEnabled } from "../lib/email-config";
import { createServiceLogger } from "../lib/logger";
import { escapeHtml } from "../lib/html-escape";
import { RESET_CODE_TTL_MINUTES } from "@shared/constants/password-reset";
import { CHANGE_CODE_TTL_MINUTES } from "@shared/constants/password-change";
import { MFA_EMAIL_CODE_TTL_MINUTES } from "@shared/constants/mfa";
import {
  RECIPE_REPORT_REASONS,
  type RecipeReportReason,
} from "@shared/constants/recipe-report";

const logger = createServiceLogger("email");

// Per-attempt cap on a single `resend.emails.send()`. The Resend SDK exposes no
// AbortSignal/timeout, so a slow send would otherwise linger as a multi-minute
// background promise; Promise.race against this timeout bounds the *orchestration
// promise* (the underlying HTTP socket can't be aborted and keeps draining, but
// our awaited promise resolves on schedule).
const SEND_TIMEOUT_MS = 8_000;
// Bounded retry on transient failures. MAX_RETRIES extra attempts after the
// first, so up to MAX_RETRIES + 1 sends total. Worst-case orchestration lifetime
// stays well under a minute: (MAX_RETRIES + 1) * SEND_TIMEOUT_MS + the backoff
// sum below ≈ 24s + 3s = 27s (the 3s is the 429 backoff sum, 1000 + 2000).
const MAX_RETRIES = 2;
// Backoff base before a transient (network / 5xx) retry, doubled per attempt
// (500ms, 1000ms). A 429 (rate_limit_exceeded) backs off distinctly with a
// longer base so we don't immediately re-hit the limit (1000ms, 2000ms).
const TRANSIENT_BACKOFF_BASE_MS = 500;
const RATE_LIMIT_BACKOFF_BASE_MS = 1_000;

// Resend error names that are worth retrying. A 429 backs off distinctly; 5xx /
// generic application errors are transient. Validation / auth / quota errors are
// terminal — retrying can't fix them, so they fall through and are logged once.
const RETRYABLE_ERROR_NAMES = new Set<ErrorResponse["name"]>([
  "rate_limit_exceeded",
  "internal_server_error",
  "application_error",
]);

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Send one email via Resend with a per-attempt timeout and a bounded, 429-aware
 * retry/backoff. The SDK returns `{ data, error }` (it does not throw on API
 * errors) and accepts no AbortSignal, so we Promise.race each attempt against a
 * timeout and inspect `error.name`.
 *
 * Returns the final `ErrorResponse | null` so callers preserve their existing
 * `logger.error({ err: toError(error) }, ...)` line: `null` on success, the last
 * error (real or synthesized for a timeout/network failure) on exhaustion.
 */
async function sendWithRetry(
  resend: Resend,
  payload: CreateEmailOptions,
): Promise<ErrorResponse | null> {
  let lastError: ErrorResponse | null = null;

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      // Promise.race attaches a rejection handler to `send` synchronously, so a
      // send that rejects after the timeout already won is still considered
      // handled — no separate .catch() is needed to avoid an unhandledRejection.
      const { error } = await Promise.race([
        resend.emails.send(payload),
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error("resend send timed out")),
            SEND_TIMEOUT_MS,
          );
        }),
      ]);

      if (!error) return null; // success
      lastError = error;
      if (!RETRYABLE_ERROR_NAMES.has(error.name)) return error; // terminal
      if (attempt < MAX_RETRIES) {
        const base =
          error.name === "rate_limit_exceeded"
            ? RATE_LIMIT_BACKOFF_BASE_MS
            : TRANSIENT_BACKOFF_BASE_MS;
        await sleep(base * 2 ** attempt);
      }
    } catch (err) {
      // A rejected promise (network failure or the race timeout) — synthesize a
      // terminal-shaped error so the caller can log it, and retry transiently.
      lastError = {
        message: err instanceof Error ? err.message : String(err),
        name: "application_error",
        statusCode: null,
      };
      if (attempt < MAX_RETRIES) {
        await sleep(TRANSIENT_BACKOFF_BASE_MS * 2 ** attempt);
      }
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  return lastError;
}

/**
 * A real Error for a Resend failure, logged under `err` beside the raw
 * `resendError` fields. The raw object stays the log's source of truth (it
 * is not a JS Error; `toError` would flatten it to "[object Object]"), but
 * error-reporter.ts's pinoIntegration turns a logger.error into a Sentry
 * EXCEPTION only when `err` holds an Error — otherwise it is a bare message
 * with no stack or provider fields (and scrubEvent drops `resendError` from
 * the event). name + statusCode fingerprint the event; Resend's free-text
 * message stays in the log only, so nothing recipient-derived leaves the box.
 */
function resendFailure(error: ErrorResponse): Error {
  const failure = new Error(
    `resend ${error.name} (${String(error.statusCode)})`,
  );
  failure.name = "ResendError";
  return failure;
}

const APP_URL = process.env.EMAIL_VERIFY_BASE_URL ?? "https://ocrecipes.com";
const EMAIL_FROM =
  process.env.EMAIL_FROM ?? "OCRecipes <noreply@ocrecipes.com>";

// In-service per-recipient throttle. The signup-attempt notice has no endpoint
// of its own, so the per-IP register limiter cannot cap how many emails a
// victim's inbox receives. This sliding window is THE per-recipient cap for
// outbound mail, regardless of entry point, in two buckets. "general" (signup +
// finish-signup notices, verification) is the original shared 5/hour cap. "account-security"
// (reset code + password-changed notice) is separate: register is limited per
// IP only, so anyone who knows an address could otherwise drain the shared
// bucket with signup notices and silently swallow a reset code or the security
// notice. The route + DB issuance caps keep this bucket well under 10.
// "signed-in" (the change-password code) holds mail only a signed-in session
// can trigger: reset codes are attacker-triggered and a fixed 24 h window lets
// 11 land in minutes across its edge (over this bucket's 10), so sharing
// their bucket would let a stranger silence the owner's code
// (change-password security review).
const RECIPIENT_WINDOW_MS = 60 * 60 * 1000;
type SendBucket =
  | "general"
  | "account-security"
  | "signed-in"
  | "sign-in-code"
  | "recipe-report";
const BUCKET_CAPS: Record<SendBucket, number> = {
  general: 5,
  "account-security": 10,
  "signed-in": 10,
  // Two-step codes: their own budget, so no other mail can starve sign-in.
  "sign-in-code": 10,
  // Mail to us: one person can report many recipes, so a flood must stop here.
  "recipe-report": 10,
};
// Sweep fully-expired keys once the map grows past this many recipients. A
// recipient touched once and never again (the enumeration case) is otherwise
// never revisited, so delete-on-empty alone cannot bound the key set — the sweep
// is what evicts those stale keys. Expiry-based only: an active key is never
// evicted, so the per-recipient cap is unchanged.
const RECIPIENT_SWEEP_THRESHOLD = 1000;
const recipientSends = new Map<string, number[]>();

function sweepExpired(now: number): void {
  for (const [key, times] of recipientSends) {
    if (times.every((t) => now - t >= RECIPIENT_WINDOW_MS)) {
      recipientSends.delete(key);
    }
  }
}

// The "general" key stays the bare lowercased email (unchanged from before the
// buckets existed); other buckets are prefixed so they never share a window.
function bucketKey(email: string, bucket: SendBucket): string {
  const lower = email.toLowerCase();
  return bucket === "general" ? lower : `${bucket}:${lower}`;
}

function canSendTo(email: string, bucket: SendBucket = "general"): boolean {
  const now = Date.now();
  if (recipientSends.size > RECIPIENT_SWEEP_THRESHOLD) sweepExpired(now);
  const key = bucketKey(email, bucket);
  const times = (recipientSends.get(key) ?? []).filter(
    (t) => now - t < RECIPIENT_WINDOW_MS,
  );
  if (times.length === 0) {
    // Window fully expired (or no prior sends) — drop the stale key rather than
    // leaving an empty array behind, then re-add below only if we send.
    recipientSends.delete(key);
  }
  if (times.length >= BUCKET_CAPS[bucket]) {
    recipientSends.set(key, times);
    return false;
  }
  times.push(now);
  recipientSends.set(key, times);
  return true;
}

// Lazy singleton: the SDK client (and its internal HTTP client) is built once on
// first use and reused for all subsequent sends. The key is captured at first
// construction, so rotating RESEND_API_KEY requires a process restart to take
// effect — fine under the deploy-restarts-the-process model. emailVerificationEnabled()
// still live-reads the env on every send, so the on/off gate stays current.
let _resend: Resend | null = null;
function client(): Resend | null {
  const key = process.env.RESEND_API_KEY;
  if (!key) return null;
  return (_resend ??= new Resend(key));
}

/**
 * Names the account (`username`): the link can reach an inbox whose owner never
 * signed up — a squatter's sign-up or resend sends it — so the recipient must be
 * able to tell the account isn't theirs (auth audit 2026-10-10 M4).
 */
export async function sendVerificationEmail(
  to: string,
  token: string,
  username: string,
): Promise<void> {
  const resend = client();
  if (!resend || !emailVerificationEnabled()) return;
  if (!canSendTo(to)) {
    logger.warn("verification email throttled (per-recipient cap)");
    return;
  }
  const url = `${APP_URL}/verify-email?token=${encodeURIComponent(token)}`;
  const error = await sendWithRetry(resend, {
    from: EMAIL_FROM,
    to,
    subject: "Verify your email for OCRecipes",
    html: `<p>Welcome to OCRecipes! Confirm this email address for the account <strong>${escapeHtml(username)}</strong> to finish setting it up.</p>
<p><a href="${url}">Verify my email</a></p>
<p>This link expires in 24 hours. If you didn't create this account, ignore this email and don't open the link — the account stays unconfirmed.</p>`,
  });
  // Log the Resend ErrorResponse fields directly ({name, message, statusCode}).
  // It is NOT a JS Error, so `toError(error)` would flatten it to the useless
  // string "[object Object]" and eat the real reason.
  if (error)
    logger.error(
      { resendError: error, err: resendFailure(error) },
      "verification email failed",
    );
}

/**
 * Someone signed up with an address that already has an UNFINISHED (unverified)
 * account. A verify link here would verify whoever registered it first —
 * possibly a squatter holding their own password — so the inbox owner is sent
 * to Forgot password, which replaces the password AND verifies (auth audit
 * 2026-10-10 M4). No link, no code, no username: nothing to act on blindly.
 */
export async function sendFinishSignupNotice(to: string): Promise<void> {
  const resend = client();
  if (!resend || !emailVerificationEnabled()) return;
  // The general bucket, like the signup-attempt notice: register is limited
  // per IP only, so spending the account-security bucket here would let anyone
  // starve the very reset code this notice points to.
  if (!canSendTo(to)) {
    logger.warn("finish-signup notice throttled (per-recipient cap)");
    return;
  }
  const error = await sendWithRetry(resend, {
    from: EMAIL_FROM,
    to,
    subject: "Finish setting up your OCRecipes account",
    html: `<p>Someone — probably you — tried to sign up for OCRecipes with this email address. It already belongs to an account that was never finished.</p>
<p>To finish it, open OCRecipes, tap <strong>Forgot password</strong> on the sign-in screen, and enter this email address. You'll get a code to choose your password, and the account will be confirmed.</p>
<p>If this wasn't you, you can ignore this email — nothing changes.</p>`,
  });
  if (error)
    logger.error(
      { resendError: error, err: resendFailure(error) },
      "finish-signup notice failed",
    );
}

export async function sendSignupAttemptNotice(
  to: string,
  username: string,
): Promise<void> {
  const resend = client();
  if (!resend || !emailVerificationEnabled()) return;
  if (!canSendTo(to)) {
    logger.warn("signup-attempt notice throttled (per-recipient cap)");
    return;
  }
  const error = await sendWithRetry(resend, {
    from: EMAIL_FROM,
    to,
    subject: "Someone tried to sign up with your email",
    html: `<p>Someone just tried to create an OCRecipes account with this email address, but you already have one.</p>
<p>Your username is <strong>${escapeHtml(username)}</strong>. You can also sign in with this email address.</p>
<p>If this was you, simply <a href="${APP_URL}">log in</a> instead. Forgot your password? Use "Forgot password?" on the sign-in screen. If it wasn't you, no action is needed — no account was created.</p>`,
  });
  if (error)
    logger.error(
      { resendError: error, err: resendFailure(error) },
      "signup-attempt notice failed",
    );
}

export async function sendPasswordResetCode(
  to: string,
  code: string,
): Promise<void> {
  const resend = client();
  if (!resend || !emailVerificationEnabled()) return;
  if (!canSendTo(to, "account-security")) {
    // Never log the code or the recipient (privacy audit 2026-11-10, M12).
    logger.warn("reset code throttled (account-security cap)");
    return;
  }
  const error = await sendWithRetry(resend, {
    from: EMAIL_FROM,
    to,
    subject: "Your OCRecipes password reset code",
    html: `<p>Use this code to reset your OCRecipes password:</p>
<p style="font-size:28px;font-weight:bold;letter-spacing:6px">${escapeHtml(code)}</p>
<p>It expires in ${RESET_CODE_TTL_MINUTES} minutes. If you requested more than one code, use the one in the most recent email.</p>
<p>If you didn't ask to reset your password, you can ignore this email — your password hasn't changed.</p>`,
  });
  // Log only the Resend error — the payload (which holds the code) never.
  if (error)
    logger.error(
      { resendError: error, err: resendFailure(error) },
      "reset code email failed",
    );
}

/**
 * The code for a signed-in password change (change-password spec §4.1). Only
 * a signed-in session can trigger it, so it has the "signed-in" bucket to
 * itself: the account-security bucket also carries reset codes, which anyone
 * who knows the address can trigger.
 */
export async function sendPasswordChangeCode(
  to: string,
  code: string,
): Promise<void> {
  const resend = client();
  if (!resend || !emailVerificationEnabled()) return;
  if (!canSendTo(to, "signed-in")) {
    // Never log the code or the recipient (privacy audit 2026-11-10, M12).
    logger.warn("change-password code throttled (signed-in cap)");
    return;
  }
  const error = await sendWithRetry(resend, {
    from: EMAIL_FROM,
    to,
    subject: "Your OCRecipes code to change your password",
    html: `<p>Use this code in the app to change your OCRecipes password:</p>
<p style="font-size:28px;font-weight:bold;letter-spacing:6px">${escapeHtml(code)}</p>
<p>It expires in ${CHANGE_CODE_TTL_MINUTES} minutes. If you requested more than one code, use the one in the most recent email.</p>
<p>If you didn't ask for this, someone may be signed in to your account. Don't share the code, and contact <a href="mailto:support@ocrecipes.com">support@ocrecipes.com</a>.</p>`,
  });
  // Log only the Resend error — the payload (which holds the code) never.
  if (error)
    logger.error(
      { resendError: error, err: resendFailure(error) },
      "change-password code email failed",
    );
}

/**
 * Two-step code for signing in, setting two-step up, or a signed-in action
 * (owner ruling 4, 2026-10-12). The code is in the subject so it shows in the
 * notification and iOS can offer it above the keyboard.
 */
export async function sendSignInCode(to: string, code: string): Promise<void> {
  const resend = client();
  if (!resend || !emailVerificationEnabled()) return;
  if (!canSendTo(to, "sign-in-code")) {
    // Never log the code or the recipient (privacy audit 2026-11-10, M12).
    logger.warn("two-step code throttled (sign-in-code cap)");
    return;
  }
  const safe = escapeHtml(code);
  const error = await sendWithRetry(resend, {
    from: EMAIL_FROM,
    to,
    subject: `Your OCRecipes code is ${safe}`,
    html: `<p>Your OCRecipes code is:</p>
<p style="font-size:28px;font-weight:bold;letter-spacing:6px">${safe}</p>
<p>It expires in ${MFA_EMAIL_CODE_TTL_MINUTES} minutes.</p>
<p>Didn't try to sign in? Someone may know your password — change your password in the app, and don't share this code.</p>`,
  });
  // Log only the Resend error — the payload (which holds the code) never.
  if (error)
    logger.error(
      { resendError: error, err: resendFailure(error) },
      "two-step code email failed",
    );
}

const PROVIDER_LABELS = { google: "Google", apple: "Apple" } as const;

/**
 * `connected` lists the Google/Apple sign-ins a reset left in place (owner
 * ruling 2026-10-11, auth audit M1): a reset keeps them, so the notice names
 * them for the owner to spot one an attacker linked.
 */
export async function sendPasswordChangedNotice(
  to: string,
  username: string,
  connected: readonly string[] = [],
): Promise<void> {
  const resend = client();
  if (!resend || !emailVerificationEnabled()) return;
  if (!canSendTo(to, "account-security")) {
    logger.warn("password-changed notice throttled (account-security cap)");
    return;
  }
  const error = await sendWithRetry(resend, {
    from: EMAIL_FROM,
    to,
    subject: "Your OCRecipes password was changed",
    html: `<p>The password for your OCRecipes account <strong>${escapeHtml(username)}</strong> was just changed, and every device was signed out.</p>
<p>If this was you, there's nothing else to do.</p>
${connectedSignInsParagraph(connected)}<p>If this wasn't you, contact <a href="mailto:support@ocrecipes.com">support@ocrecipes.com</a> right away.</p>`,
  });
  if (error)
    logger.error(
      { resendError: error, err: resendFailure(error) },
      "password-changed notice failed",
    );
}

function isLabelledProvider(p: string): p is keyof typeof PROVIDER_LABELS {
  return Object.hasOwn(PROVIDER_LABELS, p);
}

function connectedSignInsParagraph(connected: readonly string[]): string {
  const known = connected.filter(isLabelledProvider);
  if (known.length === 0) return "";
  const names = known.map((p) => PROVIDER_LABELS[p]).join(" and ");
  return `<p>${names} sign-in is still connected to this account. If you didn't connect it, remove it in Profile → Sign-in methods.</p>
`;
}

export type TwoFactorNoticeKind = "enabled" | "disabled" | "locked";

const TWO_FACTOR_NOTICES: Record<
  TwoFactorNoticeKind,
  { subject: string; first: (user: string) => string }
> = {
  enabled: {
    subject: "Two-step verification is on",
    first: (u) =>
      `Two-step verification was turned on for your OCRecipes account <strong>${u}</strong>, and other devices were signed out.`,
  },
  disabled: {
    subject: "Two-step verification is off",
    first: (u) =>
      `Two-step verification was turned off for <strong>${u}</strong>, and every device was signed out.`,
  },
  locked: {
    subject: "Several wrong two-step codes",
    first: (u) =>
      `Several wrong two-step verification codes were entered for <strong>${u}</strong>. If this wasn't you, change your password.`,
  },
};

/** Account-security notice for a two-step verification change. */
export async function sendTwoFactorNotice(
  to: string,
  username: string,
  kind: TwoFactorNoticeKind,
): Promise<void> {
  const resend = client();
  if (!resend || !emailVerificationEnabled()) return;
  if (!canSendTo(to, "account-security")) {
    logger.warn({ kind }, "two-step notice throttled (account-security cap)");
    return;
  }
  const notice = TWO_FACTOR_NOTICES[kind];
  const error = await sendWithRetry(resend, {
    from: EMAIL_FROM,
    to,
    subject: notice.subject,
    html: `<p>${notice.first(escapeHtml(username))}</p>
<p>If this was you, there's nothing else to do.</p>
<p>If this wasn't you, contact <a href="mailto:support@ocrecipes.com">support@ocrecipes.com</a> right away.</p>`,
  });
  if (error)
    logger.error(
      { resendError: error, err: resendFailure(error), kind },
      "two-step notice failed",
    );
}

const EMAIL_CHANGE_NOTICES = {
  requested: {
    subject: "Your OCRecipes email is being changed",
    first: (u: string, to: string) =>
      `A change of the email for <strong>${u}</strong> to <strong>${to}</strong> was asked for. It takes effect when the link sent to the new address is opened.`,
  },
  changed: {
    subject: "Your OCRecipes email was changed",
    first: (u: string, to: string) =>
      `The email for <strong>${u}</strong> was changed to <strong>${to}</strong>. Password reset codes now go there, not here.`,
  },
} as const;

/**
 * Account-security notice to the PREVIOUS address (auth audit 2026-10-10 L4):
 * moving the email moves account recovery, so the old inbox hears when a
 * change is staged and when it commits. Only a signed-in session that
 * re-proved the password (and second factor) can trigger either, so the
 * account-security bucket is safe here; staging is capped at 5/h per user.
 */
export async function sendEmailChangeNotice(
  to: string,
  username: string,
  newEmail: string,
  kind: keyof typeof EMAIL_CHANGE_NOTICES,
): Promise<void> {
  const resend = client();
  if (!resend || !emailVerificationEnabled()) return;
  if (!canSendTo(to, "account-security")) {
    logger.warn(
      { kind },
      "email-change notice throttled (account-security cap)",
    );
    return;
  }
  const notice = EMAIL_CHANGE_NOTICES[kind];
  const error = await sendWithRetry(resend, {
    from: EMAIL_FROM,
    to,
    subject: notice.subject,
    html: `<p>${notice.first(escapeHtml(username), escapeHtml(newEmail))}</p>
<p>If this was you, there's nothing else to do.</p>
<p>If this wasn't you, contact <a href="mailto:support@ocrecipes.com">support@ocrecipes.com</a> right away.</p>`,
  });
  if (error)
    logger.error(
      { resendError: error, err: resendFailure(error), kind },
      "email-change notice failed",
    );
}

const SUPPORT_EMAIL = "support@ocrecipes.com";

const reasonLabel = (id: RecipeReportReason): string =>
  RECIPE_REPORT_REASONS.find((r) => r.id === id)?.label ?? id;

// The page behind it is server/routes/recipe-review.ts. The token is a JWT, so
// it needs no URL encoding.
const reviewLink = (token: string): string =>
  `<a href="${APP_URL}/recipe-review?token=${escapeHtml(token)}">Review this recipe</a>`;

/**
 * Tells us a shared recipe was reported. Never names the reporter (the privacy
 * page says so). True only when the email was sent: over the cap, or after a
 * failure, the report waits for sendRecipeReportSummaryEmail.
 */
export async function sendRecipeReportEmail(report: {
  recipeId: number;
  title: string;
  reason: RecipeReportReason;
  reviewToken: string;
}): Promise<boolean> {
  const resend = client();
  if (!resend || !emailVerificationEnabled()) return false;
  const { recipeId } = report;
  if (!canSendTo(SUPPORT_EMAIL, "recipe-report")) {
    logger.warn({ recipeId }, "recipe report email throttled");
    return false;
  }
  const reason = reasonLabel(report.reason);
  const error = await sendWithRetry(resend, {
    from: EMAIL_FROM,
    to: SUPPORT_EMAIL,
    subject: `Recipe reported: ${reason}`,
    html: `<p>Someone reported a shared recipe.</p>
<p>Recipe: <strong>${escapeHtml(report.title)}</strong> (recipe ${recipeId})<br>Reason: ${escapeHtml(reason)}</p>
<p>${reviewLink(report.reviewToken)}</p>
<p>The link works for 90 days. Don't forward this email: anyone with the link can take the recipe down or put it back.</p>
<p>At most ${BUCKET_CAPS["recipe-report"]} of these are sent an hour. Any more arrive in one hourly summary.</p>`,
  });
  if (error)
    logger.error(
      { resendError: error, err: resendFailure(error), recipeId },
      "recipe report email failed",
    );
  return !error;
}

export interface RecipeReportSummaryEntry {
  recipeId: number;
  title: string;
  reports: readonly { reason: RecipeReportReason; count: number }[];
  reviewToken: string;
}

/**
 * One email for the reports no single alert covered. Not in a send bucket: only
 * the hourly job calls it, and the single alerts' cap must not stop it. True
 * only when it was sent.
 */
export async function sendRecipeReportSummaryEmail(
  recipes: readonly RecipeReportSummaryEntry[],
): Promise<boolean> {
  const resend = client();
  if (!resend || !emailVerificationEnabled()) return false;
  const items = recipes
    .map((r) => {
      const reasons = r.reports
        .map((x) => `${reasonLabel(x.reason)} (${x.count})`)
        .join(", ");
      return `<li><strong>${escapeHtml(r.title)}</strong> (recipe ${r.recipeId})<br>${escapeHtml(reasons)}<br>${reviewLink(r.reviewToken)}</li>`;
    })
    .join("\n");
  const error = await sendWithRetry(resend, {
    from: EMAIL_FROM,
    to: SUPPORT_EMAIL,
    subject: `Recipe reports: ${recipes.length} ${recipes.length === 1 ? "recipe" : "recipes"} to review`,
    html: `<p>These reports were not in an earlier email.</p>
<ul>
${items}
</ul>
<p>The links work for 90 days. Don't forward this email: anyone with a link can take that recipe down or put it back.</p>`,
  });
  if (error)
    logger.error(
      {
        resendError: error,
        err: resendFailure(error),
        recipes: recipes.length,
      },
      "recipe report summary email failed",
    );
  return !error;
}

/** Test-only internals — never import from production code. */
export const _testInternals = {
  recipientSends,
  RECIPIENT_WINDOW_MS,
  RECIPIENT_SWEEP_THRESHOLD,
};
