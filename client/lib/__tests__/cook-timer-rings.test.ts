import { beforeEach, describe, expect, it, vi } from "vitest";

const { phone, storage } = vi.hoisted(() => ({
  phone: {
    granted: true,
    scheduled: [] as { identifier: string }[],
    schedule: vi.fn(),
    cancel: vi.fn(),
    ask: vi.fn(),
  },
  storage: {
    getItem: vi.fn(async () => null),
    setItem: vi.fn(async () => {}),
    removeItem: vi.fn(async () => {}),
  },
}));
vi.mock("@react-native-async-storage/async-storage", () => ({
  default: storage,
}));
vi.mock("expo-notifications", () => ({
  SchedulableTriggerInputTypes: { DATE: "date" },
  getPermissionsAsync: async () => ({
    status: phone.granted ? "granted" : "undetermined",
  }),
  requestPermissionsAsync: phone.ask,
  getAllScheduledNotificationsAsync: async () => [...phone.scheduled],
  scheduleNotificationAsync: phone.schedule,
  cancelScheduledNotificationAsync: phone.cancel,
}));

const T0 = 1_800_000_000_000;
const RECIPE = {
  recipeId: 7,
  recipeType: "community" as const,
  title: "Bean chili",
  servings: null,
};
const EIGHT = { seconds: 480, label: "8 min" };
const ids = () => phone.scheduled.map((n) => n.identifier);

const load = async () => {
  vi.resetModules();
  const cook = await import("../chat-cook-session");
  const rings = await import("../cook-timer-rings");
  rings.startCookTimerRings();
  await cook.initChatCook("1", T0);
  return { ...cook, ...rings };
};
/** Lets the queued work with the phone finish. */
const settle = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ now: T0 });
  phone.granted = true;
  phone.scheduled = [];
  phone.schedule.mockImplementation(async (n: { identifier: string }) => {
    phone.scheduled.push(n);
    return n.identifier;
  });
  phone.cancel.mockImplementation(async (id: string) => {
    phone.scheduled = phone.scheduled.filter((n) => n.identifier !== id);
  });
  return () => vi.useRealTimers();
});

describe("ringing for a cooking timer", () => {
  it("sets one notification for the moment the timer ends", async () => {
    const m = await load();
    m.startChatCook(RECIPE);
    m.tapCookTimer("3:0", EIGHT, 3);
    await settle();
    expect(phone.schedule).toHaveBeenCalledTimes(1);
    expect(phone.schedule).toHaveBeenCalledWith(
      expect.objectContaining({
        content: expect.objectContaining({
          title: "Timer done: 8 min",
          body: "Bean chili, step 3",
          sound: true,
          data: { type: "cook-timer", url: "ocrecipes://chat/0" },
        }),
        trigger: {
          type: "date",
          date: T0 + 480_000,
          channelId: "cook-timers",
        },
      }),
    );
    // Another step, with the same timers: nothing to change.
    m.setCookCard(4);
    await settle();
    expect(phone.schedule).toHaveBeenCalledTimes(1);
  });

  it("takes it away on pause, and sets the new moment on carry on", async () => {
    const m = await load();
    m.startChatCook(RECIPE);
    m.tapCookTimer("3:0", EIGHT, 3);
    await settle();
    await vi.advanceTimersByTimeAsync(60_000);
    m.tapCookTimer("3:0", EIGHT, 3);
    await settle();
    expect(ids()).toEqual([]);
    await vi.advanceTimersByTimeAsync(60_000);
    m.tapCookTimer("3:0", EIGHT, 3);
    await settle();
    expect(phone.scheduled).toHaveLength(1);
    expect(phone.schedule.mock.lastCall?.[0].trigger.date).toBe(T0 + 540_000);
  });

  it.each(["endChatCook", "clearChatCook"] as const)(
    "takes every one away on %s",
    async (how) => {
      const m = await load();
      m.startChatCook(RECIPE);
      m.tapCookTimer("3:0", EIGHT, 3);
      m.tapCookTimer("4:0", EIGHT, 4);
      await settle();
      expect(ids()).toHaveLength(2);
      void m[how]();
      await settle();
      expect(ids()).toEqual([]);
    },
  );

  it("leaves a Coach reminder alone", async () => {
    phone.scheduled = [{ identifier: "a-reminder" }];
    const m = await load();
    m.startChatCook(RECIPE);
    m.tapCookTimer("3:0", EIGHT, 3);
    await settle();
    m.endChatCook();
    await settle();
    expect(ids()).toEqual(["a-reminder"]);
  });

  // Ended while the phone was still being told to set it.
  it("leaves none behind when a timer is stopped at once", async () => {
    const m = await load();
    m.startChatCook(RECIPE);
    let done = () => {};
    phone.schedule.mockImplementationOnce(
      (n: { identifier: string }) =>
        new Promise<string>((resolve) => {
          done = () => {
            phone.scheduled.push(n);
            resolve(n.identifier);
          };
        }),
    );
    m.tapCookTimer("3:0", EIGHT, 3);
    await settle();
    m.endChatCook();
    await settle();
    done();
    await settle();
    expect(ids()).toEqual([]);
  });

  it("never asks by itself, and sets the running ones once allowed", async () => {
    phone.granted = false;
    const m = await load();
    m.startChatCook(RECIPE);
    m.tapCookTimer("3:0", EIGHT, 3);
    await settle();
    expect(phone.schedule).not.toHaveBeenCalled();
    expect(phone.ask).not.toHaveBeenCalled();
    phone.granted = true;
    await m.syncCookTimerRings();
    expect(ids()).toHaveLength(1);
  });

  // Android may deliver late: the app is open by then, but no chat to say it.
  it("keeps a late one that nothing has called out yet", async () => {
    const m = await load();
    m.startChatCook(RECIPE);
    m.tapCookTimer("3:0", EIGHT, 3);
    await settle();
    await vi.advanceTimersByTimeAsync(500_000);
    await m.syncCookTimerRings();
    expect(ids()).toHaveLength(1);
    m.takeFinishedTimers();
    await settle();
    expect(ids()).toEqual([]);
  });

  it("goes on after the phone refused once", async () => {
    const m = await load();
    m.startChatCook(RECIPE);
    phone.schedule.mockRejectedValueOnce(new Error("no"));
    m.tapCookTimer("3:0", EIGHT, 3);
    await settle();
    m.tapCookTimer("4:0", EIGHT, 4);
    await settle();
    expect(ids()).toHaveLength(2);
  });

  it("sets the others when one is refused", async () => {
    phone.granted = false;
    const m = await load();
    m.startChatCook(RECIPE);
    m.tapCookTimer("3:0", EIGHT, 3);
    m.tapCookTimer("4:0", EIGHT, 4);
    await settle();
    phone.granted = true;
    phone.schedule.mockRejectedValueOnce(new Error("no"));
    await m.syncCookTimerRings();
    expect(ids()).toHaveLength(1);
    await m.syncCookTimerRings();
    expect(ids()).toHaveLength(2);
  });

  // The app was killed between the pause and the phone taking it away.
  it("takes away one left from before a restart", async () => {
    phone.scheduled = [{ identifier: "cook-timer:community-7:3:0:1" }];
    const m = await load();
    await m.syncCookTimerRings();
    expect(ids()).toEqual([]);
  });

  it("is let through while the app is open only if no chat says it", async () => {
    const m = await load();
    const ring = { type: "cook-timer" };
    expect(m.ringsWhileOpen(ring)).toBe(true);
    const release = m.sayTimersInApp();
    expect(m.ringsWhileOpen(ring)).toBe(false);
    release();
    expect(m.ringsWhileOpen(ring)).toBe(true);
    expect(m.ringsWhileOpen({ type: "coach-reply" })).toBe(false);
    expect(m.ringsWhileOpen(undefined)).toBe(false);
  });
});
