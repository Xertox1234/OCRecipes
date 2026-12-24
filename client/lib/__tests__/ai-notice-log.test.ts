import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  clearAiNotices,
  readAiNotices,
  saveAiNotices,
  withShownNotice,
} from "../ai-notice-log";

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  vi.spyOn(AsyncStorage, "getItem").mockImplementation(
    async (k) => store.get(k) ?? null,
  );
  vi.spyOn(AsyncStorage, "setItem").mockImplementation(async (k, v) => {
    store.set(k, v);
  });
  vi.spyOn(AsyncStorage, "removeItem").mockImplementation(async (k) => {
    store.delete(k);
  });
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("ai-notice-log", () => {
  it("reads back what was shown, until sign-out", async () => {
    expect(await readAiNotices()).toEqual([]);
    saveAiNotices([{ after: null, at: 5 }]);
    expect(await readAiNotices()).toEqual([{ after: null, at: 5 }]);
    expect(await clearAiNotices()).toBe(true);
    expect(await readAiNotices()).toEqual([]);
  });

  it("reads a broken log as empty, so the notice shows again", async () => {
    for (const raw of ["{", '{"after":1}', '[{"after":"x","at":1}]']) {
      store.set("@ocrecipes/ai_notices", raw);
      expect(await readAiNotices()).toEqual([]);
    }
    vi.spyOn(AsyncStorage, "getItem").mockRejectedValue(new Error("disk"));
    expect(await readAiNotices()).toEqual([]);
  });

  it("says when the sweep failed", async () => {
    vi.spyOn(AsyncStorage, "removeItem").mockRejectedValue(new Error("disk"));
    expect(await clearAiNotices()).toBe(false);
  });

  it("moves the time on at the same place, and keeps the newest 50", () => {
    const one = [{ after: 3, at: 1 }];
    expect(withShownNotice(one, { after: 3, at: 9 })).toEqual([
      { after: 3, at: 9 },
    ]);
    const many = Array.from({ length: 50 }, (_, i) => ({ after: i, at: i }));
    const next = withShownNotice(many, { after: 50, at: 50 });
    expect(next).toHaveLength(50);
    expect(next[0].after).toBe(1);
  });
});
