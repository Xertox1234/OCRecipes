// @vitest-environment jsdom
import AsyncStorage from "@react-native-async-storage/async-storage";
import { act, renderHook } from "@testing-library/react";

import { ApiError } from "@/lib/api-error";
import {
  clearJobs,
  dropJob,
  getJobs,
  putAway,
  watchTopic,
  type Job,
} from "@/lib/jobs";
import type { PhotoAnalysisResponse } from "@/lib/photo-upload";
import {
  canStillAsk,
  deleteLeftPictures,
  holdPhoto,
  photoTopic,
  retryPhoto,
  usePhotoJob,
} from "../photo-job";

const m = vi.hoisted(() => ({
  upload: vi.fn(),
  remove: vi.fn((_uri: string, _options?: object) => Promise.resolve()),
  token: "mine" as string | null,
}));
vi.mock("@/lib/photo-upload", () => ({ uploadPhotoForAnalysis: m.upload }));
vi.mock("expo-file-system/legacy", () => ({ deleteAsync: m.remove }));
vi.mock("@/lib/token-storage", () => ({
  tokenStorage: {
    get: () =>
      m.token === "unreadable"
        ? Promise.reject(new Error("locked"))
        : Promise.resolve(m.token),
  },
}));

const PIC = "file:///cache/meal.jpg";
const answer = {
  sessionId: "s1",
  intent: "log",
  foods: [],
  overallConfidence: 0.9,
  needsFollowUp: false,
  followUpQuestions: [],
} satisfies PhotoAnalysisResponse;

/** One upload under way, to end when the test wants. */
interface Upload {
  signal: AbortSignal;
  land: (value?: PhotoAnalysisResponse) => Promise<void>;
  fail: (error?: Error) => Promise<void>;
}
let uploads: Upload[] = [];
const flush = async () => {
  for (let i = 0; i < 10; i++) await act(async () => {});
};
const deleted = () => m.remove.mock.calls.map(([uri]) => uri);
const words = () => getJobs().map((job: Job) => job.words);
const photo = (uri = PIC) => renderHook(() => usePhotoJob(uri)).result.current;

/** What closes the pages a test left open. */
let open: (() => void)[] = [];

/** The page, in front: as the screen does it. */
async function openPage(uri = PIC, intent: "log" | "identify" = "log") {
  let leaveFront = () => {};
  let close = () => {};
  act(() => {
    leaveFront = watchTopic(photoTopic(uri));
    close = holdPhoto(uri, intent);
    open.push(close);
  });
  await flush();
  return {
    cover: () => act(() => leaveFront()),
    close: async () => {
      act(() => {
        leaveFront();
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
  uploads = [];
  m.token = "mine";
  m.remove.mockClear();
  m.upload.mockReset().mockImplementation(
    (_uri: string, _intent: string, signal: AbortSignal) =>
      new Promise((resolve, reject) => {
        uploads.push({
          signal,
          land: async (value = answer) => {
            resolve(value);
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
afterEach(() => {
  act(() => open.forEach((close) => close()));
  open = [];
  vi.useRealTimers();
});

describe("a food photo that is read in the background", () => {
  it("stays off the pill while its page is in front, and goes with it once seen", async () => {
    const page = await openPage();
    expect(m.upload).toHaveBeenCalledExactlyOnceWith(
      PIC,
      "log",
      expect.any(AbortSignal),
    );
    expect(getJobs()).toEqual([]);
    await uploads[0].land();
    expect(getJobs()).toEqual([]);
    expect(photo()?.result).toBe(answer);
    expect(deleted()).toEqual([]);
    await page.close();
    expect(photo()).toBeNull();
    expect(deleted()).toEqual([PIC]);
  });

  it("goes on when the page is closed, and its result is there when opened", async () => {
    await (await openPage()).close();
    expect(uploads[0].signal.aborted).toBe(false);
    expect(deleted()).toEqual([]);
    expect(words()).toEqual(["Reading your photo"]);

    await uploads[0].land();
    expect(getJobs()).toMatchObject([
      {
        state: "ready",
        words: "Your meal is ready to log",
        target: { kind: "photo", imageUri: PIC, intent: "log" },
      },
    ]);
    // A tap on the pill: the job leaves the list, then the page comes.
    act(() => dropJob(getJobs()[0].id));
    expect(deleted()).toEqual([]);
    const page = await openPage();
    expect(photo()?.result).toBe(answer);
    expect(m.upload).toHaveBeenCalledOnce();
    await page.close();
    expect(deleted()).toEqual([PIC]);
  });

  it("says a photo that isn't for logging is ready, not to log", async () => {
    await (await openPage(PIC, "identify")).close();
    await uploads[0].land();
    expect(words()).toEqual(["Your photo is ready"]);
  });

  it("is on one place only when it ends as the page closes", async () => {
    // No longer in front, but not taken away yet.
    const page = await openPage();
    page.cover();
    await uploads[0].land();
    await page.close();
    expect(words()).toEqual(["Your meal is ready to log"]);
    expect(photo()?.result).toBe(answer);
    expect(deleted()).toEqual([]);
  });

  it("keeps the picture and the result while another page is over this one", async () => {
    const page = await openPage();
    await uploads[0].land();
    page.cover();
    await flush();
    expect(deleted()).toEqual([]);
    expect(photo()?.result).toBe(answer);
  });

  it("keeps what the page under it shows when its pill is put away", async () => {
    const page = await openPage();
    page.cover();
    await uploads[0].land();
    act(() => putAway(getJobs()[0].id));
    await flush();
    expect(photo()?.result).toBe(answer);
    expect(deleted()).toEqual([]);
    await page.close();
    expect(deleted()).toEqual([PIC]);
  });

  it("goes when its result is put away unopened", async () => {
    await (await openPage()).close();
    await uploads[0].land();
    act(() => putAway(getJobs()[0].id));
    await flush();
    expect(photo()).toBeNull();
    expect(deleted()).toEqual([PIC]);
  });

  it("comes back when it was put away while it was read", async () => {
    await (await openPage()).close();
    act(() => putAway(getJobs()[0].id));
    expect(uploads[0].signal.aborted).toBe(false);
    await uploads[0].land();
    expect(words()).toEqual(["Your meal is ready to log"]);
  });

  it("says it failed, and is read again from the same picture", async () => {
    await (await openPage()).close();
    await uploads[0].fail();
    expect(getJobs()).toMatchObject([
      {
        state: "failed",
        words: "Couldn't read your photo",
        target: { kind: "photo", imageUri: PIC, intent: "log" },
      },
    ]);
    act(() => dropJob(getJobs()[0].id));
    await openPage();
    expect(photo()?.error).toBe(
      "Couldn't analyze this photo. Please try again.",
    );
    act(() => retryPhoto(PIC));
    await flush();
    expect(photo()).toMatchObject({ error: null, result: null });
    expect(m.upload).toHaveBeenCalledTimes(2);
    expect(m.upload.mock.calls[1][0]).toBe(PIC);
    await uploads[1].land();
    expect(photo()?.result).toBe(answer);
    expect(deleted()).toEqual([]);
  });

  it("asks for another picture when this one is too large", async () => {
    await openPage();
    await uploads[0].fail(new ApiError("no", "IMAGE_TOO_LARGE"));
    expect(photo()?.retake).toBe(true);
  });

  it("reads the picture anew when it is picked for something else", async () => {
    await (await openPage(PIC, "log")).close();
    await openPage(PIC, "identify");
    expect(uploads[0].signal.aborted).toBe(true);
    expect(m.upload.mock.calls.map(([, intent]) => intent)).toEqual([
      "log",
      "identify",
    ]);
    await uploads[0].land();
    expect(photo()?.result).toBeNull();
    expect(deleted()).toEqual([]);
  });

  it("stops, and deletes every picture, when the person signs out", async () => {
    const OTHER = "file:///cache/other.jpg";
    await (await openPage()).close();
    await (await openPage(OTHER)).close();
    await uploads[1].land();
    act(() => clearJobs());
    await flush();
    expect(uploads[0].signal.aborted).toBe(true);
    expect(deleted().sort()).toEqual([PIC, OTHER].sort());
    await uploads[0].land();
    expect(getJobs()).toEqual([]);
    expect(photo()).toBeNull();
    expect(photo(OTHER)).toBeNull();
  });

  it.each(["in front", "under another page"])(
    "goes at once on sign-out, seen already, on a page still %s",
    async (where) => {
      const page = await openPage();
      if (where !== "in front") page.cover();
      await uploads[0].land();
      act(() => clearJobs());
      await flush();
      expect(photo()).toBeNull();
      expect(deleted()).toEqual([PIC]);
      await page.close();
      expect(deleted()).toEqual([PIC]);
    },
  );

  it("never hangs when who is signed in can't be read", async () => {
    m.token = "unreadable";
    await (await openPage()).close();
    await uploads[0].fail();
    expect(photo()).toBeNull();
    expect(getJobs()).toEqual([]);
    expect(deleted()).toEqual([PIC]);

    m.token = "mine";
    await (await openPage()).close();
    m.token = "unreadable";
    await uploads.at(-1)?.land();
    expect(photo()).toBeNull();
    expect(getJobs()).toEqual([]);

    // With a page waiting, it says so, and shows nothing of what was read.
    m.token = "mine";
    await openPage();
    m.token = "unreadable";
    await uploads.at(-1)?.land();
    expect(photo()).toMatchObject({ result: null });
    expect(photo()?.error).toContain("Couldn't analyze");
  });

  it("leaves the new reading alone when the stopped one ends late", async () => {
    await (await openPage(PIC, "log")).close();
    await openPage(PIC, "identify");
    // It would look like someone else's, and end what is read now.
    m.token = "unreadable";
    await uploads[0].fail();
    expect(photo()).toMatchObject({ intent: "identify", error: null });
    expect(deleted()).toEqual([]);
  });

  it("throws away what lands for someone else", async () => {
    await (await openPage()).close();
    m.token = "theirs";
    await uploads[0].land();
    expect(getJobs()).toEqual([]);
    expect(photo()).toBeNull();
    expect(deleted()).toEqual([PIC]);
  });

  it("asks no more questions from 30 minutes after it was read", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    await openPage();
    await uploads[0].land();
    expect(canStillAsk(photo())).toBe(true);
    vi.setSystemTime(Date.now() + 30 * 60_000);
    expect(canStillAsk(photo())).toBe(false);
  });

  it("deletes at the next start what a closed app left, not what is read now", async () => {
    await AsyncStorage.setItem(
      "@ocrecipes/photo_jobs",
      JSON.stringify(["file:///cache/old.jpg"]),
    );
    const swept = deleteLeftPictures();
    await openPage();
    await swept;
    expect(deleted()).toEqual(["file:///cache/old.jpg"]);
    // Closed in the middle: only the one being read is still written down.
    expect(await AsyncStorage.getItem("@ocrecipes/photo_jobs")).toBe(
      JSON.stringify([PIC]),
    );
  });

  it("never deletes at the start one that is being read already", async () => {
    await openPage();
    await deleteLeftPictures();
    expect(deleted()).toEqual([]);
  });

  it("starts even when the list of pictures can't be read", async () => {
    await AsyncStorage.setItem("@ocrecipes/photo_jobs", "not json");
    await expect(deleteLeftPictures()).resolves.toBeUndefined();
  });
});
