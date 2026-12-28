// @vitest-environment jsdom
import { ErrorCode } from "@shared/constants/error-codes";
import { SCAN_TIMEOUT_MS, scanReceipt } from "../receipt-scan";
import { File as MockExpoFile } from "../../../test/mocks/expo-file-system";

const {
  mockTokenGet,
  mockCompressImage,
  mockCleanupImage,
  mockLogWarn,
  mockLogInfo,
  mockNotifyIfSessionExpired,
} = vi.hoisted(() => ({
  mockNotifyIfSessionExpired: vi.fn(),
  mockTokenGet: vi.fn(),
  mockCompressImage: vi.fn(),
  mockCleanupImage: vi.fn(),
  mockLogWarn: vi.fn(),
  mockLogInfo: vi.fn(),
}));

vi.mock("@/lib/logger", () => ({
  logger: { warn: mockLogWarn, info: mockLogInfo, error: vi.fn() },
}));

vi.mock("@/lib/query-client", () => ({
  getApiUrl: () => "http://localhost:3000",
  notifyIfSessionExpired: (...args: unknown[]) =>
    mockNotifyIfSessionExpired(...args),
}));

vi.mock("@/lib/token-storage", () => ({
  tokenStorage: { get: () => mockTokenGet() },
}));

vi.mock("@/lib/image-compression", () => ({
  compressImage: (...args: unknown[]) => mockCompressImage(...args),
  cleanupImage: (...args: unknown[]) => mockCleanupImage(...args),
}));

// `expo/fetch` (the global fetch since Expo SDK 57) only serializes FormData
// parts that are strings, Blobs, or objects with `bytes()` — a React Native
// `{ uri, type, name }` object throws "Unsupported FormDataPart implementation"
// on device. jsdom's FormData stringifies anything, so assert the part type.
vi.mock(
  "expo-file-system",
  () => import("../../../test/mocks/expo-file-system"),
);

const scan = (uris: string[]) =>
  scanReceipt(uris, new AbortController().signal);

describe("scanReceipt", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockTokenGet.mockResolvedValue("test-token");
    mockCompressImage.mockResolvedValue({ uri: "file://compressed.jpg" });
    mockCleanupImage.mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("stopped, rejects as AbortError even when expo/fetch rejects with a plain Error (M-obs-1)", async () => {
    // expo/fetch (the global fetch on a device) rejects an abort before
    // headers as a plain Error, not an AbortError. A cancel the person caused
    // is not a failure: no log, and the smaller copies are deleted.
    const fetchMock = vi.fn(
      (_url: string, init: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener("abort", () =>
            reject(new Error("fetch failed: Fetch request has been canceled")),
          );
        }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const stop = new AbortController();
    const outcome = scanReceipt(["file://photo.jpg"], stop.signal).catch(
      (e: unknown) => e,
    );
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    stop.abort();

    expect(await outcome).toMatchObject({ name: "AbortError" });
    expect(mockLogWarn).not.toHaveBeenCalled();
    expect(mockCleanupImage).toHaveBeenCalledWith("file://compressed.jpg");
  });

  it("stopped while it makes the pictures smaller, sends nothing", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const stop = new AbortController();
    mockCompressImage.mockImplementation(async () => {
      stop.abort();
      return { uri: "file://compressed.jpg" };
    });
    await expect(
      scanReceipt(["file://a.jpg", "file://b.jpg"], stop.signal),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(mockCompressImage).toHaveBeenCalledOnce();
  });

  // Android has no read timeout, and the next receipt waits for this one.
  it.each(["the request", "the body of the answer"])(
    "gives up when %s never ends",
    async (stuck) => {
      vi.useFakeTimers();
      try {
        const never = new Promise<never>(() => {});
        let sent: AbortSignal | null | undefined;
        vi.stubGlobal("fetch", (_url: string, init: RequestInit) => {
          sent = init.signal;
          return stuck === "the request"
            ? never
            : Promise.resolve({ ok: true, json: () => never });
        });
        const outcome = scan(["file://a.jpg"]).catch((e: unknown) => e);
        await vi.advanceTimersByTimeAsync(SCAN_TIMEOUT_MS - 1);
        expect(sent?.aborted).toBe(false);
        await vi.advanceTimersByTimeAsync(1);
        expect(await outcome).toMatchObject({ name: "TimeoutError" });
        expect(sent?.aborted).toBe(true);
        expect(mockCleanupImage).toHaveBeenCalledWith("file://compressed.jpg");
      } finally {
        vi.useRealTimers();
      }
    },
  );

  it("keeps the server's code and status", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: false,
        status: 409,
        json: async () => ({ error: "Busy", code: "REQUEST_IN_FLIGHT" }),
      })),
    );
    await expect(scan(["file://a.jpg"])).rejects.toMatchObject({
      message: "Busy",
      code: ErrorCode.REQUEST_IN_FLIGHT,
      status: 409,
    });
  });

  // Camera audit 2026-11-21 M4: the receipt upload sends its own bearer, so
  // a revoked token must reach the shared session-expiry check.
  it("passes a 401 response to the session-expiry check", async () => {
    const response = {
      ok: false,
      status: 401,
      json: async () => ({ error: "Token expired", code: "TOKEN_EXPIRED" }),
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => response),
    );

    await expect(scan(["file://a.jpg"])).rejects.toThrow();
    expect(mockNotifyIfSessionExpired).toHaveBeenCalledWith(
      response,
      "test-token",
    );
  });

  it("appends each compressed photo as a file object expo/fetch can send", async () => {
    const append = vi.spyOn(FormData.prototype, "append");
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        items: [],
        isPartialExtraction: false,
        overallConfidence: 1,
      }),
    }));
    vi.stubGlobal("fetch", fetchMock);

    await scan(["file://a.jpg", "file://b.jpg"]);
    expect(fetchMock).toHaveBeenCalledOnce();
    const photoParts = append.mock.calls.filter(([name]) => name === "photos");
    expect(photoParts).toHaveLength(2);
    for (const [, part] of photoParts) {
      expect(part).toBeInstanceOf(MockExpoFile);
      expect((part as unknown as { uri: string }).uri).toBe(
        "file://compressed.jpg",
      );
    }
    append.mockRestore();
  });

  // A failed scan shows only "Could not read the receipt". Nightly E2E runs
  // ended there with no request reaching the server and nothing in any log,
  // so the step that failed could not be told apart. Name it.
  describe("logs the step a failed scan stopped at", () => {
    const okResult = {
      items: [],
      isPartialExtraction: false,
      overallConfidence: 1,
    };

    it("names compress when compression rejects", async () => {
      const failure = new Error("Image resize timed out after 30000 ms");
      mockCompressImage.mockRejectedValue(failure);
      const fetchMock = vi.fn();
      vi.stubGlobal("fetch", fetchMock);

      await expect(scan(["file://photo.jpg"])).rejects.toThrow();
      expect(fetchMock).not.toHaveBeenCalled();
      expect(mockLogWarn).toHaveBeenCalledWith(
        expect.stringMatching(/^Receipt scan failed at compress after \d+ ms$/),
        failure,
      );
    });

    it("names upload when the request itself rejects", async () => {
      const failure = new TypeError("Network request failed");
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => {
          throw failure;
        }),
      );

      await expect(scan(["file://photo.jpg"])).rejects.toThrow();
      expect(mockLogWarn).toHaveBeenCalledWith(
        expect.stringMatching(/^Receipt scan failed at upload after \d+ ms$/),
        failure,
      );
    });

    it("logs each step's duration when the scan succeeds", async () => {
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => ({ ok: true, json: async () => okResult })),
      );

      await scan(["file://photo.jpg"]);
      expect(mockLogWarn).not.toHaveBeenCalled();
      expect(mockLogInfo).toHaveBeenCalledWith(
        expect.stringMatching(
          /^Receipt scan took compress \d+ ms, upload \d+ ms, response \d+ ms$/,
        ),
      );
    });
  });
});
