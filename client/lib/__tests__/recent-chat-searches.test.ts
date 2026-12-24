import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  clearChatSearches,
  readChatSearches,
  saveChatSearches,
  withChatSearch,
} from "../recent-chat-searches";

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

describe("recent-chat-searches", () => {
  it("reads back what was looked for, until sign-out", async () => {
    saveChatSearches("41", ["salmon"]);
    expect(await readChatSearches("41")).toEqual(["salmon"]);
    expect(await clearChatSearches()).toBe(true);
    expect(await readChatSearches("41")).toEqual([]);
  });

  // A sign-out whose clearing failed leaves them there.
  it("shows them to nobody else", async () => {
    saveChatSearches("41", ["salmon"]);
    expect(await readChatSearches("42")).toEqual([]);
    expect(await readChatSearches(null)).toEqual([]);
    // Nor do the next user's go to the first one.
    saveChatSearches("42", ["rice"]);
    expect(await readChatSearches("41")).toEqual([]);
    saveChatSearches(null, ["tofu"]);
    expect(await readChatSearches("42")).toEqual(["rice"]);
  });

  it("reads a broken list as empty", async () => {
    for (const raw of ["{", '{"a":1}', '["salmon"]']) {
      store.set("@ocrecipes/chat_searches", raw);
      expect(await readChatSearches("41")).toEqual([]);
    }
    vi.spyOn(AsyncStorage, "getItem").mockRejectedValue(new Error("disk"));
    expect(await readChatSearches("41")).toEqual([]);
  });

  it("says when the sweep failed", async () => {
    vi.spyOn(AsyncStorage, "removeItem").mockRejectedValue(new Error("disk"));
    expect(await clearChatSearches()).toBe(false);
  });

  it("puts the newest first, once, and keeps five", () => {
    expect(withChatSearch(["rice", "Salmon"], " salmon ")).toEqual([
      "salmon",
      "rice",
    ]);
    expect(withChatSearch(["a1", "b1", "c1", "d1", "e1"], "f1")).toEqual([
      "f1",
      "a1",
      "b1",
      "c1",
      "d1",
    ]);
    // Too little to look for.
    expect(withChatSearch(["rice"], "s")).toEqual(["rice"]);
  });
});
