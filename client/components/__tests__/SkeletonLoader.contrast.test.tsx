// @vitest-environment jsdom
import React from "react";
import { StyleSheet, type StyleProp, type ViewStyle } from "react-native";
import * as Reanimated from "react-native-reanimated";

import { ACCENT_IDS, themeFor, type AccentId } from "@/constants/accents";
import { renderComponent } from "../../../test/utils/render-component";
import { reactProps } from "../../../test/utils/react-props";
import { contrastRatio } from "../../../test/utils/wcag-contrast";
import { SkeletonBox, SkeletonProvider } from "../SkeletonLoader";

const { look } = vi.hoisted(() => ({
  look: { scheme: "light", accent: "orange" } as {
    scheme: "light" | "dark";
    accent: AccentId;
  },
}));
vi.mock("@/hooks/useTheme", () => ({
  useTheme: () => ({ theme: themeFor(look.scheme, look.accent) }),
}));

/** `top` at `opacity` over `under`, as a hex colour. */
function blend(top: string, under: string, opacity: number): string {
  const part = (hex: string, i: number) => parseInt(hex.slice(i, i + 2), 16);
  return `#${[1, 3, 5]
    .map((i) =>
      Math.round(part(top, i) * opacity + part(under, i) * (1 - opacity))
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

const LOOKS = ACCENT_IDS.flatMap((accent) =>
  (["light", "dark"] as const).flatMap((scheme) =>
    [false, true].map((shared) => ({ accent, scheme, shared })),
  ),
);

describe("SkeletonBox colours", () => {
  afterEach(() => vi.restoreAllMocks());

  it.each(LOOKS)(
    "can be seen on the page and on a card ($accent $scheme, shared: $shared)",
    ({ accent, scheme, shared }) => {
      look.scheme = scheme;
      look.accent = accent;
      const theme = themeFor(scheme, accent);
      // Every opacity the pulse passes through.
      const pulse: number[] = [];
      vi.spyOn(Reanimated, "interpolate").mockImplementation((_x, _in, out) => {
        pulse.push(...(out as number[]));
        return Math.max(...(out as number[]));
      });
      const { container } = renderComponent(
        shared ? (
          <SkeletonProvider>
            <SkeletonBox />
          </SkeletonProvider>
        ) : (
          <SkeletonBox />
        ),
      );
      const box = container.firstElementChild as HTMLElement;
      const style = StyleSheet.flatten(
        reactProps(box).style as StyleProp<ViewStyle>,
      );
      const backgroundColor = style?.backgroundColor as string;
      expect(pulse.length).toBeGreaterThan(0);
      for (const under of [theme.backgroundRoot, theme.backgroundSecondary]) {
        const seen = (opacity: number) =>
          contrastRatio(blend(backgroundColor, under, opacity), under);
        expect(seen(Math.max(...pulse))).toBeGreaterThan(1.2);
        expect(seen(Math.min(...pulse))).toBeGreaterThan(1.1);
      }
    },
  );

  it.each(LOOKS)(
    "can be seen when it stands still ($accent $scheme, shared: $shared)",
    ({ accent, scheme, shared }) => {
      look.scheme = scheme;
      look.accent = accent;
      const theme = themeFor(scheme, accent);
      vi.spyOn(Reanimated, "useReducedMotion").mockReturnValue(true);
      const { container } = renderComponent(
        shared ? (
          <SkeletonProvider>
            <SkeletonBox />
          </SkeletonProvider>
        ) : (
          <SkeletonBox />
        ),
      );
      const box = container.firstElementChild as HTMLElement;
      const style = StyleSheet.flatten(
        reactProps(box).style as StyleProp<ViewStyle>,
      );
      const backgroundColor = style?.backgroundColor as string;
      const opacity = style?.opacity as number;
      for (const under of [theme.backgroundRoot, theme.backgroundSecondary]) {
        expect(
          contrastRatio(blend(backgroundColor, under, opacity), under),
        ).toBeGreaterThan(1.15);
      }
    },
  );
});
