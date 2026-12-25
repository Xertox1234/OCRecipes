// @vitest-environment jsdom
import React from "react";
import { StyleSheet, type ViewStyle } from "react-native";
import { renderComponent } from "../../../../test/utils/render-component";
import { ColourPicker } from "../ColourPicker";

const { drawn } = vi.hoisted(() => ({ drawn: [] as unknown[] }));

// The shared stand-in Pressable drops `style`; this one records it.
vi.mock("react-native", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-native")>()),
  Pressable: ({ style }: { style: unknown }) => {
    drawn.push(style);
    return null;
  },
}));

describe("ColourPicker — narrow phones", () => {
  beforeEach(() => {
    drawn.length = 0;
  });

  it("lets all seven targets shrink to share one row", () => {
    renderComponent(<ColourPicker value="orange" onChange={vi.fn()} />);
    expect(drawn).toHaveLength(7);
    for (const style of drawn) {
      const target = StyleSheet.flatten(style as ViewStyle);
      expect(target).toMatchObject({ flex: 1, maxWidth: 44, height: 44 });
      expect(target).not.toHaveProperty("width");
    }
  });
});
