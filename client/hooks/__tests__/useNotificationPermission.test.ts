// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { AppState, Linking } from "react-native";

import { useNotificationPermission } from "../useNotificationPermission";

const {
  getPermissionsAsync,
  requestPermissionsAsync,
  registerPushToken,
  isPushRegistered,
  syncCookTimerRings,
} = vi.hoisted(() => ({
  syncCookTimerRings: vi.fn(),
  getPermissionsAsync: vi.fn(),
  requestPermissionsAsync: vi.fn(),
  registerPushToken: vi.fn(),
  isPushRegistered: vi.fn(),
}));
vi.mock("expo-notifications", () => ({
  getPermissionsAsync,
  requestPermissionsAsync,
}));
vi.mock("@/lib/push-token-registration", () => ({
  registerPushToken,
  isPushRegistered,
}));

vi.mock("@/lib/cook-timer-rings", () => ({ syncCookTimerRings }));

const GRANTED = { status: "granted", canAskAgain: true };
const NOT_ASKED = { status: "undetermined", canAskAgain: true };
const BLOCKED = { status: "denied", canAskAgain: false };

let onAppState: ((state: string) => void) | undefined;
let openSettings: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
  registerPushToken.mockResolvedValue("ExponentPushToken[x]");
  isPushRegistered.mockReturnValue(false);
  onAppState = undefined;
  vi.spyOn(AppState, "addEventListener").mockImplementation(
    (_event, listener) => {
      onAppState = listener as (state: string) => void;
      return { remove: vi.fn() } as ReturnType<
        typeof AppState.addEventListener
      >;
    },
  );
  openSettings = vi.spyOn(Linking, "openSettings").mockResolvedValue(undefined);
});

async function renderSettled(expected: "on" | "off") {
  const view = renderHook(() => useNotificationPermission());
  await waitFor(() => expect(view.result.current.state).toBe(expected));
  return view;
}

describe("useNotificationPermission", () => {
  it("claims nothing until the phone has answered", async () => {
    getPermissionsAsync.mockReturnValue(new Promise(() => {}));
    const { result } = renderHook(() => useNotificationPermission());
    expect(result.current.state).toBe("unknown");
  });

  it("only reads on opening: it never asks by itself", async () => {
    getPermissionsAsync.mockResolvedValue(NOT_ASKED);
    await renderSettled("off");
    expect(requestPermissionsAsync).not.toHaveBeenCalled();
    expect(registerPushToken).not.toHaveBeenCalled();
  });

  it.each([
    [NOT_ASKED, true],
    [BLOCKED, false],
  ])("says whether the phone would still ask: %o", async (answer, canAsk) => {
    getPermissionsAsync.mockResolvedValue(answer);
    const { result } = await renderSettled("off");
    expect(result.current.canAsk).toBe(canAsk);
  });

  // The timer may have started before, with its card folded away.
  it("sets the running cooking timers' rings once allowed", async () => {
    getPermissionsAsync.mockResolvedValue(NOT_ASKED);
    requestPermissionsAsync.mockResolvedValue(GRANTED);
    const { result } = await renderSettled("off");
    expect(syncCookTimerRings).not.toHaveBeenCalled();
    await act(async () => void (await result.current.turnOn()));
    expect(syncCookTimerRings).toHaveBeenCalledTimes(1);
  });

  it("asks when turned on, then registers this phone", async () => {
    getPermissionsAsync.mockResolvedValue(NOT_ASKED);
    requestPermissionsAsync.mockResolvedValue(GRANTED);
    const { result } = await renderSettled("off");

    let answer: boolean | undefined;
    await act(async () => {
      answer = await result.current.turnOn();
    });

    expect(answer).toBe(true);
    expect(result.current.state).toBe("on");
    expect(registerPushToken).toHaveBeenCalledWith({ prompt: false });
    expect(openSettings).not.toHaveBeenCalled();
  });

  it("stays off, and registers nothing, when the user says no", async () => {
    getPermissionsAsync.mockResolvedValue(NOT_ASKED);
    requestPermissionsAsync.mockResolvedValue(BLOCKED);
    const { result } = await renderSettled("off");

    let answer: boolean | undefined;
    await act(async () => {
      answer = await result.current.turnOn();
    });

    expect(answer).toBe(false);
    expect(result.current.state).toBe("off");
    expect(registerPushToken).not.toHaveBeenCalled();
  });

  // The phone shows no dialog once it has been refused for good.
  it("opens the phone's settings when it may not ask again", async () => {
    getPermissionsAsync.mockResolvedValue(BLOCKED);
    const { result } = await renderSettled("off");

    await act(async () => {
      await result.current.turnOn();
    });

    expect(openSettings).toHaveBeenCalledTimes(1);
    expect(requestPermissionsAsync).not.toHaveBeenCalled();
  });

  it("registers this phone when the user comes back having allowed it in settings", async () => {
    getPermissionsAsync.mockResolvedValue(BLOCKED);
    const { result } = await renderSettled("off");

    getPermissionsAsync.mockResolvedValue(GRANTED);
    await act(async () => onAppState?.("active"));

    await waitFor(() => expect(result.current.state).toBe("on"));
    expect(registerPushToken).toHaveBeenCalledWith({ prompt: false });
  });

  // Allowed after launch, but not here: in the phone's settings, or when a
  // dated note asked. The notice is hidden, so nothing else would register it.
  it("registers a phone it first sees allowed but not registered", async () => {
    getPermissionsAsync.mockResolvedValue(GRANTED);
    await renderSettled("on");
    expect(registerPushToken).toHaveBeenCalledExactlyOnceWith({
      prompt: false,
    });
    await act(async () => onAppState?.("active"));
    expect(registerPushToken).toHaveBeenCalledTimes(1);
  });

  // Launch registers a phone that is already allowed (auth-session.ts).
  it("leaves a registered phone alone", async () => {
    isPushRegistered.mockReturnValue(true);
    getPermissionsAsync.mockResolvedValue(GRANTED);
    await renderSettled("on");
    await act(async () => onAppState?.("active"));
    expect(registerPushToken).not.toHaveBeenCalled();
  });

  it("claims nothing when the phone's answer cannot be read", async () => {
    getPermissionsAsync.mockRejectedValue(new Error("native"));
    const { result } = renderHook(() => useNotificationPermission());
    await act(async () => {});
    expect(result.current.state).toBe("unknown");
  });
});
