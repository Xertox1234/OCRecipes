import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
// The globally-aliased shared RN mock (test/mocks/react-native.ts) — mutate
// Platform.OS per test and restore, per the codified convention
// (docs/solutions/conventions/inline-vi-mock-globally-aliased-modules-2026-05-13.md);
// a full vi.mock("react-native") replacement would make the iOS branch
// untestable here.
import { Platform } from "react-native";

import {
  installForegroundNotificationHandler,
  requestNotificationPermission,
  setupNotificationChannel,
} from "../notifications";

const setNotificationChannelAsync = vi.fn();
const setNotificationHandler = vi.fn();
const ask = vi.hoisted(() => vi.fn());
vi.mock("expo-notifications", () => ({
  getPermissionsAsync: async () => ({ status: "undetermined" }),
  requestPermissionsAsync: ask,
  setNotificationChannelAsync: (...args: unknown[]) =>
    setNotificationChannelAsync(...args),
  setNotificationHandler: (...args: unknown[]) =>
    setNotificationHandler(...args),
  AndroidImportance: { DEFAULT: 5, HIGH: 6 },
  AndroidAudioUsage: { ALARM: 4 },
}));
const rings = vi.hoisted(() => ({
  whileOpen: vi.fn(() => false),
  sync: vi.fn(),
}));
vi.mock("../cook-timer-rings", () => ({
  COOK_TIMER_CHANNEL: "cook-timers",
  ringsWhileOpen: rings.whileOpen,
  syncCookTimerRings: rings.sync,
}));

describe("setupNotificationChannel", () => {
  const originalOS = Platform.OS;

  beforeEach(() => setNotificationChannelAsync.mockClear());
  afterEach(() => {
    (Platform as { OS: string }).OS = originalOS;
  });

  it("creates the Android channel without a custom sound key", async () => {
    // A string `sound` value is a CUSTOM sound filename to expo-notifications;
    // "default" is not a bundled file, so it logged a console error on every
    // Android launch — whose LogBox toast then covered the login screen's
    // bottom controls in dev builds. Omitting `sound` selects the system
    // default sound for the channel.
    (Platform as { OS: string }).OS = "android";
    await setupNotificationChannel();

    const [channelId, config] = setNotificationChannelAsync.mock.calls[0] as [
      string,
      Record<string, unknown>,
    ];
    expect(channelId).toBe("coach-reminders");
    expect(config).not.toHaveProperty("sound");
  });

  // A channel cannot be changed once a phone has it.
  it("gives cooking timers their own channel, heard as an alarm", async () => {
    (Platform as { OS: string }).OS = "android";
    await setupNotificationChannel();
    expect(setNotificationChannelAsync).toHaveBeenCalledWith("cook-timers", {
      name: "Cooking timers",
      importance: 6,
      enableVibrate: true,
      audioAttributes: { usage: 4 },
    });
  });

  it("is a no-op on iOS — channels are an Android-only concept", async () => {
    (Platform as { OS: string }).OS = "ios";
    await setupNotificationChannel();

    expect(setNotificationChannelAsync).not.toHaveBeenCalled();
  });
});

describe("installForegroundNotificationHandler", () => {
  beforeEach(() => setNotificationHandler.mockClear());

  // Owner ruling (SDK 58 upgrade spec §9, ruling 2): nothing shows while the
  // app is open. Pinned explicitly, so a library default change can't flip it.
  it("hides every notification that arrives while the app is open", async () => {
    installForegroundNotificationHandler();
    expect(setNotificationHandler).toHaveBeenCalledTimes(1);
    const { handleNotification } = setNotificationHandler.mock.calls[0][0];
    for (const data of [
      {},
      { type: "coach-reply" },
      { url: "ocrecipes://plan" },
    ]) {
      await expect(
        handleNotification({ request: { content: { data } } }),
      ).resolves.toEqual({
        shouldShowBanner: false,
        shouldShowList: false,
        shouldPlaySound: false,
        shouldSetBadge: false,
      });
    }
  });

  it("shows a cooking timer's ring that the app itself would not say", async () => {
    rings.whileOpen.mockReturnValueOnce(true);
    installForegroundNotificationHandler();
    const { handleNotification } = setNotificationHandler.mock.lastCall?.[0];
    const data = { type: "cook-timer" };
    await expect(
      handleNotification({ request: { content: { data } } }),
    ).resolves.toEqual({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    });
    expect(rings.whileOpen).toHaveBeenLastCalledWith(data);
  });
});

// Asked by a dated note, say, while a timer runs.
describe("requestNotificationPermission", () => {
  it.each([
    ["granted", 1],
    ["denied", 0],
  ])("%s: cooking timers' rings set %i time(s)", async (status, times) => {
    rings.sync.mockClear();
    ask.mockResolvedValue({ status });
    await requestNotificationPermission();
    expect(rings.sync).toHaveBeenCalledTimes(times);
  });
});
