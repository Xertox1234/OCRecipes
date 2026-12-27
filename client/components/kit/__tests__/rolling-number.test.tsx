// @vitest-environment jsdom
import React from "react";
import { screen } from "@testing-library/react";

import { renderComponent } from "../../../../test/utils/render-component";
import { RollingNumber } from "../RollingNumber";

/** What is on screen for anyone who can't see it: the names, not the digits. */
const heard = () =>
  [...document.querySelectorAll("[aria-label]")].map((e) =>
    e.getAttribute("aria-label"),
  );

describe("RollingNumber", () => {
  it("is heard once, as the number it is going to", () => {
    const view = renderComponent(<RollingNumber value={170} />);
    expect(heard()).toEqual(["170"]);
    view.rerender(<RollingNumber value={1170} />);
    expect(heard()).toEqual(["1,170"]);
    // Every digit is inside something a screen reader skips.
    for (const strip of screen.getAllByText(/^0\s*1\s*2/)) {
      expect(strip.closest('[aria-hidden="true"]')).not.toBeNull();
    }
  });

  it("has a column for each digit, and keeps its comma and point", () => {
    const view = renderComponent(<RollingNumber value={1170} />);
    expect(screen.getAllByText(/^0\s*1\s*2/)).toHaveLength(4);
    // One of them only measures a comma's width, and never shows.
    expect(screen.getAllByText(",")).toHaveLength(2);
    view.rerender(<RollingNumber key="small" value={170} />);
    expect(screen.getAllByText(",")).toHaveLength(1);
    view.rerender(<RollingNumber key="part" value={0.5} decimals={1} />);
    expect(heard()).toEqual(["0.5"]);
    expect(view.container.textContent).toContain(".");
  });

  // One digit left to grow alone would stand out of its row.
  it("holds every part to the text size it is given", () => {
    const { container } = renderComponent(
      <RollingNumber value={1170.5} decimals={1} maxScale={1.3} />,
    );
    const parts = [...container.querySelectorAll("span, p, div")].filter(
      (e) => e.children.length === 0 && e.textContent,
    );
    expect(parts.length).toBeGreaterThan(8);
    for (const part of parts) {
      expect(part.getAttribute("maxFontSizeMultiplier")).toBe("1.3");
    }
  });

  it("says the words it is given", () => {
    renderComponent(
      <RollingNumber value={1170} spoken="1,170 calories left" />,
    );
    expect(heard()).toEqual(["1,170 calories left"]);
  });

  it("shows a dash for a missing number, and 0 for a negative one", () => {
    const view = renderComponent(<RollingNumber value={Number.NaN} />);
    expect(view.container.textContent).toBe("–");
    view.rerender(<RollingNumber value={-3} />);
    expect(heard()).toEqual(["0"]);
  });
});
