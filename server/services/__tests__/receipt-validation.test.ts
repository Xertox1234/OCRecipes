import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { JWSTransactionDecodedPayload } from "@apple/app-store-server-library";
import {
  Environment,
  VerificationStatus,
} from "@apple/app-store-server-library";

// Mock @apple/app-store-server-library. Each verifier passes itself as `this`,
// so a test can tell the production verifier from the sandbox one.
const mockVerifyAndDecodeTransaction = vi.fn();
const mockVerifyAndDecodeNotification = vi.fn();

vi.mock("@apple/app-store-server-library", async () => {
  const actual = await vi.importActual<
    typeof import("@apple/app-store-server-library")
  >("@apple/app-store-server-library");
  return {
    ...actual,
    SignedDataVerifier: class MockSignedDataVerifier {
      environment: unknown;
      constructor(...args: unknown[]) {
        this.environment = args[2];
      }
      verifyAndDecodeTransaction(jws: string) {
        return mockVerifyAndDecodeTransaction.call(this, jws);
      }
      verifyAndDecodeNotification(jws: string) {
        return mockVerifyAndDecodeNotification.call(this, jws);
      }
    },
  };
});

/** The environment of the verifier behind each call of a verifier mock. */
function verifierEnvironments(mock: ReturnType<typeof vi.fn>): unknown[] {
  return mock.mock.contexts.map(
    (ctx) => (ctx as { environment?: unknown }).environment,
  );
}

const { mockLog, mockReportError } = vi.hoisted(() => ({
  mockLog: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
  mockReportError: vi.fn(),
}));
vi.mock("../../lib/logger", async () => {
  const actual =
    await vi.importActual<typeof import("../../lib/logger")>(
      "../../lib/logger",
    );
  return { ...actual, createServiceLogger: () => mockLog };
});
vi.mock("../../lib/error-reporter", () => ({
  reportError: mockReportError,
}));

// Mock fs.readFileSync to avoid needing real cert files in tests
vi.mock("fs", async () => {
  const actual = await vi.importActual<typeof import("fs")>("fs");
  return {
    ...actual,
    default: {
      ...actual,
      readFileSync: vi.fn().mockReturnValue(Buffer.from("mock-cert")),
    },
    readFileSync: vi.fn().mockReturnValue(Buffer.from("mock-cert")),
  };
});

// Mock crypto.createSign to avoid needing a real RSA key in tests.
vi.mock("crypto", async () => {
  const actual = await vi.importActual<typeof import("crypto")>("crypto");
  return {
    ...actual,
    default: {
      ...actual,
      createSign: () => ({
        update: () => {},
        sign: () => "mock-signature",
      }),
    },
    createSign: () => ({
      update: () => {},
      sign: () => "mock-signature",
    }),
  };
});

// --- Helpers ---

/** Future date (1 year from now) as epoch ms. */
const FUTURE_EXPIRY = Date.now() + 365 * 24 * 60 * 60 * 1000;
/** Past date (1 year ago) as epoch ms. */
const PAST_EXPIRY = Date.now() - 365 * 24 * 60 * 60 * 1000;

/**
 * Setup helper for Google validation tests. Re-imports the module with fresh
 * env, resets the token cache, and mocks fetch with the given subscription response.
 * Returns the freshly imported `validateReceipt` function and the fetch spy.
 */
async function setupGoogleTest(subscriptionResponse: object, status = 200) {
  vi.resetModules();
  const mod = await import("../receipt-validation");
  mod.resetGoogleTokenCache();

  const fetchSpy = vi.spyOn(global, "fetch").mockImplementation(async (url) => {
    const urlStr = typeof url === "string" ? url : url.toString();
    if (new URL(urlStr).hostname === "oauth2.googleapis.com") {
      return new Response(
        JSON.stringify({
          access_token: "mock-access-token",
          expires_in: 3600,
        }),
        { status: 200 },
      );
    }
    if (new URL(urlStr).hostname === "androidpublisher.googleapis.com") {
      return new Response(JSON.stringify(subscriptionResponse), { status });
    }
    throw new Error(`Unexpected fetch to ${urlStr}`);
  });

  return { validate: mod.validateReceipt, fetchSpy };
}

// --- Tests ---

describe("Receipt Validation", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.restoreAllMocks();
    mockVerifyAndDecodeTransaction.mockReset();
    mockVerifyAndDecodeNotification.mockReset();
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  describe("stub mode (no credentials)", () => {
    beforeEach(() => {
      delete process.env.APPLE_ISSUER_ID;
      delete process.env.APPLE_KEY_ID;
      delete process.env.APPLE_PRIVATE_KEY;
      delete process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL;
      delete process.env.GOOGLE_SERVICE_ACCOUNT_KEY;
    });

    it("auto-approves in development when RECEIPT_VALIDATION_STUB=true", async () => {
      process.env.NODE_ENV = "development";
      process.env.RECEIPT_VALIDATION_STUB = "true";

      vi.resetModules();
      const { validateReceipt: validate } = await import(
        "../receipt-validation"
      );

      const result = await validate("fake-receipt", "ios");
      expect(result.valid).toBe(true);
      expect(result.expiresAt).toBeDefined();
      expect(result.expiresAt!.getTime()).toBeGreaterThan(Date.now());
    });

    it("does NOT auto-approve when RECEIPT_VALIDATION_STUB is not set", async () => {
      process.env.NODE_ENV = "development";
      delete process.env.RECEIPT_VALIDATION_STUB;

      vi.resetModules();
      const { validateReceipt: validate } = await import(
        "../receipt-validation"
      );

      const result = await validate("fake-receipt", "ios");
      expect(result.valid).toBe(false);
      expect(result.errorCode).toBe("PLATFORM_NOT_CONFIGURED");
    });

    it("rejects in production even with RECEIPT_VALIDATION_STUB=true", async () => {
      process.env.NODE_ENV = "production";
      process.env.RECEIPT_VALIDATION_STUB = "true";

      vi.resetModules();
      const { validateReceipt: validate } = await import(
        "../receipt-validation"
      );

      const result = await validate("fake-receipt", "ios");
      expect(result.valid).toBe(false);
      expect(result.errorCode).toBe("NOT_IMPLEMENTED");
    });
  });

  describe("Apple receipt validation", () => {
    beforeEach(() => {
      process.env.APPLE_ISSUER_ID = "test-issuer";
      process.env.APPLE_KEY_ID = "test-key-id";
      process.env.APPLE_PRIVATE_KEY = "test-private-key";
      process.env.APPLE_BUNDLE_ID = "com.ocrecipes.app";
    });

    it("validates a verified receipt with future expiry", async () => {
      mockVerifyAndDecodeTransaction.mockResolvedValue({
        productId: "premium_monthly",
        expiresDate: FUTURE_EXPIRY,
        originalTransactionId: "txn-123",
      } satisfies Partial<JWSTransactionDecodedPayload>);

      vi.resetModules();
      const { validateReceipt: validate, resetAppleVerifier } = await import(
        "../receipt-validation"
      );
      resetAppleVerifier();

      const result = await validate("signed-jws-receipt", "ios");
      expect(result.valid).toBe(true);
      expect(result.productId).toBe("premium_monthly");
      expect(result.originalTransactionId).toBe("txn-123");
      expect(result.expiresAt).toBeDefined();
    });

    it("carries the transaction's purchaseDate as purchasedAt", async () => {
      const purchaseDate = Date.now() - 60_000;
      mockVerifyAndDecodeTransaction.mockResolvedValue({
        productId: "premium_monthly",
        expiresDate: FUTURE_EXPIRY,
        purchaseDate,
        originalTransactionId: "txn-123",
      } satisfies Partial<JWSTransactionDecodedPayload>);

      vi.resetModules();
      const { validateReceipt: validate, resetAppleVerifier } = await import(
        "../receipt-validation"
      );
      resetAppleVerifier();

      const result = await validate("signed-jws-receipt", "ios");
      expect(result.valid).toBe(true);
      expect(result.purchasedAt?.getTime()).toBe(purchaseDate);
    });

    it("leaves purchasedAt undefined when the payload has no purchaseDate", async () => {
      mockVerifyAndDecodeTransaction.mockResolvedValue({
        productId: "premium_monthly",
        expiresDate: FUTURE_EXPIRY,
        originalTransactionId: "txn-123",
      } satisfies Partial<JWSTransactionDecodedPayload>);

      vi.resetModules();
      const { validateReceipt: validate, resetAppleVerifier } = await import(
        "../receipt-validation"
      );
      resetAppleVerifier();

      const result = await validate("signed-jws-receipt", "ios");
      expect(result.valid).toBe(true);
      expect(result.purchasedAt).toBeUndefined();
    });

    it("rejects expired receipt", async () => {
      mockVerifyAndDecodeTransaction.mockResolvedValue({
        productId: "premium_monthly",
        expiresDate: PAST_EXPIRY,
      } satisfies Partial<JWSTransactionDecodedPayload>);

      vi.resetModules();
      const { validateReceipt: validate, resetAppleVerifier } = await import(
        "../receipt-validation"
      );
      resetAppleVerifier();

      const result = await validate("signed-jws-receipt", "ios");
      expect(result.valid).toBe(false);
      expect(result.errorCode).toBe("SUBSCRIPTION_EXPIRED");
    });

    it("rejects revoked receipt", async () => {
      mockVerifyAndDecodeTransaction.mockResolvedValue({
        productId: "premium_monthly",
        expiresDate: FUTURE_EXPIRY,
        revocationDate: Date.now(),
      } satisfies Partial<JWSTransactionDecodedPayload>);

      vi.resetModules();
      const { validateReceipt: validate, resetAppleVerifier } = await import(
        "../receipt-validation"
      );
      resetAppleVerifier();

      const result = await validate("signed-jws-receipt", "ios");
      expect(result.valid).toBe(false);
      expect(result.errorCode).toBe("TRANSACTION_REVOKED");
    });

    it("rejects product mismatch when productId is provided", async () => {
      mockVerifyAndDecodeTransaction.mockResolvedValue({
        productId: "wrong_product",
        expiresDate: FUTURE_EXPIRY,
      } satisfies Partial<JWSTransactionDecodedPayload>);

      vi.resetModules();
      const { validateReceipt: validate, resetAppleVerifier } = await import(
        "../receipt-validation"
      );
      resetAppleVerifier();

      const result = await validate(
        "signed-jws-receipt",
        "ios",
        "premium_monthly",
      );
      expect(result.valid).toBe(false);
      expect(result.errorCode).toBe("PRODUCT_MISMATCH");
    });

    it("rejects when signature verification fails (INVALID_CERTIFICATE)", async () => {
      const { VerificationException } = await import(
        "@apple/app-store-server-library"
      );
      mockVerifyAndDecodeTransaction.mockRejectedValue(
        new VerificationException(VerificationStatus.INVALID_CERTIFICATE),
      );

      vi.resetModules();
      const { validateReceipt: validate, resetAppleVerifier } = await import(
        "../receipt-validation"
      );
      resetAppleVerifier();

      const result = await validate("forged-jws-receipt", "ios");
      expect(result.valid).toBe(false);
      expect(result.errorCode).toBe("INVALID_CERTIFICATE");
    });

    it("rejects when environment mismatches (INVALID_ENVIRONMENT)", async () => {
      const { VerificationException } = await import(
        "@apple/app-store-server-library"
      );
      mockVerifyAndDecodeTransaction.mockRejectedValue(
        new VerificationException(VerificationStatus.INVALID_ENVIRONMENT),
      );

      vi.resetModules();
      const { validateReceipt: validate, resetAppleVerifier } = await import(
        "../receipt-validation"
      );
      resetAppleVerifier();

      const result = await validate("wrong-env-receipt", "ios");
      expect(result.valid).toBe(false);
      expect(result.errorCode).toBe("INVALID_ENVIRONMENT");
    });

    it("rejects when app identifier mismatches (INVALID_APP_IDENTIFIER)", async () => {
      const { VerificationException } = await import(
        "@apple/app-store-server-library"
      );
      mockVerifyAndDecodeTransaction.mockRejectedValue(
        new VerificationException(VerificationStatus.INVALID_APP_IDENTIFIER),
      );

      vi.resetModules();
      const { validateReceipt: validate, resetAppleVerifier } = await import(
        "../receipt-validation"
      );
      resetAppleVerifier();

      const result = await validate("wrong-bundle-receipt", "ios");
      expect(result.valid).toBe(false);
      expect(result.errorCode).toBe("BUNDLE_MISMATCH");
    });

    // Apple's online (OCSP) check failing is an outage, not a bad receipt: the
    // client must hear "store unavailable, try later" (STORE_API_ERROR).
    it("returns STORE_API_ERROR for a RETRYABLE_VERIFICATION_FAILURE", async () => {
      const { VerificationException } = await import(
        "@apple/app-store-server-library"
      );
      mockVerifyAndDecodeTransaction.mockRejectedValue(
        new VerificationException(
          VerificationStatus.RETRYABLE_VERIFICATION_FAILURE,
        ),
      );

      vi.resetModules();
      const { validateReceipt: validate, resetAppleVerifier } = await import(
        "../receipt-validation"
      );
      resetAppleVerifier();

      const result = await validate("receipt-during-ocsp-outage", "ios");
      expect(result.valid).toBe(false);
      expect(result.errorCode).toBe("STORE_API_ERROR");
    });

    it("keeps a permanent VERIFICATION_FAILURE as INVALID_RECEIPT", async () => {
      const { VerificationException } = await import(
        "@apple/app-store-server-library"
      );
      mockVerifyAndDecodeTransaction.mockRejectedValue(
        new VerificationException(VerificationStatus.VERIFICATION_FAILURE),
      );

      vi.resetModules();
      const { validateReceipt: validate, resetAppleVerifier } = await import(
        "../receipt-validation"
      );
      resetAppleVerifier();

      const result = await validate("tampered-receipt", "ios");
      expect(result.valid).toBe(false);
      expect(result.errorCode).toBe("INVALID_RECEIPT");
    });

    it("returns STORE_API_ERROR and reports one Error for non-VerificationException errors", async () => {
      mockVerifyAndDecodeTransaction.mockRejectedValue(
        new Error("Network timeout"),
      );
      mockLog.error.mockClear();
      mockReportError.mockClear();

      vi.resetModules();
      const { validateReceipt: validate, resetAppleVerifier } = await import(
        "../receipt-validation"
      );
      resetAppleVerifier();

      const result = await validate("bad-receipt", "ios");
      expect(result.valid).toBe(false);
      expect(result.errorCode).toBe("STORE_API_ERROR");
      // Same Error object to the log and the reporter: Sentry skips an Error
      // it already captured, so this stays one event.
      const logged = (mockLog.error.mock.calls[0]?.[0] as { err?: unknown })
        ?.err;
      expect(logged).toBeInstanceOf(Error);
      expect(mockReportError).toHaveBeenCalledTimes(1);
      expect(mockReportError.mock.calls[0]?.[0]).toBe(logged);
    });

    it("accepts non-subscription purchase (no expiresDate)", async () => {
      mockVerifyAndDecodeTransaction.mockResolvedValue({
        productId: "lifetime_premium",
        originalTransactionId: "txn-456",
      } satisfies Partial<JWSTransactionDecodedPayload>);

      vi.resetModules();
      const { validateReceipt: validate, resetAppleVerifier } = await import(
        "../receipt-validation"
      );
      resetAppleVerifier();

      const result = await validate("signed-jws-receipt", "ios");
      expect(result.valid).toBe(true);
      expect(result.productId).toBe("lifetime_premium");
      expect(result.expiresAt).toBeUndefined();
    });

    // A production deploy also gets sandbox purchases (TestFlight, App
    // Review). Apple's order: production first, then sandbox when the
    // receipt was signed for the other environment.
    describe("production deploy, sandbox fallback", () => {
      beforeEach(() => {
        process.env.APPLE_ENVIRONMENT = "production";
        process.env.APPLE_APP_ID = "1234567890";
      });

      async function loadValidate() {
        vi.resetModules();
        const mod = await import("../receipt-validation");
        mod.resetAppleVerifier();
        return mod.validateReceipt;
      }

      it("accepts a production receipt without asking the sandbox", async () => {
        mockVerifyAndDecodeTransaction.mockResolvedValue({
          productId: "premium_monthly",
          expiresDate: FUTURE_EXPIRY,
          originalTransactionId: "txn-prod",
        } satisfies Partial<JWSTransactionDecodedPayload>);
        const validate = await loadValidate();

        const result = await validate("signed-jws-receipt", "ios");

        expect(result.valid).toBe(true);
        expect(verifierEnvironments(mockVerifyAndDecodeTransaction)).toEqual([
          Environment.PRODUCTION,
        ]);
      });

      it("verifies a sandbox receipt with the sandbox verifier", async () => {
        const { VerificationException } = await import(
          "@apple/app-store-server-library"
        );
        mockVerifyAndDecodeTransaction.mockImplementation(function (this: {
          environment: unknown;
        }) {
          if (this.environment === Environment.PRODUCTION) {
            return Promise.reject(
              new VerificationException(VerificationStatus.INVALID_ENVIRONMENT),
            );
          }
          return Promise.resolve({
            productId: "premium_monthly",
            expiresDate: FUTURE_EXPIRY,
            originalTransactionId: "txn-sandbox",
          });
        });
        mockLog.error.mockClear();
        const validate = await loadValidate();

        const result = await validate("sandbox-jws-receipt", "ios");

        expect(result).toMatchObject({
          valid: true,
          originalTransactionId: "txn-sandbox",
        });
        expect(verifierEnvironments(mockVerifyAndDecodeTransaction)).toEqual([
          Environment.PRODUCTION,
          Environment.SANDBOX,
        ]);
        // The environment miss is the expected first step, not a failure.
        expect(mockLog.error).not.toHaveBeenCalled();
      });

      it("does not fall back when production rejects the receipt for another reason", async () => {
        const { VerificationException } = await import(
          "@apple/app-store-server-library"
        );
        mockVerifyAndDecodeTransaction.mockRejectedValue(
          new VerificationException(VerificationStatus.INVALID_CERTIFICATE),
        );
        const validate = await loadValidate();

        const result = await validate("forged-jws-receipt", "ios");

        expect(result.errorCode).toBe("INVALID_CERTIFICATE");
        expect(verifierEnvironments(mockVerifyAndDecodeTransaction)).toEqual([
          Environment.PRODUCTION,
        ]);
      });

      // A transaction carries no app id; a bundle mismatch is final.
      it("does not fall back on a receipt for another app", async () => {
        const { VerificationException } = await import(
          "@apple/app-store-server-library"
        );
        mockVerifyAndDecodeTransaction.mockRejectedValue(
          new VerificationException(VerificationStatus.INVALID_APP_IDENTIFIER),
        );
        const validate = await loadValidate();

        const result = await validate("other-app-jws-receipt", "ios");

        expect(result.errorCode).toBe("BUNDLE_MISMATCH");
        expect(verifierEnvironments(mockVerifyAndDecodeTransaction)).toEqual([
          Environment.PRODUCTION,
        ]);
      });

      it("reports the sandbox verdict when the sandbox rejects it too", async () => {
        const { VerificationException } = await import(
          "@apple/app-store-server-library"
        );
        mockVerifyAndDecodeTransaction.mockRejectedValue(
          new VerificationException(VerificationStatus.INVALID_ENVIRONMENT),
        );
        const validate = await loadValidate();

        const result = await validate("xcode-jws-receipt", "ios");

        expect(result).toMatchObject({
          valid: false,
          errorCode: "INVALID_ENVIRONMENT",
        });
        expect(verifierEnvironments(mockVerifyAndDecodeTransaction)).toEqual([
          Environment.PRODUCTION,
          Environment.SANDBOX,
        ]);
      });
    });

    // A sandbox deploy (dev, staging) stays sandbox-only: it never needs
    // APPLE_APP_ID, which the production verifier requires.
    it("never tries production on a sandbox deploy", async () => {
      delete process.env.APPLE_ENVIRONMENT;
      const { VerificationException } = await import(
        "@apple/app-store-server-library"
      );
      mockVerifyAndDecodeTransaction.mockRejectedValue(
        new VerificationException(VerificationStatus.INVALID_ENVIRONMENT),
      );

      vi.resetModules();
      const { validateReceipt: validate, resetAppleVerifier } = await import(
        "../receipt-validation"
      );
      resetAppleVerifier();

      const result = await validate("production-jws-receipt", "ios");
      expect(result.errorCode).toBe("INVALID_ENVIRONMENT");
      expect(verifierEnvironments(mockVerifyAndDecodeTransaction)).toEqual([
        Environment.SANDBOX,
      ]);
    });
  });

  describe("Google receipt validation", () => {
    beforeEach(() => {
      process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL =
        "test@project.iam.gserviceaccount.com";
      process.env.GOOGLE_SERVICE_ACCOUNT_KEY =
        "-----BEGIN RSA PRIVATE KEY-----\ntest\n-----END RSA PRIVATE KEY-----";
      process.env.GOOGLE_PACKAGE_NAME = "com.ocrecipes.app";
    });

    it("validates an active Google subscription", async () => {
      const { validate, fetchSpy } = await setupGoogleTest({
        subscriptionState: "SUBSCRIPTION_STATE_ACTIVE",
        lineItems: [
          {
            productId: "premium_monthly",
            expiryTime: new Date(FUTURE_EXPIRY).toISOString(),
          },
        ],
      });

      const result = await validate("purchase-token-123", "android");
      expect(result.valid).toBe(true);
      expect(result.productId).toBe("premium_monthly");
      expect(result.expiresAt).toBeDefined();

      fetchSpy.mockRestore();
    });

    it("validates a subscription in grace period", async () => {
      const { validate, fetchSpy } = await setupGoogleTest({
        subscriptionState: "SUBSCRIPTION_STATE_IN_GRACE_PERIOD",
        lineItems: [
          {
            productId: "premium_monthly",
            expiryTime: new Date(FUTURE_EXPIRY).toISOString(),
          },
        ],
      });

      const result = await validate("purchase-token-123", "android");
      expect(result.valid).toBe(true);

      fetchSpy.mockRestore();
    });

    it("rejects expired Google subscription", async () => {
      const { validate, fetchSpy } = await setupGoogleTest({
        subscriptionState: "SUBSCRIPTION_STATE_EXPIRED",
        lineItems: [
          {
            productId: "premium_monthly",
            expiryTime: new Date(PAST_EXPIRY).toISOString(),
          },
        ],
      });

      const result = await validate("purchase-token-123", "android");
      expect(result.valid).toBe(false);
      expect(result.errorCode).toBe("SUBSCRIPTION_EXPIRED");

      fetchSpy.mockRestore();
    });

    it("rejects inactive Google subscription", async () => {
      const { validate, fetchSpy } = await setupGoogleTest({
        subscriptionState: "SUBSCRIPTION_STATE_CANCELED",
        lineItems: [{ productId: "premium_monthly" }],
      });

      const result = await validate("purchase-token-123", "android");
      expect(result.valid).toBe(false);
      expect(result.errorCode).toBe("PURCHASE_NOT_ACTIVE");

      fetchSpy.mockRestore();
    });

    it("accepts a CANCELED subscription still paid through a future expiry", async () => {
      const { validate, fetchSpy } = await setupGoogleTest({
        subscriptionState: "SUBSCRIPTION_STATE_CANCELED",
        lineItems: [
          {
            productId: "premium_monthly",
            expiryTime: new Date(FUTURE_EXPIRY).toISOString(),
          },
        ],
      });

      const result = await validate("purchase-token-123", "android");
      expect(result.valid).toBe(true);
      expect(result.expiresAt?.getTime()).toBe(FUTURE_EXPIRY);
      expect(result.originalTransactionId).toBe("purchase-token-123");

      fetchSpy.mockRestore();
    });

    it("rejects a CANCELED subscription whose expiry has passed", async () => {
      const { validate, fetchSpy } = await setupGoogleTest({
        subscriptionState: "SUBSCRIPTION_STATE_CANCELED",
        lineItems: [
          {
            productId: "premium_monthly",
            expiryTime: new Date(PAST_EXPIRY).toISOString(),
          },
        ],
      });

      const result = await validate("purchase-token-123", "android");
      expect(result.valid).toBe(false);
      expect(result.errorCode).toBe("SUBSCRIPTION_EXPIRED");

      fetchSpy.mockRestore();
    });

    it.each([
      ["no expiry", { productId: "premium_monthly" }],
      [
        "an unparseable expiry",
        { productId: "premium_monthly", expiryTime: "soon" },
      ],
    ])(
      "rejects a CANCELED subscription with %s (fails closed)",
      async (_label, lineItem) => {
        const { validate, fetchSpy } = await setupGoogleTest({
          subscriptionState: "SUBSCRIPTION_STATE_CANCELED",
          lineItems: [lineItem],
        });

        const result = await validate("purchase-token-123", "android");
        expect(result.valid).toBe(false);
        expect(result.errorCode).toBe("PURCHASE_NOT_ACTIVE");

        fetchSpy.mockRestore();
      },
    );

    it.each(["SUBSCRIPTION_STATE_ON_HOLD", "SUBSCRIPTION_STATE_PAUSED"])(
      "still rejects %s even with a future expiry",
      async (subscriptionState) => {
        const { validate, fetchSpy } = await setupGoogleTest({
          subscriptionState,
          lineItems: [
            {
              productId: "premium_monthly",
              expiryTime: new Date(FUTURE_EXPIRY).toISOString(),
            },
          ],
        });

        const result = await validate("purchase-token-123", "android");
        expect(result.valid).toBe(false);
        expect(result.errorCode).toBe("PURCHASE_NOT_ACTIVE");

        fetchSpy.mockRestore();
      },
    );

    it("rejects product mismatch on Google", async () => {
      const { validate, fetchSpy } = await setupGoogleTest({
        subscriptionState: "SUBSCRIPTION_STATE_ACTIVE",
        lineItems: [
          {
            productId: "wrong_product",
            expiryTime: new Date(FUTURE_EXPIRY).toISOString(),
          },
        ],
      });

      const result = await validate(
        "purchase-token-123",
        "android",
        "premium_monthly",
      );
      expect(result.valid).toBe(false);
      expect(result.errorCode).toBe("PRODUCT_MISMATCH");

      fetchSpy.mockRestore();
    });

    it("returns STORE_API_ERROR when Google API fails", async () => {
      vi.resetModules();
      const mod = await import("../receipt-validation");
      mod.resetGoogleTokenCache();

      const fetchSpy = vi
        .spyOn(global, "fetch")
        .mockImplementation(async (url) => {
          const urlStr = typeof url === "string" ? url : url.toString();
          if (new URL(urlStr).hostname === "oauth2.googleapis.com") {
            return new Response(
              JSON.stringify({
                access_token: "mock-access-token",
                expires_in: 3600,
              }),
              { status: 200 },
            );
          }
          if (new URL(urlStr).hostname === "androidpublisher.googleapis.com") {
            return new Response("Internal Server Error", { status: 500 });
          }
          throw new Error(`Unexpected fetch to ${urlStr}`);
        });

      const result = await mod.validateReceipt("purchase-token-123", "android");
      expect(result.valid).toBe(false);
      expect(result.errorCode).toBe("STORE_API_ERROR");

      fetchSpy.mockRestore();
    });

    async function validateWithPlayStatus(status: number) {
      vi.resetModules();
      const mod = await import("../receipt-validation");
      mod.resetGoogleTokenCache();
      const fetchSpy = vi
        .spyOn(global, "fetch")
        .mockImplementation(async (url) => {
          const urlStr = typeof url === "string" ? url : url.toString();
          if (new URL(urlStr).hostname === "oauth2.googleapis.com") {
            return new Response(
              JSON.stringify({
                access_token: "mock-access-token",
                expires_in: 3600,
              }),
              { status: 200 },
            );
          }
          return new Response("error", { status });
        });
      try {
        return await mod.validateReceipt("purchase-token-123", "android");
      } finally {
        fetchSpy.mockRestore();
      }
    }

    it.each([400, 404, 410])(
      "maps a permanent Play %i (unknown / invalid token) to PURCHASE_TOKEN_INVALID",
      async (status) => {
        const result = await validateWithPlayStatus(status);
        expect(result.valid).toBe(false);
        expect(result.errorCode).toBe("PURCHASE_TOKEN_INVALID");
      },
    );

    it.each([401, 403, 429, 500, 503])(
      "keeps a transient Play %i as STORE_API_ERROR",
      async (status) => {
        const result = await validateWithPlayStatus(status);
        expect(result.valid).toBe(false);
        expect(result.errorCode).toBe("STORE_API_ERROR");
      },
    );

    it("returns STORE_API_ERROR when the Play request itself fails (network / timeout)", async () => {
      vi.resetModules();
      const mod = await import("../receipt-validation");
      mod.resetGoogleTokenCache();
      const fetchSpy = vi
        .spyOn(global, "fetch")
        .mockImplementation(async (url) => {
          const urlStr = typeof url === "string" ? url : url.toString();
          if (new URL(urlStr).hostname === "oauth2.googleapis.com") {
            return new Response(
              JSON.stringify({
                access_token: "mock-access-token",
                expires_in: 3600,
              }),
              { status: 200 },
            );
          }
          throw new TypeError("fetch failed");
        });

      const result = await mod.validateReceipt("purchase-token-123", "android");
      expect(result.errorCode).toBe("STORE_API_ERROR");

      fetchSpy.mockRestore();
    });

    it("shares one OAuth token exchange between concurrent validations", async () => {
      const { validate, fetchSpy } = await setupGoogleTest({
        subscriptionState: "SUBSCRIPTION_STATE_ACTIVE",
        lineItems: [
          {
            productId: "premium_monthly",
            expiryTime: new Date(FUTURE_EXPIRY).toISOString(),
          },
        ],
      });

      const [a, b] = await Promise.all([
        validate("purchase-token-a", "android"),
        validate("purchase-token-b", "android"),
      ]);
      expect(a.valid).toBe(true);
      expect(b.valid).toBe(true);
      const oauthCalls = fetchSpy.mock.calls.filter(
        ([url]) =>
          new URL(typeof url === "string" ? url : url.toString()).hostname ===
          "oauth2.googleapis.com",
      );
      expect(oauthCalls).toHaveLength(1);

      fetchSpy.mockRestore();
    });

    it("lets the next validation retry the token exchange after one fails", async () => {
      vi.resetModules();
      const mod = await import("../receipt-validation");
      mod.resetGoogleTokenCache();

      let oauthAttempts = 0;
      const fetchSpy = vi
        .spyOn(global, "fetch")
        .mockImplementation(async (url) => {
          const host = new URL(typeof url === "string" ? url : url.toString())
            .hostname;
          if (host === "oauth2.googleapis.com") {
            oauthAttempts += 1;
            if (oauthAttempts === 1) {
              return new Response("unavailable", { status: 503 });
            }
            return new Response(
              JSON.stringify({ access_token: "tok", expires_in: 3600 }),
              { status: 200 },
            );
          }
          return new Response(
            JSON.stringify({
              subscriptionState: "SUBSCRIPTION_STATE_ACTIVE",
              lineItems: [
                {
                  productId: "premium_monthly",
                  expiryTime: new Date(FUTURE_EXPIRY).toISOString(),
                },
              ],
            }),
            { status: 200 },
          );
        });

      const first = await mod.validateReceipt("purchase-token-1", "android");
      expect(first.errorCode).toBe("STORE_API_ERROR");
      const second = await mod.validateReceipt("purchase-token-1", "android");
      expect(second.valid).toBe(true);
      expect(oauthAttempts).toBe(2);

      fetchSpy.mockRestore();
    });

    it("returns STORE_API_ERROR when OAuth token fails", async () => {
      vi.resetModules();
      const mod = await import("../receipt-validation");
      mod.resetGoogleTokenCache();

      const fetchSpy = vi
        .spyOn(global, "fetch")
        .mockImplementation(async () => {
          return new Response("Unauthorized", { status: 401 });
        });

      const result = await mod.validateReceipt("purchase-token-123", "android");
      expect(result.valid).toBe(false);
      expect(result.errorCode).toBe("STORE_API_ERROR");
      // A config fault (bad PEM/email) or OAuth outage must not be silent.
      expect(mockLog.error).toHaveBeenCalledWith(
        expect.objectContaining({ err: expect.any(Error) }),
        "Google access token fetch failed",
      );
      expect(mockReportError).toHaveBeenCalledWith(
        expect.any(Error),
        "google-access-token",
      );

      fetchSpy.mockRestore();
    });

    // pinoIntegration captures the logged `err` and reportError captures its
    // argument; Sentry skips an Error object it already captured, so both must
    // get the SAME object or a non-Error rejection becomes two events.
    it("hands reportError the same Error it logged when the token fetch rejects with a non-Error", async () => {
      vi.resetModules();
      const mod = await import("../receipt-validation");
      mod.resetGoogleTokenCache();
      mockLog.error.mockClear();
      mockReportError.mockClear();

      const fetchSpy = vi
        .spyOn(global, "fetch")
        .mockRejectedValue("network down");

      const result = await mod.validateReceipt("purchase-token-123", "android");
      expect(result.errorCode).toBe("STORE_API_ERROR");

      const logged = (mockLog.error.mock.calls[0]?.[0] as { err?: unknown })
        ?.err;
      expect(logged).toBeInstanceOf(Error);
      expect(mockReportError.mock.calls[0]?.[0]).toBe(logged);

      fetchSpy.mockRestore();
    });
  });

  describe("verifyAppleNotification", () => {
    beforeEach(() => {
      process.env.APPLE_ISSUER_ID = "test-issuer";
      process.env.APPLE_KEY_ID = "test-key-id";
      process.env.APPLE_PRIVATE_KEY = "test-private-key";
      process.env.APPLE_BUNDLE_ID = "com.ocrecipes.app";
    });

    async function verify() {
      vi.resetModules();
      const mod = await import("../receipt-validation");
      mod.resetAppleVerifier();
      return mod.verifyAppleNotification("signed-payload");
    }

    it("carries the renewal transaction's expiry, purchase date and revocation", async () => {
      const purchaseDate = Date.now() - 60_000;
      mockVerifyAndDecodeNotification.mockResolvedValue({
        notificationType: "DID_RENEW",
        notificationUUID: "uuid-1",
        data: { signedTransactionInfo: "signed-txn" },
      });
      mockVerifyAndDecodeTransaction.mockResolvedValue({
        originalTransactionId: "orig-1",
        expiresDate: FUTURE_EXPIRY,
        purchaseDate,
      } satisfies Partial<JWSTransactionDecodedPayload>);

      const n = await verify();

      expect(mockVerifyAndDecodeTransaction).toHaveBeenCalledWith("signed-txn");
      expect(n).toMatchObject({
        notificationType: "DID_RENEW",
        originalTransactionId: "orig-1",
        revoked: false,
      });
      expect(n.expiresAt?.getTime()).toBe(FUTURE_EXPIRY);
      expect(n.purchasedAt?.getTime()).toBe(purchaseDate);
    });

    it("flags a transaction that carries a revocationDate", async () => {
      mockVerifyAndDecodeNotification.mockResolvedValue({
        notificationType: "DID_RENEW",
        data: { signedTransactionInfo: "signed-txn" },
      });
      mockVerifyAndDecodeTransaction.mockResolvedValue({
        originalTransactionId: "orig-1",
        expiresDate: FUTURE_EXPIRY,
        revocationDate: Date.now(),
      } satisfies Partial<JWSTransactionDecodedPayload>);

      const n = await verify();

      expect(n.revoked).toBe(true);
    });

    it("carries the store's revocationDate and the notification's signedDate", async () => {
      const revocationDate = Date.now() - 5 * 60_000;
      const signedDate = Date.now() - 60_000;
      mockVerifyAndDecodeNotification.mockResolvedValue({
        notificationType: "REFUND",
        signedDate,
        data: { signedTransactionInfo: "signed-txn" },
      });
      mockVerifyAndDecodeTransaction.mockResolvedValue({
        originalTransactionId: "orig-1",
        revocationDate,
      } satisfies Partial<JWSTransactionDecodedPayload>);

      const n = await verify();

      expect(n.revokedAt?.getTime()).toBe(revocationDate);
      expect(n.signedAt?.getTime()).toBe(signedDate);
    });

    it("leaves revokedAt unset for an unrevoked transaction", async () => {
      mockVerifyAndDecodeNotification.mockResolvedValue({
        notificationType: "DID_RENEW",
        data: { signedTransactionInfo: "signed-txn" },
      });
      mockVerifyAndDecodeTransaction.mockResolvedValue({
        originalTransactionId: "orig-1",
        expiresDate: FUTURE_EXPIRY,
      } satisfies Partial<JWSTransactionDecodedPayload>);

      const n = await verify();

      expect(n.revokedAt).toBeUndefined();
      expect(n.signedAt).toBeUndefined();
    });

    it("leaves the renewal fields unset when there is no signed transaction", async () => {
      mockVerifyAndDecodeNotification.mockResolvedValue({
        notificationType: "TEST",
      });

      const n = await verify();

      expect(n.originalTransactionId).toBeUndefined();
      expect(n.expiresAt).toBeUndefined();
      expect(n.purchasedAt).toBeUndefined();
    });

    // A sandbox purchase claimed on a production deploy must still get its
    // renewals and refunds; its transaction is read by the verifier that
    // accepted the notification.
    it("reads a sandbox notification and its transaction with the sandbox verifier on a production deploy", async () => {
      process.env.APPLE_ENVIRONMENT = "production";
      process.env.APPLE_APP_ID = "1234567890";
      const { VerificationException } = await import(
        "@apple/app-store-server-library"
      );
      mockVerifyAndDecodeNotification.mockImplementation(function (this: {
        environment: unknown;
      }) {
        if (this.environment === Environment.PRODUCTION) {
          return Promise.reject(
            new VerificationException(VerificationStatus.INVALID_ENVIRONMENT),
          );
        }
        return Promise.resolve({
          notificationType: "REFUND",
          data: { signedTransactionInfo: "signed-txn" },
        });
      });
      mockVerifyAndDecodeTransaction.mockResolvedValue({
        originalTransactionId: "orig-sandbox",
        revocationDate: Date.now(),
      } satisfies Partial<JWSTransactionDecodedPayload>);

      const n = await verify();

      expect(n).toMatchObject({
        notificationType: "REFUND",
        originalTransactionId: "orig-sandbox",
        revoked: true,
      });
      expect(verifierEnvironments(mockVerifyAndDecodeNotification)).toEqual([
        Environment.PRODUCTION,
        Environment.SANDBOX,
      ]);
      expect(verifierEnvironments(mockVerifyAndDecodeTransaction)).toEqual([
        Environment.SANDBOX,
      ]);
    });

    // Apple leaves appAppleId out of a sandbox notification, and the library
    // checks the app id before the environment, so the production verifier
    // answers INVALID_APP_IDENTIFIER for a real sandbox notification.
    it("reads a sandbox notification the production verifier refuses for its missing app id", async () => {
      process.env.APPLE_ENVIRONMENT = "production";
      process.env.APPLE_APP_ID = "1234567890";
      const { VerificationException } = await import(
        "@apple/app-store-server-library"
      );
      mockVerifyAndDecodeNotification.mockImplementation(function (this: {
        environment: unknown;
      }) {
        if (this.environment === Environment.PRODUCTION) {
          return Promise.reject(
            new VerificationException(
              VerificationStatus.INVALID_APP_IDENTIFIER,
            ),
          );
        }
        return Promise.resolve({
          notificationType: "DID_RENEW",
          data: { signedTransactionInfo: "signed-txn" },
        });
      });
      mockVerifyAndDecodeTransaction.mockResolvedValue({
        originalTransactionId: "orig-sandbox",
        expiresDate: FUTURE_EXPIRY,
      } satisfies Partial<JWSTransactionDecodedPayload>);

      const n = await verify();

      expect(n.originalTransactionId).toBe("orig-sandbox");
      expect(verifierEnvironments(mockVerifyAndDecodeNotification)).toEqual([
        Environment.PRODUCTION,
        Environment.SANDBOX,
      ]);
    });

    it("does not fall back when production rejects a notification's signature", async () => {
      process.env.APPLE_ENVIRONMENT = "production";
      process.env.APPLE_APP_ID = "1234567890";
      const { VerificationException } = await import(
        "@apple/app-store-server-library"
      );
      mockVerifyAndDecodeNotification.mockRejectedValue(
        new VerificationException(VerificationStatus.VERIFICATION_FAILURE),
      );

      await expect(verify()).rejects.toBeInstanceOf(VerificationException);
      expect(verifierEnvironments(mockVerifyAndDecodeNotification)).toEqual([
        Environment.PRODUCTION,
      ]);
    });
  });

  describe("platform not configured", () => {
    it("returns PLATFORM_NOT_CONFIGURED for iOS when only Google creds set", async () => {
      process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL =
        "test@project.iam.gserviceaccount.com";
      process.env.GOOGLE_SERVICE_ACCOUNT_KEY = "test-key";
      delete process.env.APPLE_ISSUER_ID;
      delete process.env.APPLE_KEY_ID;
      delete process.env.APPLE_PRIVATE_KEY;

      vi.resetModules();
      const { validateReceipt: validate } = await import(
        "../receipt-validation"
      );

      const result = await validate("some-receipt", "ios");
      expect(result.valid).toBe(false);
      expect(result.errorCode).toBe("PLATFORM_NOT_CONFIGURED");
    });

    it("returns PLATFORM_NOT_CONFIGURED for Android when only Apple creds set", async () => {
      process.env.APPLE_ISSUER_ID = "test-issuer";
      process.env.APPLE_KEY_ID = "test-key-id";
      process.env.APPLE_PRIVATE_KEY = "test-private-key";
      delete process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL;
      delete process.env.GOOGLE_SERVICE_ACCOUNT_KEY;

      vi.resetModules();
      const { validateReceipt: validate } = await import(
        "../receipt-validation"
      );

      const result = await validate("some-token", "android");
      expect(result.valid).toBe(false);
      expect(result.errorCode).toBe("PLATFORM_NOT_CONFIGURED");
    });
  });
});
