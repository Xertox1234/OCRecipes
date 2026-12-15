// @vitest-environment jsdom
import React from "react";
import { fireEvent, screen } from "@testing-library/react";
import { Platform } from "react-native";
import { renderComponent } from "../../../../test/utils/render-component";
import CoachPlusMenu from "../CoachPlusMenu";

function setup(over: Partial<React.ComponentProps<typeof CoachPlusMenu>> = {}) {
  const onSelect = vi.fn();
  renderComponent(
    <CoachPlusMenu
      items={["camera", "library", "scan"]}
      onSelect={onSelect}
      {...over}
    />,
  );
  return { onSelect };
}

describe("CoachPlusMenu", () => {
  const originalOS = Platform.OS;
  afterEach(() => {
    Platform.OS = originalOS;
  });

  it("starts closed: only the + button shows", () => {
    setup();
    expect(screen.getByLabelText("Add a photo or scan")).toBeTruthy();
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("opens a menu with the given items, in order", () => {
    setup({ items: ["camera", "library", "scan", "voice-call"] });
    fireEvent.click(screen.getByLabelText("Add a photo or scan"));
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

  it("closes, then hands the pick to the chat (Android: at once)", () => {
    Platform.OS = "android";
    const { onSelect } = setup();
    fireEvent.click(screen.getByLabelText("Add a photo or scan"));
    fireEvent.click(screen.getByLabelText("Choose a photo"));
    expect(onSelect).toHaveBeenCalledExactlyOnceWith("library");
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("on iOS, waits for the menu to finish closing before handing over the pick", () => {
    const { onSelect } = setup();
    fireEvent.click(screen.getByLabelText("Add a photo or scan"));
    fireEvent.click(screen.getByLabelText("Take a photo"));
    // The camera cannot open over a menu that is still closing.
    expect(onSelect).not.toHaveBeenCalled();
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("closes on a tap outside, picking nothing", () => {
    const { onSelect } = setup();
    fireEvent.click(screen.getByLabelText("Add a photo or scan"));
    fireEvent.click(screen.getByLabelText("Close menu"));
    expect(screen.queryByRole("menu")).toBeNull();
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("does not open while disabled", () => {
    setup({ disabled: true });
    fireEvent.click(screen.getByLabelText("Add a photo or scan"));
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("closes when the chat asks it to (the sheet closed under it)", () => {
    const { rerender } = renderComponent(
      <CoachPlusMenu items={["camera"]} onSelect={vi.fn()} />,
    );
    fireEvent.click(screen.getByLabelText("Add a photo or scan"));
    expect(screen.getByRole("menu")).toBeTruthy();
    rerender(
      <CoachPlusMenu items={["camera"]} onSelect={vi.fn()} closeSignal={1} />,
    );
    expect(screen.queryByRole("menu")).toBeNull();
  });
});
