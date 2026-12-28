// @vitest-environment jsdom
import AsyncStorage from "@react-native-async-storage/async-storage";
import { act, renderHook } from "@testing-library/react";
import { ErrorCode } from "@shared/constants/error-codes";
import type { ReceiptAnalysisResult } from "@shared/schemas/receipt";

import { ApiError } from "@/lib/api-error";
import {
  clearJobs,
  getJobs,
  putAway,
  receiptTopic,
  watchTopic,
} from "@/lib/jobs";
import { deleteLeftPictures } from "@/lib/left-pictures";
import {
  holdReceipt,
  retryReceipt,
  stopReceipt,
  useReceiptJob,
} from "../receipt-job";

const m = vi.hoisted(() => ({
  scan: vi.fn(),
  report: vi.fn(),
  remove: vi.fn((_uri: string, _options?: object) => Promise.resolve()),
}));
vi.mock("@/lib/receipt-scan", () => ({ scanReceipt: m.scan }));
vi.mock("@/lib/reporter", () => ({ reportError: m.report }));
vi.mock("expo-file-system/legacy", () => ({ deleteAsync: m.remove }));

const A = ["file:///cache/a1.jpg", "file:///cache/a2.jpg"];
const B = ["file:///cache/b1.jpg"];
const answer: ReceiptAnalysisResult = {
  items: [],
  isPartialExtraction: false,
  overallConfidence: 0.9,
};

/** One reading under way, to end when the test wants. */
interface Scan {
  uris: string[];
  signal: AbortSignal;
  land: () => Promise<void>;
  fail: (error?: Error) => Promise<void>;
}
let scans: Scan[] = [];
const flush = async () => {
  for (let i = 0; i < 10; i++) await act(async () => {});
};
const deleted = () => m.remove.mock.calls.map(([uri]) => uri);
const words = () => getJobs().map((job) => job.words);
const receipt = (uris = A) =>
  renderHook(() => useReceiptJob(uris)).result.current;

/** What closes the pages a test left open. */
let open: (() => void)[] = [];

/** The page, in front: as the screen does it. */
async function openPage(uris = A) {
  let leaveFront = () => {};
  let close = () => {};
  act(() => {
    leaveFront = watchTopic(receiptTopic(uris));
    const leave = holdReceipt(uris);
    close = () => {
      leaveFront();
      leave();
    };
    open.push(close);
  });
  await flush();
  return {
    cover: () => act(() => leaveFront()),
    close: async () => {
      act(() => {
        close();
        open = open.filter((one) => one !== close);
      });
      await flush();
    },
  };
}

beforeEach(async () => {
  act(() => clearJobs());
  await flush();
  scans = [];
  m.remove.mockClear();
  m.report.mockClear();
  m.scan.mockReset().mockImplementation(
    (uris: string[], signal: AbortSignal) =>
      new Promise((resolve, reject) => {
        scans.push({
          uris,
          signal,
          land: async () => {
            resolve(answer);
            await flush();
          },
          fail: async (error = new Error("offline")) => {
            reject(error);
            await flush();
          },
        });
      }),
  );
  await AsyncStorage.clear();
});

afterEach(async () => {
  act(() => open.forEach((close) => close()));
  open = [];
  await flush();
});

describe("a receipt is read outside its page", () => {
  it("goes on when the page closes, and is there when it opens again", async () => {
    const page = await openPage();
    expect(receipt()?.state).toBe("reading");
    expect(words()).toEqual([]);
    await page.close();
    expect(scans[0].signal.aborted).toBe(false);
    expect(words()).toEqual(["Reading your receipt"]);

    await scans[0].land();
    expect(getJobs()).toMatchObject([
      {
        state: "ready",
        words: "Your receipt is ready",
        target: { kind: "receipt", photoUris: A },
      },
    ]);
    expect(deleted()).toEqual([]);

    const again = await openPage([...A]);
    expect(receipt()).toMatchObject({ state: "ready", result: answer });
    expect(scans).toHaveLength(1);
    await again.close();
    expect(deleted()).toEqual(A);
    expect(receipt()).toBeNull();
  });

  it("says nothing on the pill when it ends in front of the person", async () => {
    const page = await openPage();
    await scans[0].land();
    expect(receipt()?.state).toBe("ready");
    expect(words()).toEqual([]);
    await page.close();
    expect(deleted()).toEqual(A);
  });

  it("a failure can be read again, from the same pictures", async () => {
    const page = await openPage();
    await page.close();
    await scans[0].fail();
    expect(words()).toEqual(["Couldn't read your receipt"]);
    await openPage();
    expect(receipt()?.state).toBe("failed");
    act(() => retryReceipt(A));
    await flush();
    expect(receipt()?.state).toBe("reading");
    expect(scans[1].uris).toEqual(A);
    await scans[1].land();
    expect(receipt()?.state).toBe("ready");
    expect(deleted()).toEqual([]);
  });

  it("reports what broke, but not what the server refused", async () => {
    await openPage();
    const broke = new Error("offline");
    await scans[0].fail(broke);
    expect(m.report).toHaveBeenCalledExactlyOnceWith(broke, "receipt scan");
    act(() => retryReceipt(A));
    await flush();
    await scans[1].fail(new ApiError("Limit", ErrorCode.RATE_LIMITED, 429));
    expect(receipt()?.state).toBe("failed");
    expect(m.report).toHaveBeenCalledOnce();
  });

  it("says so when the server is still reading another one", async () => {
    await openPage();
    await scans[0].fail(new ApiError("Busy", ErrorCode.REQUEST_IN_FLIGHT, 409));
    expect(receipt()).toMatchObject({ state: "failed", busy: true });
  });

  it("put away once it ended, it is gone with its pictures", async () => {
    const page = await openPage();
    await page.close();
    await scans[0].land();
    act(() => putAway(getJobs()[0].id));
    expect(deleted()).toEqual(A);
    expect(receipt()).toBeNull();
  });

  it("signing out stops it and deletes its pictures, also under a page", async () => {
    await openPage();
    act(() => clearJobs());
    expect(scans[0].signal.aborted).toBe(true);
    expect(deleted()).toEqual(A);
    await scans[0].land();
    expect(getJobs()).toEqual([]);
    expect(receipt()).toBeNull();
  });

  it("the next start deletes the pictures of an app closed in the middle, not those being read", async () => {
    await AsyncStorage.setItem(
      "@ocrecipes/photo_jobs",
      JSON.stringify(["file:///cache/old.jpg"]),
    );
    const swept = deleteLeftPictures();
    await openPage();
    await swept;
    await flush();
    expect(deleted()).toEqual(["file:///cache/old.jpg"]);
    expect(await AsyncStorage.getItem("@ocrecipes/photo_jobs")).toBe(
      JSON.stringify(A),
    );
  });
});

describe("a second receipt while one is being read", () => {
  it("waits and sends nothing, then is read once the first has ended", async () => {
    const first = await openPage();
    await first.close();
    await openPage(B);
    expect(receipt(B)?.state).toBe("waiting");
    expect(scans).toHaveLength(1);
    expect(scans[0].signal.aborted).toBe(false);

    await scans[0].land();
    expect(receipt(B)?.state).toBe("reading");
    expect(scans[1].uris).toEqual(B);
    expect(receipt()?.state).toBe("ready");
    expect(words()).toEqual(["Your receipt is ready"]);
  });

  it("closed while it waits, it is still read, and its pill says so", async () => {
    const first = await openPage();
    await first.close();
    const second = await openPage(B);
    await second.close();
    expect(deleted()).toEqual([]);
    expect(words()).toEqual(["Reading your receipt", "Your receipt is next"]);
    expect(getJobs()[1].target).toEqual({ kind: "receipt", photoUris: B });

    await scans[0].fail();
    expect(scans[1].uris).toEqual(B);
    expect(words()).toEqual([
      "Reading your receipt",
      "Couldn't read your receipt",
    ]);
    await scans[1].land();
    expect(receipt(B)?.state).toBe("ready");
  });

  it("swiped away while it waits, it stays away until it was read", async () => {
    const first = await openPage();
    await first.close();
    const second = await openPage(B);
    await second.close();
    act(() => putAway(getJobs()[1].id));
    await scans[0].land();
    expect(words()).toEqual(["Your receipt is ready"]);
    await scans[1].land();
    expect(words()).toEqual(["Your receipt is ready", "Your receipt is ready"]);
  });

  it("signing out never starts the one that waited", async () => {
    await openPage();
    await openPage(B);
    act(() => clearJobs());
    await flush();
    expect(scans).toHaveLength(1);
    expect(receipt(B)).toBeNull();
  });

  it("keeps a finished one that nobody opened", async () => {
    const first = await openPage();
    await first.close();
    await scans[0].land();
    await openPage(B);
    expect(scans).toHaveLength(2);
    expect(receipt()?.state).toBe("ready");
    expect(deleted()).toEqual([]);
  });
});

// The quick list can be added before the reading ends: its pill would offer
// the same food a second time.
describe("the person added the list already", () => {
  it("stops the reading, and nothing comes back", async () => {
    const page = await openPage();
    act(() => stopReceipt(A));
    expect(scans[0].signal.aborted).toBe(true);
    expect(receipt()?.state).toBe("stopped");
    await scans[0].fail();
    expect(receipt()?.state).toBe("stopped");
    expect(m.report).not.toHaveBeenCalled();
    await page.close();
    expect(getJobs()).toEqual([]);
    expect(deleted()).toEqual(A);
  });

  it("lets one that waited go ahead", async () => {
    await openPage();
    await openPage(B);
    act(() => stopReceipt(A));
    await flush();
    expect(receipt(B)?.state).toBe("reading");
  });

  // The add ends after its page closed.
  it("closed before the add was done, it goes with its pictures", async () => {
    const page = await openPage();
    await page.close();
    act(() => stopReceipt(A));
    expect(scans[0].signal.aborted).toBe(true);
    expect(getJobs()).toEqual([]);
    expect(deleted()).toEqual(A);
    expect(receipt()).toBeNull();
  });

  it("nor is one that was read meanwhile offered again", async () => {
    const page = await openPage();
    await page.close();
    await scans[0].land();
    act(() => stopReceipt(A));
    expect(getJobs()).toEqual([]);
    expect(deleted()).toEqual(A);
  });

  it("changes nothing about one that was read and is on its page", async () => {
    await openPage();
    await scans[0].land();
    act(() => stopReceipt(A));
    expect(receipt()?.state).toBe("ready");
  });
});
