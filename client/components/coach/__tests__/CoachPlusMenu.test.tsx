// @vitest-environment jsdom
import React from "react";
import { act, fireEvent, screen } from "@testing-library/react";
import { BackHandler, Platform } from "react-native";
import { renderComponent } from "../../../../test/utils/render-component";
import CoachPlusMenu, { CoachScanButton, usePlusMenu } from "../CoachPlusMenu";
import type { PlusMenuItem } from "../coach-composer-utils";

// The chat draws the button in the message box and the menu over the
// messages; this harness wires the two the same way.
function Harness({
  items = ["camera", "library", "scan"],
  onSelect,
  disabled,
}: {
  items?: PlusMenuItem[];
  onSelect: (item: PlusMenuItem) => void;
  disabled?: boolean;
}) {
  const menu = usePlusMenu(disabled);
  return (
    <>
      <CoachScanButton
        menu={{ items, open: menu.open }}
        onPress={menu.toggle}
        buttonRef={menu.buttonRef}
        disabled={disabled}
      />
      <CoachPlusMenu
        open={menu.open}
        items={items}
        onSelect={onSelect}
        onClose={menu.close}
      />
    </>
  );
}

function setup(over: Partial<React.ComponentProps<typeof Harness>> = {}) {
  const onSelect = vi.fn();
  const utils = renderComponent(<Harness onSelect={onSelect} {...over} />);
  return { onSelect, ...utils };
}

const plus = () => screen.getByLabelText("Scan or add a photo");

describe("CoachPlusMenu", () => {
  const originalOS = Platform.OS;
  afterEach(() => {
    Platform.OS = originalOS;
  });

  it("is an ordinary scan button without the menu", () => {
    const onPress = vi.fn();
    renderComponent(
      <CoachScanButton onPress={onPress} buttonRef={{ current: null }} />,
    );
    const scan = screen.getByLabelText("Scan a barcode");
    expect(scan.hasAttribute("aria-expanded")).toBe(false);
    fireEvent.click(scan);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it("starts closed: only the scan icon shows", () => {
    setup();
    expect(plus()).toBeTruthy();
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("the hint names the voice call only when the call is in the menu", () => {
    setup({ items: ["camera", "library", "scan", "voice-call"] });
    expect(plus().getAttribute("aria-hint")).toMatch(/voice call/);
  });

  it("the hint leaves the call out when it is not in the menu", () => {
    setup();
    expect(plus().getAttribute("aria-hint")).not.toMatch(/voice call/);
  });

  it("opens a menu with the given items, in order", () => {
    setup({ items: ["camera", "library", "scan", "voice-call"] });
    fireEvent.click(plus());
    expect(
      screen
        .getAllByRole("menuitem")
        .map((el) => el.getAttribute("aria-label")),
    ).toEqual([
      "Take a photo",
      "Choose a photo",
      "Scan a barcode",
      "Start a voice call",
    ]);
  });

  it("closes, then hands the pick to the chat at once (Android)", () => {
    Platform.OS = "android";
    const { onSelect } = setup();
    fireEvent.click(plus());
    fireEvent.click(screen.getByLabelText("Choose a photo"));
    expect(onSelect).toHaveBeenCalledExactlyOnceWith("library");
    expect(screen.queryByRole("menu")).toBeNull();
  });

  // The menu is drawn in the chat, not in a layer of its own, so there is
  // no closing layer for the camera to wait behind.
  it("hands the pick over at once on iOS too", () => {
    Platform.OS = "ios";
    const { onSelect } = setup();
    fireEvent.click(plus());
    fireEvent.click(screen.getByLabelText("Take a photo"));
    expect(onSelect).toHaveBeenCalledExactlyOnceWith("camera");
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("closes on a tap outside, picking nothing", () => {
    const { onSelect } = setup();
    fireEvent.click(plus());
    fireEvent.click(screen.getByLabelText("Close menu"));
    expect(screen.queryByRole("menu")).toBeNull();
    expect(onSelect).not.toHaveBeenCalled();
  });

  // The backdrop covers the messages, not the message box, so a second
  // tap on the icon is the way to close it from there.
  it("a second tap on the icon closes it", () => {
    setup();
    fireEvent.click(plus());
    expect(screen.getByRole("menu")).toBeTruthy();
    fireEvent.click(plus());
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("Android back closes the menu, not the sheet behind it", () => {
    const handlers: (() => boolean)[] = [];
    const spy = vi
      .spyOn(BackHandler, "addEventListener")
      .mockImplementation((_event, handler) => {
        handlers.push(handler as () => boolean);
        return { remove: vi.fn() };
      });
    setup();
    fireEvent.click(plus());
    expect(handlers).toHaveLength(1);
    let handled = false;
    act(() => {
      handled = handlers[0]();
    });
    expect(handled).toBe(true);
    expect(screen.queryByRole("menu")).toBeNull();
    spy.mockRestore();
  });

  it("does not open while disabled", () => {
    setup({ disabled: true });
    fireEvent.click(plus());
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("closes when it becomes disabled (the sheet closed under it)", () => {
    const onSelect = vi.fn();
    const { rerender } = renderComponent(
      <Harness items={["camera"]} onSelect={onSelect} />,
    );
    fireEvent.click(plus());
    expect(screen.getByRole("menu")).toBeTruthy();
    rerender(<Harness items={["camera"]} onSelect={onSelect} disabled />);
    expect(screen.queryByRole("menu")).toBeNull();
  });
});
