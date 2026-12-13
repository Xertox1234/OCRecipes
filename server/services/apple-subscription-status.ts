import {
  APIError,
  APIException,
  AppStoreServerAPIClient,
  Environment,
  Status,
  type StatusResponse,
} from "@apple/app-store-server-library";
import { ErrorCode } from "@shared/constants/error-codes";
import { createServiceLogger, toError } from "../lib/logger";
import { reportError } from "../lib/error-reporter";
import {
  FETCH_TIMEOUT_MS,
  STUB_MODE,
  appleEnvironments,
} from "./receipt-validation";

const log = createServiceLogger("apple-subscription-status");

/**
 * App Store Server API hosts. The library keeps its own copies private, and
 * its request has no timeout, so the client below sends the request itself.
 */
const API_BASE_URL: Partial<Record<Environment, string>> = {
  [Environment.PRODUCTION]: "https://api.storekit.apple.com",
  [Environment.SANDBOX]: "https://api.storekit-sandbox.apple.com",
};

type LibraryFetchResponse = Awaited<
  ReturnType<AppStoreServerAPIClient["makeFetchRequest"]>
>;

/**
 * The library's client, sending each request with its own timeout signal so
 * a request Apple never answers is aborted rather than left open. The signal
 * is per request: the client is shared by concurrent claims.
 */
class TimedAppStoreServerAPIClient extends AppStoreServerAPIClient {
  private readonly baseUrl: string;

  constructor(
    signingKey: string,
    keyId: string,
    issuerId: string,
    bundleId: string,
    environment: Environment,
  ) {
    super(signingKey, keyId, issuerId, bundleId, environment);
    const baseUrl = API_BASE_URL[environment];
    if (!baseUrl) throw new Error(`No App Store API host for ${environment}`);
    this.baseUrl = baseUrl;
  }

  protected override async makeFetchRequest(
    path: string,
    parsedQueryParameters: URLSearchParams,
    method: string,
    requestBody: string | Buffer | undefined,
    headers: Record<string, string>,
  ): Promise<LibraryFetchResponse> {
    const response = await fetch(
      `${this.baseUrl}${path}?${parsedQueryParameters}`,
      {
        method,
        // The status call sends no body; a Buffer is copied into the
        // Uint8Array that fetch's types take.
        body:
          typeof requestBody === "string" || requestBody === undefined
            ? requestBody
            : new Uint8Array(requestBody),
        headers,
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      },
    );
    // The library reads only ok, status and json(), which a WHATWG Response
    // has as node-fetch's does.
    return response as unknown as LibraryFetchResponse;
  }
}

/** Lazy App Store Server API clients, one per environment. */
const appleApiClients = new Map<Environment, AppStoreServerAPIClient>();

function getAppleApiClient(environment: Environment): AppStoreServerAPIClient {
  const cached = appleApiClients.get(environment);
  if (cached) return cached;
  const bundleId = process.env.APPLE_BUNDLE_ID;
  if (!bundleId) {
    throw new Error(
      "APPLE_BUNDLE_ID is required when Apple credentials are configured",
    );
  }
  const client = new TimedAppStoreServerAPIClient(
    // A "\\n" escape becomes a newline, as for the Google key.
    process.env.APPLE_PRIVATE_KEY!.replace(/\\n/g, "\n"),
    process.env.APPLE_KEY_ID!,
    process.env.APPLE_ISSUER_ID!,
    bundleId,
    environment,
  );
  appleApiClients.set(environment, client);
  return client;
}

/**
 * Ask each accepted environment in turn for the transaction's subscription
 * statuses, moving on only when one does not know the transaction (Apple's
 * order: production, then sandbox for a TestFlight or App Review purchase).
 * Any other failure, or the last environment's, is thrown as it came.
 */
async function getSubscriptionStatuses(
  originalTransactionId: string,
): Promise<StatusResponse> {
  let notFound: unknown;
  for (const environment of appleEnvironments()) {
    try {
      return await getAppleApiClient(environment).getAllSubscriptionStatuses(
        originalTransactionId,
      );
    } catch (err) {
      if (
        !(err instanceof APIException) ||
        err.httpStatusCode !== 404 ||
        err.apiError !== APIError.TRANSACTION_ID_NOT_FOUND
      ) {
        throw err;
      }
      notFound = err;
    }
  }
  throw notFound;
}

/** The statuses that entitle the subscriber: active, or in billing grace. */
const ENTITLED: ReadonlySet<unknown> = new Set([
  Status.ACTIVE,
  Status.BILLING_GRACE_PERIOD,
]);

/**
 * Why a claim of an Apple subscription must be refused, or null when Apple
 * reports it entitled (active or in billing grace). A device receipt is a
 * snapshot: one signed before a refund carries no revocationDate, and the
 * refund notice for a purchase we had not stored yet was never recorded
 * (store-notifications.ts). Where our own row cannot tell — there is none, or
 * it is revoked and the receipt is a re-subscription — only Apple's current
 * status can.
 * Fails closed: no answer, an answer that does not list the transaction, or
 * any status other than entitled or revoked is STORE_API_ERROR, so the client
 * keeps the transaction and retries.
 */
export async function appleFirstClaimRefusal(
  originalTransactionId: string,
): Promise<string | null> {
  if (STUB_MODE) return null;
  try {
    const response = await getSubscriptionStatuses(originalTransactionId);
    const current = (response.data ?? [])
      .flatMap((group) => group.lastTransactions ?? [])
      .find((t) => t.originalTransactionId === originalTransactionId);
    if (!current) {
      throw new Error("Apple subscription status omits the transaction");
    }
    if (current.status === Status.REVOKED) return ErrorCode.TRANSACTION_REVOKED;
    if (ENTITLED.has(current.status)) return null;
    // The receipt that got here is signed as unexpired, so expired, billing
    // retry or a missing status contradicts it. Grant nothing and report it.
    throw new Error(
      `Apple subscription status: unexpected status ${current.status}`,
    );
  } catch (err) {
    // An outage, a timeout, a wrong API key (HTTP 401) or a transaction no
    // environment knows: every first Apple purchase fails here until it is
    // fixed, so report it. The library's APIException has an empty message;
    // name the status instead. Any other error is rebuilt without the
    // transaction id: a network failure's message can carry the request URL,
    // which ends in it.
    const cause = toError(err);
    const error =
      err instanceof APIException
        ? new Error(
            `Apple subscription status: HTTP ${err.httpStatusCode}, apiError ${err.apiError ?? "none"}`,
          )
        : new Error(
            `${cause.name}: ${cause.message}`
              .split(originalTransactionId)
              .join("[transaction]"),
          );
    log.error({ err: error }, "Apple subscription status check failed");
    reportError(error, "apple-subscription-status");
    return "STORE_API_ERROR";
  }
}
