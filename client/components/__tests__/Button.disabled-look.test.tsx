// @vitest-environment jsdom
import React from "react";
import { StyleSheet, type ViewStyle } from "react-native";
import * as Reanimated from "react-native-reanimated";
import { renderComponent } from "../../../test/utils/render-component";
import { DISABLED_OPACITY } from "../button-utils";
import { Button } from "../Button";

const { drawn } = vi.hoisted(() => ({ drawn: [] as unknown[] }));

// The shared stand-in Pressable drops `style`; this one records it.
vi.mock("react-native", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-native")>()),
  Pressable: ({ style }: { style: unknown }) => {
    drawn.push(style);
    return null;
  },
}));

function lookOf(props: {
  disabled?: boolean;
  loading?: boolean;
}): ViewStyle | undefined {
  drawn.length = 0;
  renderComponent(<Button {...props}>Save</Button>);
  return StyleSheet.flatten(drawn[0] as ViewStyle[]) ?? undefined;
}

describe("Button — how off looks", () => {
  it.each([{ disabled: true }, { loading: true }])(
    "keeps its fill and dims to 40% with %o",
    (props) => {
      const look = lookOf(props);
      expect(DISABLED_OPACITY).toBe(0.4);
      expect(look?.opacity).toBe(DISABLED_OPACITY);
      expect(look?.backgroundColor).toBeTruthy();
      expect(look?.backgroundColor).toBe(lookOf({})?.backgroundColor);
    },
  );

  // The press writes its own opacity there, after the button's.
  it("stays dim under Reduce Motion", () => {
    const spy = vi.spyOn(Reanimated, "useReducedMotion").mockReturnValue(true);
    expect(lookOf({ disabled: true })?.opacity).toBe(DISABLED_OPACITY);
    spy.mockRestore();
  });

  it("is drawn in full otherwise", () => {
    expect(lookOf({})?.opacity).toBe(1);
  });
});
