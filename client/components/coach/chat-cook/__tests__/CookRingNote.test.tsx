// @vitest-environment jsdom
import React from "react";
import { act, fireEvent, screen } from "@testing-library/react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { AccessibilityInfo, Linking, Platform } from "react-native";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { renderComponent } from "../../../../../test/utils/render-component";
import { clearCookRingAnswer } from "@/lib/cook-ring-answer";
import { CookRingNote } from "../CookRingNote";

const { permission } = vi.hoisted(() => ({
  permission: { state: "off", canAsk: true, turnOn: vi.fn() },
}));
vi.mock("@/hooks/useNotificationPermission", () => ({
  useNotificationPermission: () => permission,
}));

const ASK = "Ring when the phone is locked?";
const ONLY_OPEN = "Timers only ring while the app is open.";
const show = async () => {
  const view = renderComponent(<CookRingNote />);
  await act(async () => {});
  return view;
};
const press = (name: string) =>
  act(async () => {
    fireEvent.click(screen.getByRole("button", { name }));
  });

describe("ringing with the phone locked", () => {
  const os = Platform.OS;
  beforeEach(async () => {
    vi.clearAllMocks();
    vi.restoreAllMocks();
    vi.spyOn(AccessibilityInfo, "announceForAccessibility");
    await AsyncStorage.clear();
    Object.assign(permission, { state: "off", canAsk: true });
    return () => {
      (Platform as { OS: string }).OS = os;
    };
  });

  it("asks once", async () => {
    permission.turnOn.mockImplementation(async () => {
      permission.state = "on";
      return true;
    });
    const view = await show();
    expect(screen.getByText(ASK)).toBeTruthy();
    expect(permission.turnOn).not.toHaveBeenCalled();
    await press("Turn on");
    expect(permission.turnOn).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(ASK)).toBeNull();
    expect(AccessibilityInfo.announceForAccessibility).toHaveBeenCalledWith(
      "Timers will ring when the phone is locked.",
    );
    view.unmount();
    permission.state = "off";
    await show();
    expect(screen.queryByText(ASK)).toBeNull();
  });

  it("says nothing more after Not now, also the next time", async () => {
    const view = await show();
    await press("Not now");
    expect(permission.turnOn).not.toHaveBeenCalled();
    expect(view.container.textContent).toBe("");
    view.unmount();
    const again = await show();
    expect(again.container.textContent).toBe("");
  });

  // Sign-out: the next person on this phone has not answered.
  it("asks again once the answer is cleared", async () => {
    const view = await show();
    await press("Not now");
    view.unmount();
    expect(await clearCookRingAnswer()).toBe(true);
    await show();
    expect(screen.getByText(ASK)).toBeTruthy();
    vi.spyOn(AsyncStorage, "removeItem").mockRejectedValueOnce(new Error("x"));
    expect(await clearCookRingAnswer()).toBe(false);
  });

  it("says so after a no, with the way to the phone's settings", async () => {
    const settings = vi.spyOn(Linking, "openSettings").mockResolvedValue();
    permission.turnOn.mockImplementation(async () => {
      permission.canAsk = false;
      return false;
    });
    await show();
    await press("Turn on");
    expect(screen.getByText(ONLY_OPEN)).toBeTruthy();
    expect(AccessibilityInfo.announceForAccessibility).toHaveBeenCalledWith(
      ONLY_OPEN,
    );
    await press("Open phone settings");
    expect(settings).toHaveBeenCalled();
  });

  // It would stand behind the phone's own question.
  it("says no outcome before the phone's question is answered", async () => {
    permission.turnOn.mockReturnValue(new Promise(() => {}));
    await show();
    await press("Turn on");
    expect(screen.queryByText(ONLY_OPEN)).toBeNull();
  });

  it("does not ask a phone that was refused before, for something else", async () => {
    permission.canAsk = false;
    await show();
    expect(screen.queryByText(ASK)).toBeNull();
    expect(screen.getByText(ONLY_OPEN)).toBeTruthy();
  });

  it("asks nothing where it is already allowed", async () => {
    permission.state = "on";
    (Platform as { OS: string }).OS = "ios";
    const view = await show();
    expect(view.container.textContent).toBe("");
  });

  it("says on Android that a ring can come late", async () => {
    permission.state = "on";
    (Platform as { OS: string }).OS = "android";
    await show();
    expect(
      screen.getByText("With the phone locked, the ring can come late."),
    ).toBeTruthy();
  });

  it("claims nothing until the phone has answered", async () => {
    permission.state = "unknown";
    const view = await show();
    expect(view.container.textContent).toBe("");
  });
});
