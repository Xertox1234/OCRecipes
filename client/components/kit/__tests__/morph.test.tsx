// @vitest-environment jsdom
import React from "react";
import type { LayoutAnimationsValues } from "react-native-reanimated";
import { screen } from "@testing-library/react";
import { renderComponent } from "../../../../test/utils/render-component";
import { Morph } from "../Morph";
import { lineGlide, morphTransitions } from "../motion";

describe("morphTransitions", () => {
  it("grows with the morph spring and fades the content across", () => {
    const t = morphTransitions(false);
    expect(t.layout).toMatchObject({ __animationName: "LinearTransition" });
    expect(t.entering).toMatchObject({ __animationName: "FadeIn" });
    expect(t.exiting).toMatchObject({ __animationName: "FadeOut" });
  });

  it("only cross-fades under Reduce Motion: no growing", () => {
    const t = morphTransitions(true);
    expect(t.layout).toBeUndefined();
    expect(t.entering).toMatchObject({ __animationName: "FadeIn" });
    expect(t.exiting).toMatchObject({ __animationName: "FadeOut" });
  });
});

describe("lineGlide", () => {
  const at = (y: number, width = 88, height = 3) => ({ y, width, height });
  const run = (
    from: ReturnType<typeof at>,
    to: ReturnType<typeof at>,
    lift = 34,
  ) => {
    const { initialValues, animations } = lineGlide(false, { from: 27, lift })!(
      {
        currentOriginX: 4,
        currentOriginY: from.y,
        currentWidth: from.width,
        currentHeight: from.height,
        targetOriginX: 4,
        targetOriginY: to.y,
        targetWidth: to.width,
        targetHeight: to.height,
      } as LayoutAnimationsValues,
    );
    return { from: initialValues.originY, to: animations.originY };
  };

  it("starts where it was seen when the first words push it down", () => {
    expect(run(at(27), at(10))).toEqual({ from: 27 - 34, to: 10 });
    // The card can be known before the first word: straight to its outline.
    expect(run(at(27), at(0, 340, 64))).toEqual({ from: 27 - 34, to: 0 });
  });

  it("starts in place from under the words", () => {
    expect(run(at(10), at(27))).toEqual({ from: 10, to: 27 });
    expect(run(at(10), at(0, 340, 64))).toEqual({ from: 10, to: 0 });
  });

  it("is simply there under Reduce Motion", () => {
    expect(lineGlide(true, { from: 27, lift: 34 })).toBeUndefined();
  });
});

describe("Morph", () => {
  it("draws the current stage and swaps it in place", () => {
    const { rerender } = renderComponent(
      <Morph stage="preview">
        <span>Preview</span>
      </Morph>,
    );
    expect(screen.getByText("Preview")).toBeDefined();
    rerender(
      <Morph stage="full">
        <span>Full recipe</span>
      </Morph>,
    );
    expect(screen.getByText("Full recipe")).toBeDefined();
    expect(screen.queryByText("Preview")).toBeNull();
  });
});
