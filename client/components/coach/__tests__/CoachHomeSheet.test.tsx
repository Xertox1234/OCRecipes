// @vitest-environment jsdom
import React from "react";
import { render } from "@testing-library/react";
import * as RN from "react-native";
import { CoachHomeSheet } from "../CoachHomeSheet";

const { sheet } = vi.hoisted(() => ({
  sheet: {
    present: vi.fn(),
    dismiss: vi.fn(),
    onAnimate: undefined as undefined | ((from: number, to: number) => void),
  },
}));
vi.mock("@react-navigation/native", () => ({ useIsFocused: () => true }));
vi.mock("@gorhom/bottom-sheet", async (importOriginal) => {
  const ReactActual = await import("react");
  return {
    ...(await importOriginal<typeof import("@gorhom/bottom-sheet")>()),
    BottomSheetModal: ({
      ref,
      children,
      onAnimate,
    }: {
      ref?: React.Ref<unknown>;
      children?: React.ReactNode;
      onAnimate?: typeof sheet.onAnimate;
    }) => {
      ReactActual.useImperativeHandle(ref, () => sheet);
      sheet.onAnimate = onAnimate;
      return <div>{children}</div>;
    },
  };
});

const originalOS = RN.Platform.OS;
afterEach(() => {
  RN.Platform.OS = originalOS;
  vi.restoreAllMocks();
});

describe("CoachHomeSheet", () => {
  it("leaves Android back alone until the sheet is on its way up", () => {
    RN.Platform.OS = "android";
    const listen = vi.spyOn(RN.BackHandler, "addEventListener");
    render(
      <CoachHomeSheet title="This week" open onClosed={vi.fn()}>
        <span>Week</span>
      </CoachHomeSheet>,
    );
    expect(sheet.present).toHaveBeenCalled();
    const back = listen.mock.calls[0]?.[1] as () => boolean;
    // Dismissed before it is mounted, it would never report that it closed.
    expect(back()).toBe(false);
    expect(sheet.dismiss).not.toHaveBeenCalled();
    sheet.onAnimate?.(-1, 0);
    expect(back()).toBe(true);
    expect(sheet.dismiss).toHaveBeenCalledTimes(1);
  });
});
