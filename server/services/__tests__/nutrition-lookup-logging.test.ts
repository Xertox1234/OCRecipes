import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

import {
  lookupNutrition,
  batchNutritionLookup,
  _resetCNFCacheForTesting,
} from "../nutrition-lookup";
import { _resetUSDABreakerForTesting } from "../usda-lookup";

// The logger mixin adds userId to every in-request line, so a food name on
// an info/warn/error line is a per-user record of what someone ate
// (docs/solutions/conventions/log-field-next-to-the-mixin-user-id-is-a-per-user-record-2026-11-14.md).
const { serviceLog } = vi.hoisted(() => {
  const serviceLog = {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    child: vi.fn(),
  };
  serviceLog.child.mockReturnValue(serviceLog);
  return { serviceLog };
});

vi.mock("../../lib/logger", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../lib/logger")>()),
  createServiceLogger: () => serviceLog,
}));

vi.mock("../../db", () => ({
  db: {
    select: vi.fn().mockReturnValue({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue([]),
      }),
    }),
    insert: vi.fn().mockReturnValue({
      values: vi.fn().mockReturnValue({
        onConflictDoUpdate: vi.fn().mockResolvedValue(undefined),
        onConflictDoNothing: vi.fn().mockResolvedValue(undefined),
      }),
    }),
  },
}));

const mockFetch = vi.fn();
vi.stubGlobal("fetch", mockFetch);

function sources(apiNinjas: () => Promise<unknown>) {
  mockFetch.mockImplementation((url: string) => {
    const { hostname, pathname } = new URL(url);
    if (hostname === "api.api-ninjas.com") return apiNinjas();
    if (pathname.includes("/fdc/v1/foods/search"))
      return Promise.resolve({ ok: true, json: async () => ({ foods: [] }) });
    return Promise.resolve({ ok: true, json: async () => [] }); // CNF
  });
}

/** Every argument passed to an info, warn or error line. */
function loggedAtInfoOrAbove(): string {
  return JSON.stringify(
    [serviceLog.info, serviceLog.warn, serviceLog.error].flatMap(
      (fn) => fn.mock.calls,
    ),
  );
}

describe("nutrition-lookup log lines carry no food name", () => {
  const originalKey = process.env.API_NINJAS_KEY;

  beforeEach(() => {
    vi.clearAllMocks();
    serviceLog.child.mockReturnValue(serviceLog);
    _resetCNFCacheForTesting();
    _resetUSDABreakerForTesting();
    process.env.API_NINJAS_KEY = "test-key";
  });

  afterEach(() => {
    if (originalKey === undefined) delete process.env.API_NINJAS_KEY;
    else process.env.API_NINJAS_KEY = originalKey;
  });

  it("the premium-gated API Ninjas line has no query", async () => {
    sources(() =>
      Promise.resolve({
        ok: true,
        json: async () => [
          {
            name: "zzmarker gated kombucha",
            calories: "Only available for premium subscribers.",
            serving_size_g: 100,
            protein_g: "Only available for premium subscribers.",
            fat_total_g: 0.2,
            carbohydrates_total_g: 7,
            fiber_g: 0,
            sugar_g: 3,
            sodium_mg: 2,
          },
        ],
      }),
    );
    expect(await lookupNutrition("zzmarker gated kombucha")).toBeNull();
    expect(JSON.stringify(serviceLog.info.mock.calls)).toContain(
      "premium-gated",
    );
    expect(loggedAtInfoOrAbove()).not.toContain("zzmarker");
  });

  it("the batch outage line has no item", async () => {
    sources(() =>
      Promise.resolve({ ok: false, status: 503, json: async () => ({}) }),
    );
    const results = await batchNutritionLookup(["zzmarker outage stew"]);
    expect(results.get("zzmarker outage stew")).toBeNull();
    expect(serviceLog.warn).toHaveBeenCalledWith(
      "nutrition sources unavailable for batch item",
    );
    expect(loggedAtInfoOrAbove()).not.toContain("zzmarker");
  });
});
