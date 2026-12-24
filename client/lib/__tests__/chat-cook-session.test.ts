import { beforeEach, describe, expect, it, vi } from "vitest";

const { storage } = vi.hoisted(() => ({
  storage: { getItem: vi.fn(), setItem: vi.fn(), removeItem: vi.fn() },
}));
vi.mock("@react-native-async-storage/async-storage", () => ({
  default: storage,
}));

const T0 = 1_800_000_000_000;
const RECIPE = {
  recipeId: 7,
  recipeType: "community" as const,
  title: "Bean chili",
  servings: null,
};
const EIGHT = { seconds: 480, label: "8 min" };

// A fresh module each time: what an app restart is.
const load = () => {
  vi.resetModules();
  return import("../chat-cook-session");
};
const saved = () => JSON.parse(storage.setItem.mock.lastCall?.[1] as string);
const restart = async (user: string, now = T0) => {
  storage.getItem.mockResolvedValue(storage.setItem.mock.lastCall?.[1] ?? null);
  const m = await load();
  await m.initChatCook(user, now);
  return m;
};

describe("chat cook session", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    storage.getItem.mockResolvedValue(null);
    storage.setItem.mockResolvedValue(undefined);
    storage.removeItem.mockResolvedValue(undefined);
  });

  const cooking = async () => {
    const m = await load();
    await m.initChatCook("u1", T0);
    m.startChatCook(RECIPE, T0);
    return m;
  };

  it("starts at the first card, and tells who is listening", async () => {
    const m = await load();
    await m.initChatCook("u1", T0);
    const heard = vi.fn();
    const stop = m.subscribeChatCook(heard);
    m.startChatCook(RECIPE, T0);
    expect(m.getChatCook()).toMatchObject({ ...RECIPE, card: 0, timers: [] });
    expect(heard).toHaveBeenCalledTimes(1);
    stop();
    m.setCookCard(1, T0);
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it("opens at the step when started, and docked after a restart", async () => {
    const m = await cooking();
    expect(m.isCookStepOpen()).toBe(true);
    const heard = vi.fn();
    m.subscribeChatCook(heard);
    m.setCookStepOpen(false);
    m.setCookStepOpen(false);
    expect(heard).toHaveBeenCalledTimes(1);
    // The same recipe again changes nothing but this.
    m.startChatCook(RECIPE, T0);
    expect(heard).toHaveBeenCalledTimes(2);
    expect(m.isCookStepOpen()).toBe(true);
    const again = await restart("u1");
    expect(again.getChatCook()).not.toBeNull();
    expect(again.isCookStepOpen()).toBe(false);
    m.endChatCook();
    expect(m.isCookStepOpen()).toBe(false);
  });

  it("takes new servings without losing the step", async () => {
    const m = await cooking();
    m.setCookCard(2, T0);
    m.startChatCook({ ...RECIPE, servings: 8 }, T0);
    expect(m.getChatCook()).toMatchObject({ card: 2, servings: 8 });
    // Opened again from a place that names none: the choice stands.
    m.startChatCook(RECIPE, T0);
    expect(m.getChatCook()).toMatchObject({ card: 2, servings: 8 });
    expect((await restart("u1")).getChatCook()).toMatchObject({ servings: 8 });
  });

  it("carries on with the recipe, step and timers after a restart", async () => {
    const m = await cooking();
    m.setCookCard(3, T0);
    m.tapCookTimer("3:0", EIGHT, 3, T0);
    const again = await restart("u1", T0 + 60_000);
    expect(again.getChatCook()).toMatchObject({
      ...RECIPE,
      card: 3,
      timers: [{ id: "3:0", stepNumber: 3, endsAt: T0 + 480_000 }],
    });
  });

  it("starts, pauses and carries on with taps, several at once", async () => {
    const m = await cooking();
    m.tapCookTimer("3:0", EIGHT, 3, T0);
    m.tapCookTimer("4:0", EIGHT, 4, T0);
    m.tapCookTimer("3:0", EIGHT, 3, T0 + 80_000);
    expect(m.getChatCook()?.timers).toMatchObject([
      { id: "3:0", leftMs: 400_000 },
      { id: "4:0", endsAt: T0 + 480_000 },
    ]);
    m.tapCookTimer("3:0", EIGHT, 3, T0 + 100_000);
    expect(m.getChatCook()?.timers[0]).toMatchObject({ endsAt: T0 + 500_000 });
    m.cancelCookTimer("4:0", T0);
    expect(m.getChatCook()?.timers).toHaveLength(1);
  });

  it("reports each ended timer once, also one that ended while closed", async () => {
    const m = await cooking();
    m.tapCookTimer("3:0", EIGHT, 3, T0);
    expect(m.takeFinishedTimers(T0 + 1_000)).toEqual([]);
    const again = await restart("u1", T0 + 3_600_000);
    expect(again.takeFinishedTimers(T0 + 3_600_000)).toMatchObject([
      { id: "3:0", label: "8 min", stepNumber: 3 },
    ]);
    expect(again.takeFinishedTimers(T0 + 3_600_000)).toEqual([]);
    expect(saved().session.timers).toEqual([]);
  });

  it("opens the same recipe where it was, and another from its start", async () => {
    const m = await cooking();
    m.setCookCard(2, T0);
    m.tapCookTimer("2:0", EIGHT, 2, T0);
    m.startChatCook(RECIPE, T0);
    expect(m.getChatCook()).toMatchObject({ card: 2 });
    expect(m.getChatCook()?.timers).toHaveLength(1);
    m.startChatCook({ ...RECIPE, recipeType: "mealPlan" }, T0);
    expect(m.getChatCook()).toMatchObject({ card: 0, timers: [] });
  });

  it("forgets the recipe when cooking ends", async () => {
    const m = await cooking();
    m.endChatCook();
    expect(m.getChatCook()).toBeNull();
    expect(storage.removeItem).toHaveBeenCalledTimes(1);
  });

  it("does not bring back yesterday's cooking", async () => {
    const m = await cooking();
    m.setCookCard(2, T0);
    const day = 24 * 60 * 60 * 1000;
    expect((await restart("u1", T0 + day - 1)).getChatCook()).not.toBeNull();
    expect((await restart("u1", T0 + day)).getChatCook()).toBeNull();
  });

  it("starts yesterday's recipe over when the app was never closed", async () => {
    const m = await cooking();
    m.setCookCard(2, T0);
    m.tapCookTimer("2:0", EIGHT, 2, T0);
    const day = 24 * 60 * 60 * 1000;
    m.startChatCook(RECIPE, T0 + day - 1);
    expect(m.getChatCook()?.card).toBe(2);
    m.startChatCook(RECIPE, T0 + day);
    expect(m.getChatCook()).toMatchObject({ card: 0, timers: [] });
  });

  it("does not report yesterday's timers", async () => {
    const m = await cooking();
    m.tapCookTimer("2:0", EIGHT, 2, T0);
    const day = 24 * 60 * 60 * 1000;
    expect(m.takeFinishedTimers(T0 + day)).toEqual([]);
    expect(m.takeFinishedTimers(T0 + day - 1)).toHaveLength(1);
  });

  it("drops yesterday's recipe still in memory when it reads again", async () => {
    const m = await cooking();
    const day = 24 * 60 * 60 * 1000;
    await m.initChatCook("u1", T0 + day - 1);
    expect(m.getChatCook()).not.toBeNull();
    await m.initChatCook("u1", T0 + day);
    expect(m.getChatCook()).toBeNull();
  });

  it("never shows one account's recipe to another", async () => {
    await cooking();
    expect((await restart("u2")).getChatCook()).toBeNull();
    // On the same run too: the memory is not carried across accounts.
    const m = await cooking();
    storage.getItem.mockResolvedValue(null);
    await m.initChatCook("u2", T0);
    expect(m.getChatCook()).toBeNull();
  });

  it.each([
    "not json",
    "null",
    "[]",
    '{"owner":"u1"}',
    `{"owner":"u1","session":{"recipeId":"7","recipeType":"community","title":"x","card":0,"timers":[],"at":${T0}}}`,
    `{"owner":"u1","session":{"recipeId":7,"recipeType":"community","title":"x","card":0,"timers":[{"id":"a"}],"at":${T0}}}`,
  ])("starts clean from unreadable data: %s", async (raw) => {
    storage.getItem.mockResolvedValue(raw);
    const m = await load();
    await m.initChatCook("u1", T0);
    expect(m.getChatCook()).toBeNull();
  });

  it("keeps a recipe started while the saved one was still being read", async () => {
    let answer: (raw: string | null) => void = () => {};
    storage.getItem.mockReturnValue(
      new Promise<string | null>((resolve) => {
        answer = resolve;
      }),
    );
    const m = await load();
    const reading = m.initChatCook("u1", T0);
    m.startChatCook({ ...RECIPE, recipeId: 8, title: "Soup" }, T0);
    answer(
      JSON.stringify({
        owner: "u1",
        session: { ...RECIPE, card: 2, timers: [], at: T0 },
      }),
    );
    await reading;
    expect(m.getChatCook()?.title).toBe("Soup");
  });

  it("does not bring back a recipe when another was ended during the read", async () => {
    let answer: (raw: string | null) => void = () => {};
    storage.getItem.mockReturnValue(
      new Promise<string | null>((resolve) => {
        answer = resolve;
      }),
    );
    const m = await load();
    const reading = m.initChatCook("u1", T0);
    m.startChatCook({ ...RECIPE, recipeId: 8, title: "Soup" }, T0);
    m.endChatCook();
    answer(
      JSON.stringify({
        owner: "u1",
        session: { ...RECIPE, card: 2, timers: [], at: T0 },
      }),
    );
    await reading;
    expect(m.getChatCook()).toBeNull();
  });

  it("keeps cooking when the phone refuses to save", async () => {
    storage.setItem.mockRejectedValue(new Error("full"));
    const m = await cooking();
    m.setCookCard(1, T0);
    expect(m.getChatCook()?.card).toBe(1);
  });

  it("clears at sign-out, and says when the disk refused", async () => {
    const m = await cooking();
    expect(await m.clearChatCook()).toBe(true);
    expect(m.getChatCook()).toBeNull();
    // Nobody is signed in: nothing may be written under the old account.
    storage.setItem.mockClear();
    m.startChatCook(RECIPE, T0);
    expect(storage.setItem).not.toHaveBeenCalled();
    storage.removeItem.mockRejectedValue(new Error("disk"));
    expect(await m.clearChatCook()).toBe(false);
  });
});
