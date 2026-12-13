import crypto from "crypto";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { Status } from "@apple/app-store-server-library";

// Apple's real API client, so the request it sends is the one under test:
// the status call must abort its own HTTP request at the timeout, and a
// production deploy must ask the sandbox host when production does not know
// the transaction. Only the network (global fetch) is replaced.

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

/** A P-256 key, so the real client can sign its bearer token. */
const SIGNING_KEY = crypto
  .generateKeyPairSync("ec", { namedCurve: "P-256" })
  .privateKey.export({ type: "pkcs8", format: "pem" })
  .toString();

function activeStatus(originalTransactionId: string) {
  return {
    data: [
      {
        lastTransactions: [{ originalTransactionId, status: Status.ACTIVE }],
      },
    ],
  };
}

describe("appleFirstClaimRefusal over the network", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env.APPLE_ISSUER_ID = "test-issuer";
    process.env.APPLE_KEY_ID = "test-key-id";
    process.env.APPLE_PRIVATE_KEY = SIGNING_KEY;
    process.env.APPLE_BUNDLE_ID = "com.ocrecipes.app";
    delete process.env.APPLE_ENVIRONMENT;
    mockLog.error.mockClear();
    mockReportError.mockClear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    process.env = { ...originalEnv };
  });

  async function load() {
    vi.resetModules();
    const mod = await import("../apple-subscription-status");
    return mod.appleFirstClaimRefusal;
  }

  it("aborts Apple's request when it runs past the 10-second timeout", async () => {
    const controller = new AbortController();
    const timeoutSpy = vi
      .spyOn(AbortSignal, "timeout")
      .mockReturnValue(controller.signal);
    let sentSignal: AbortSignal | undefined;
    const fetchSpy = vi
      .spyOn(global, "fetch")
      .mockImplementation((_url, init) => {
        sentSignal = init?.signal ?? undefined;
        // A server that never answers: only the abort settles the request.
        return new Promise((_, reject) => {
          sentSignal?.addEventListener("abort", () =>
            reject(
              new DOMException("This operation was aborted", "AbortError"),
            ),
          );
        });
      });
    const refusal = await load();

    const pending = refusal("2000000999888777");
    await vi.waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(1));
    controller.abort();

    expect(await pending).toBe("STORE_API_ERROR");
    expect(timeoutSpy).toHaveBeenCalledWith(10_000);
    expect(sentSignal).toBe(controller.signal);
    expect(sentSignal?.aborted).toBe(true);
    const url = new URL(String(fetchSpy.mock.calls[0]?.[0]));
    expect(url.hostname).toBe("api.storekit-sandbox.apple.com");
    expect(url.pathname).toBe("/inApps/v1/subscriptions/2000000999888777");
    const reported = mockReportError.mock.calls[0]?.[0] as Error;
    expect(reported.message).toContain("AbortError");
    expect(reported.message).not.toContain("2000000999888777");
  });

  it("asks the sandbox host after production answers 'transaction not found'", async () => {
    process.env.APPLE_ENVIRONMENT = "production";
    const fetchSpy = vi
      .spyOn(global, "fetch")
      .mockImplementation(async (url) =>
        new URL(String(url)).hostname === "api.storekit.apple.com"
          ? new Response(
              JSON.stringify({
                errorCode: 4040010,
                errorMessage: "Transaction id not found.",
              }),
              { status: 404 },
            )
          : new Response(JSON.stringify(activeStatus("txn-1")), {
              status: 200,
            }),
      );
    const refusal = await load();

    expect(await refusal("txn-1")).toBeNull();
    expect(
      fetchSpy.mock.calls.map(([url]) => new URL(String(url)).hostname),
    ).toEqual(["api.storekit.apple.com", "api.storekit-sandbox.apple.com"]);
    for (const [, init] of fetchSpy.mock.calls) {
      expect(init?.signal).toBeInstanceOf(AbortSignal);
    }
    expect(mockReportError).not.toHaveBeenCalled();
  });
});
