import crypto from "crypto";
import fs from "fs";
import path from "path";
import { z } from "zod";
import {
  SignedDataVerifier,
  Environment,
  VerificationException,
  VerificationStatus,
} from "@apple/app-store-server-library";
import type { JWSTransactionDecodedPayload } from "@apple/app-store-server-library";
import type { Platform } from "@shared/schemas/subscription";
import { ErrorCode } from "@shared/constants/error-codes";
import { createServiceLogger, toError } from "../lib/logger";
import { reportError } from "../lib/error-reporter";

const log = createServiceLogger("receipt-validation");

export interface ReceiptValidationResult {
  valid: boolean;
  productId?: string;
  expiresAt?: Date;
  /**
   * When this transaction was purchased (Apple `purchaseDate`; unset for
   * Google, whose state is re-read live). Lets a claim tell a re-subscription
   * after a refund/revoke from a replay of the pre-refund receipt.
   */
  purchasedAt?: Date;
  originalTransactionId?: string;
  errorCode?: string;
}

// --- Credential detection ---

const HAS_APPLE_CREDENTIALS = !!(
  process.env.APPLE_ISSUER_ID &&
  process.env.APPLE_KEY_ID &&
  process.env.APPLE_PRIVATE_KEY
);

const HAS_GOOGLE_CREDENTIALS = !!(
  process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL &&
  process.env.GOOGLE_SERVICE_ACCOUNT_KEY
);

/**
 * Stub mode requires explicit opt-in via RECEIPT_VALIDATION_STUB=true AND
 * no platform credentials configured. This prevents accidental auto-approve
 * in non-production environments.
 */
export const STUB_MODE =
  process.env.RECEIPT_VALIDATION_STUB === "true" &&
  !HAS_APPLE_CREDENTIALS &&
  !HAS_GOOGLE_CREDENTIALS;

/** Play API statuses meaning the purchase token itself is unusable (permanent). */
const PLAY_PERMANENT_TOKEN_STATUSES = new Set([400, 404, 410]);

/** Timeout for outbound API requests to the stores (10 seconds). */
export const FETCH_TIMEOUT_MS = 10_000;

/**
 * Validate a purchase receipt from the appropriate platform store.
 *
 * When credentials are not configured for any platform, falls back to stub mode:
 * - Development: auto-approves with a 1-year expiry
 * - Production: rejects with NOT_IMPLEMENTED
 *
 * When credentials are partially configured (e.g. Apple only), requests for
 * the unconfigured platform return PLATFORM_NOT_CONFIGURED.
 */
export async function validateReceipt(
  receipt: string,
  platform: Platform,
  productId?: string,
): Promise<ReceiptValidationResult> {
  if (STUB_MODE) {
    if (process.env.NODE_ENV === "production") {
      log.error(
        "receipt validation is stubbed in production — rejecting. Configure Apple/Google credentials to enable.",
      );
      return { valid: false, errorCode: "NOT_IMPLEMENTED" };
    }
    log.warn("receipt validation is stubbed — auto-approving in dev");
    const expiresAt = new Date();
    expiresAt.setFullYear(expiresAt.getFullYear() + 1);
    // Derive a stable-per-receipt id so the dev stub still exercises the
    // anti-sharing binding (a different receipt → a different id; the same
    // receipt replayed by a second account → a collision).
    const originalTransactionId = `stub-${crypto
      .createHash("sha256")
      .update(receipt)
      .digest("hex")
      .slice(0, 24)}`;
    return { valid: true, expiresAt, originalTransactionId };
  }

  if (platform === "ios") {
    if (!HAS_APPLE_CREDENTIALS) {
      return { valid: false, errorCode: "PLATFORM_NOT_CONFIGURED" };
    }
    return validateAppleReceipt(receipt, productId);
  }

  if (!HAS_GOOGLE_CREDENTIALS) {
    return { valid: false, errorCode: "PLATFORM_NOT_CONFIGURED" };
  }
  return validateGoogleReceipt(receipt, productId);
}

// --- Apple App Store Server API v2 ---

/** Load Apple root CA certificates from disk. */
function loadAppleRootCAs(): Buffer[] {
  const certDir =
    process.env.APPLE_ROOT_CA_DIR || path.join(__dirname, "..", "certs");
  const certFiles = [
    "AppleRootCA-G2.cer",
    "AppleRootCA-G3.cer",
    "AppleIncRootCertificate.cer",
  ];
  return certFiles.map((file) => fs.readFileSync(path.join(certDir, file)));
}

/**
 * The App Store environments this deploy accepts, in the order to ask them.
 * A production deploy also gets sandbox purchases (TestFlight, App Review),
 * so it asks production first and then the sandbox: Apple's documented order.
 * Any other deploy is sandbox-only (and never needs APPLE_APP_ID, which the
 * production verifier requires).
 */
export function appleEnvironments(): readonly Environment[] {
  return process.env.APPLE_ENVIRONMENT === "production"
    ? [Environment.PRODUCTION, Environment.SANDBOX]
    : [Environment.SANDBOX];
}

/** Lazy Apple SignedDataVerifiers, one per environment. */
const appleVerifiers = new Map<Environment, SignedDataVerifier>();

function getAppleVerifier(environment: Environment): SignedDataVerifier {
  const cached = appleVerifiers.get(environment);
  if (cached) return cached;

  const bundleId = process.env.APPLE_BUNDLE_ID;
  if (!bundleId) {
    throw new Error(
      "APPLE_BUNDLE_ID is required when Apple credentials are configured",
    );
  }
  const rawAppId = process.env.APPLE_APP_ID;
  const appAppleId = rawAppId ? Number(rawAppId) : undefined;
  if (appAppleId !== undefined && Number.isNaN(appAppleId)) {
    throw new Error("APPLE_APP_ID must be a numeric value");
  }
  const enableOnlineChecks = true;

  const verifier = new SignedDataVerifier(
    loadAppleRootCAs(),
    enableOnlineChecks,
    environment,
    bundleId,
    appAppleId,
  );
  appleVerifiers.set(environment, verifier);
  return verifier;
}

/** Reset the cached Apple verifiers (exported for test isolation). */
export function resetAppleVerifier(): void {
  appleVerifiers.clear();
}

/**
 * Run `verify` with each accepted environment's verifier in turn, moving on
 * only on a verdict in `moveOnFor` — by default, signed for another
 * environment. The verifier checks the signature chain before anything else,
 * so only a payload Apple really signed reaches the next one, which runs all
 * its own checks again. Any other failure, or the last environment's, is
 * thrown as it came.
 */
async function withAppleVerifier<T>(
  verify: (verifier: SignedDataVerifier) => Promise<T>,
  moveOnFor: readonly VerificationStatus[] = [
    VerificationStatus.INVALID_ENVIRONMENT,
  ],
): Promise<T> {
  let lastMiss: unknown;
  for (const environment of appleEnvironments()) {
    try {
      return await verify(getAppleVerifier(environment));
    } catch (err) {
      if (
        !(err instanceof VerificationException) ||
        !moveOnFor.includes(err.status)
      ) {
        throw err;
      }
      lastMiss = err;
    }
  }
  throw lastMiss;
}

/** Map Apple VerificationStatus codes to our error codes. */
function mapVerificationError(status: VerificationStatus): string {
  switch (status) {
    case VerificationStatus.INVALID_APP_IDENTIFIER:
      return "BUNDLE_MISMATCH";
    case VerificationStatus.INVALID_ENVIRONMENT:
      return "INVALID_ENVIRONMENT";
    case VerificationStatus.INVALID_CERTIFICATE:
      return "INVALID_CERTIFICATE";
    // Apple's online (OCSP) check could not be completed — an outage, not a
    // bad receipt; the client keeps the transaction and retries.
    case VerificationStatus.RETRYABLE_VERIFICATION_FAILURE:
      return "STORE_API_ERROR";
    default:
      return "INVALID_RECEIPT";
  }
}

async function validateAppleReceipt(
  receipt: string,
  expectedProductId?: string,
): Promise<ReceiptValidationResult> {
  let payload: JWSTransactionDecodedPayload;
  try {
    payload = await withAppleVerifier((verifier) =>
      verifier.verifyAndDecodeTransaction(receipt),
    );
  } catch (err) {
    if (err instanceof VerificationException) {
      const errorCode = mapVerificationError(err.status);
      log.error(
        { status: VerificationStatus[err.status] },
        "Apple receipt verification failed",
      );
      return { valid: false, errorCode };
    }
    // Not a verdict on the receipt (a network failure, a missing
    // APPLE_BUNDLE_ID, an unreadable root CA): answer "store unavailable" so
    // the client keeps the transaction, and report it — every Apple purchase
    // fails here until it is fixed. One Error object for both: Sentry skips an
    // object it already captured.
    const error = toError(err);
    log.error({ err: error }, "Apple receipt verification error");
    reportError(error, "apple-receipt-verification");
    return { valid: false, errorCode: "STORE_API_ERROR" };
  }

  if (expectedProductId && payload.productId !== expectedProductId) {
    return { valid: false, errorCode: "PRODUCT_MISMATCH" };
  }

  if (payload.revocationDate) {
    return { valid: false, errorCode: ErrorCode.TRANSACTION_REVOKED };
  }

  const purchasedAt =
    payload.purchaseDate !== undefined
      ? new Date(payload.purchaseDate)
      : undefined;

  if (payload.expiresDate) {
    const expiresAt = new Date(payload.expiresDate);
    if (expiresAt.getTime() < Date.now()) {
      return { valid: false, errorCode: "SUBSCRIPTION_EXPIRED" };
    }
    return {
      valid: true,
      productId: payload.productId,
      expiresAt,
      purchasedAt,
      originalTransactionId: payload.originalTransactionId,
    };
  }

  // Non-subscription purchase (no expiry) — valid
  return {
    valid: true,
    productId: payload.productId,
    purchasedAt,
    originalTransactionId: payload.originalTransactionId,
  };
}

/** Normalized App Store Server Notification V2 (the fields the webhook needs). */
export interface AppleNotification {
  notificationType: string;
  subtype?: string;
  notificationUUID?: string;
  /** Stable subscription key — present for transaction-bearing notifications. */
  originalTransactionId?: string;
  /** The signed transaction's expiresDate (a renewal carries the new one). */
  expiresAt?: Date;
  /** The signed transaction's purchaseDate. */
  purchasedAt?: Date;
  /** True when the signed transaction carries a revocationDate. */
  revoked?: boolean;
  /** The signed transaction's revocationDate (the store's refund/revoke time). */
  revokedAt?: Date;
  /** The notification's signedDate (when Apple signed this notification). */
  signedAt?: Date;
}

/**
 * Verify + decode an App Store Server Notification V2. Reuses the same
 * `SignedDataVerifier`s as receipt validation — the JWS signature chaining to
 * an Apple Root CA IS the authentication. A production deploy also accepts a
 * sandbox notification, so a sandbox purchase it granted still gets its
 * renewals and refunds; the signed transaction inside is read by the verifier
 * that accepted the notification. Apple leaves appAppleId out of a sandbox
 * notification and the library checks the app id before the environment, so
 * the production verifier refuses one as INVALID_APP_IDENTIFIER: that verdict
 * moves on too. The sandbox verifier still checks the bundle id and the
 * environment itself. Throws on an unverifiable payload.
 */
export async function verifyAppleNotification(
  signedPayload: string,
): Promise<AppleNotification> {
  const { verifier, decoded } = await withAppleVerifier(
    async (v) => ({
      verifier: v,
      decoded: await v.verifyAndDecodeNotification(signedPayload),
    }),
    [
      VerificationStatus.INVALID_ENVIRONMENT,
      VerificationStatus.INVALID_APP_IDENTIFIER,
    ],
  );

  let originalTransactionId: string | undefined;
  let expiresAt: Date | undefined;
  let purchasedAt: Date | undefined;
  let revoked: boolean | undefined;
  let revokedAt: Date | undefined;
  if (decoded.data?.signedTransactionInfo) {
    const txInfo = await verifier.verifyAndDecodeTransaction(
      decoded.data.signedTransactionInfo,
    );
    originalTransactionId = txInfo.originalTransactionId;
    expiresAt =
      txInfo.expiresDate !== undefined
        ? new Date(txInfo.expiresDate)
        : undefined;
    purchasedAt =
      txInfo.purchaseDate !== undefined
        ? new Date(txInfo.purchaseDate)
        : undefined;
    revoked = txInfo.revocationDate !== undefined;
    revokedAt =
      txInfo.revocationDate !== undefined
        ? new Date(txInfo.revocationDate)
        : undefined;
  }

  return {
    notificationType: String(decoded.notificationType ?? ""),
    subtype: decoded.subtype ? String(decoded.subtype) : undefined,
    notificationUUID: decoded.notificationUUID,
    originalTransactionId,
    expiresAt,
    purchasedAt,
    revoked,
    revokedAt,
    signedAt:
      decoded.signedDate !== undefined
        ? new Date(decoded.signedDate)
        : undefined,
  };
}

// --- Google Play Developer API v3 ---

/** Module-level cache for the Google OAuth access token. */
let googleAccessToken: string | null = null;
let googleTokenExpiresAt = 0;

const googleOAuthResponseSchema = z.object({
  access_token: z.string(),
  expires_in: z.number(),
});

const googleSubscriptionResponseSchema = z.object({
  subscriptionState: z.string().optional(),
  lineItems: z
    .array(
      z.object({
        productId: z.string().optional(),
        expiryTime: z.string().optional(),
      }),
    )
    .optional(),
});

/** The token exchange in flight, shared by concurrent callers. */
let googleTokenRequest: Promise<string> | null = null;

/**
 * A cached Google OAuth access token, or one exchange shared by every caller
 * that arrives while it runs (single-flight). A failed exchange is not cached:
 * the next caller starts a new one.
 */
function getGoogleAccessToken(): Promise<string> {
  if (googleAccessToken && Date.now() < googleTokenExpiresAt) {
    return Promise.resolve(googleAccessToken);
  }
  if (!googleTokenRequest) {
    googleTokenRequest = fetchGoogleAccessToken().finally(() => {
      googleTokenRequest = null;
    });
  }
  return googleTokenRequest;
}

/**
 * Build a JWT for Google service account authentication and exchange it
 * for an OAuth2 access token. Caches the token until expiry.
 */
async function fetchGoogleAccessToken(): Promise<string> {
  const email = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL!;
  const privateKeyPem = process.env.GOOGLE_SERVICE_ACCOUNT_KEY!.replace(
    /\\n/g,
    "\n",
  );

  const now = Math.floor(Date.now() / 1000);
  const header = { alg: "RS256", typ: "JWT" };
  const payload = {
    iss: email,
    scope: "https://www.googleapis.com/auth/androidpublisher",
    aud: "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3600,
  };

  const encode = (obj: object) =>
    Buffer.from(JSON.stringify(obj)).toString("base64url").replace(/=+$/, "");

  const signingInput = `${encode(header)}.${encode(payload)}`;

  const sign = crypto.createSign("RSA-SHA256");
  sign.update(signingInput);
  const signature = sign.sign(privateKeyPem, "base64url").replace(/=+$/, "");

  const jwt = `${signingInput}.${signature}`;

  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: `grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer&assertion=${jwt}`,
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });

  if (!response.ok) {
    const text = await response.text();
    log.error(
      { responseBody: text.slice(0, 200) },
      "Google OAuth token exchange failed",
    );
    throw new Error("Failed to obtain Google access token");
  }

  const raw = await response.json();
  const parsed = googleOAuthResponseSchema.safeParse(raw);
  if (!parsed.success) {
    log.warn(
      { zodErrors: parsed.error.flatten() },
      "unexpected Google OAuth response shape",
    );
    throw new Error("Invalid Google OAuth response");
  }

  // Cache with 5-minute buffer before actual expiry
  googleAccessToken = parsed.data.access_token;
  googleTokenExpiresAt = Date.now() + (parsed.data.expires_in - 300) * 1000;

  return googleAccessToken;
}

/** Reset the cached Google token (exported for testing). */
export function resetGoogleTokenCache(): void {
  googleAccessToken = null;
  googleTokenExpiresAt = 0;
  googleTokenRequest = null;
}

async function validateGoogleReceipt(
  purchaseToken: string,
  expectedProductId?: string,
): Promise<ReceiptValidationResult> {
  const packageName = process.env.GOOGLE_PACKAGE_NAME;
  if (!packageName) {
    return { valid: false, errorCode: "PLATFORM_NOT_CONFIGURED" };
  }

  let accessToken: string;
  try {
    accessToken = await getGoogleAccessToken();
  } catch (err) {
    // A rotated/malformed GOOGLE_SERVICE_ACCOUNT_KEY or email fails every
    // Android purchase here; log + report so it is told apart from an outage.
    // One Error object for both: Sentry skips an object it already captured.
    const error = toError(err);
    log.error({ err: error }, "Google access token fetch failed");
    reportError(error, "google-access-token");
    return { valid: false, errorCode: "STORE_API_ERROR" };
  }

  const url = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${encodeURIComponent(packageName)}/purchases/subscriptionsv2/tokens/${encodeURIComponent(purchaseToken)}`;

  let response: Response;
  try {
    response = await fetch(url, {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
  } catch (err) {
    log.error({ err: toError(err) }, "Google Play subscription request failed");
    return { valid: false, errorCode: "STORE_API_ERROR" };
  }

  if (!response.ok) {
    const text = await response.text();
    log.error(
      { status: response.status, responseBody: text.slice(0, 200) },
      "Google Play subscription check failed",
    );
    // 400/404/410: Play does not know this token (invalid, foreign or long
    // expired) — permanent, so a retry can never succeed. Everything else
    // (5xx, 429, 401/403 permission) stays transient.
    if (PLAY_PERMANENT_TOKEN_STATUSES.has(response.status)) {
      return { valid: false, errorCode: "PURCHASE_TOKEN_INVALID" };
    }
    return { valid: false, errorCode: "STORE_API_ERROR" };
  }

  const raw = await response.json();
  const parsed = googleSubscriptionResponseSchema.safeParse(raw);
  if (!parsed.success) {
    log.warn(
      { zodErrors: parsed.error.flatten() },
      "unexpected Google subscription response",
    );
    return { valid: false, errorCode: "STORE_API_ERROR" };
  }

  const data = parsed.data;

  const activeStates = [
    "SUBSCRIPTION_STATE_ACTIVE",
    "SUBSCRIPTION_STATE_IN_GRACE_PERIOD",
  ];
  // CANCELED means auto-renew is off, but the user keeps access until the
  // line item's expiryTime (Play Billing "Cancellations"). Entitled only while
  // that expiry is in the future; no expiry fails closed below.
  if (data.subscriptionState === "SUBSCRIPTION_STATE_CANCELED") {
    const expiryMs = Date.parse(data.lineItems?.[0]?.expiryTime ?? "");
    if (Number.isNaN(expiryMs)) {
      return { valid: false, errorCode: "PURCHASE_NOT_ACTIVE" };
    }
    if (expiryMs <= Date.now()) {
      return { valid: false, errorCode: "SUBSCRIPTION_EXPIRED" };
    }
  } else if (
    !data.subscriptionState ||
    !activeStates.includes(data.subscriptionState)
  ) {
    if (data.subscriptionState === "SUBSCRIPTION_STATE_EXPIRED") {
      return { valid: false, errorCode: "SUBSCRIPTION_EXPIRED" };
    }
    return { valid: false, errorCode: "PURCHASE_NOT_ACTIVE" };
  }

  const lineItem = data.lineItems?.[0];
  if (expectedProductId && lineItem?.productId !== expectedProductId) {
    return { valid: false, errorCode: "PRODUCT_MISMATCH" };
  }

  const expiresAt = lineItem?.expiryTime
    ? new Date(lineItem.expiryTime)
    : undefined;

  return {
    valid: true,
    productId: lineItem?.productId,
    expiresAt,
    // Google has no Apple-style originalTransactionId. The purchaseToken is the
    // stable handle both accounts would present, so it serves as the anti-
    // sharing key. It can rotate on resubscribe → a later renewal may create a
    // new row; that is row proliferation, not a sharing hole.
    originalTransactionId: purchaseToken,
  };
}
