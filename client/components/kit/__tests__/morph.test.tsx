// @vitest-environment jsdom
import React from "react";
import { screen } from "@testing-library/react";
import { renderComponent } from "../../../../test/utils/render-component";
import { Morph } from "../Morph";
import { morphTransitions } from "../motion";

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
