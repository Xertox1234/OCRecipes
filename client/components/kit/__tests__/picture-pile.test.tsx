// @vitest-environment jsdom
import React from "react";
import { fireEvent, screen } from "@testing-library/react";
import { renderComponent } from "../../../../test/utils/render-component";
import { PicturePile } from "../PicturePile";

const A = "https://img.test/a.jpg";
const B = "https://img.test/b.jpg";
const sources = (container: HTMLElement) =>
  [...container.querySelectorAll("img")].map((i) => i.getAttribute("src"));

describe("PicturePile", () => {
  it("draws nothing for none", () => {
    renderComponent(<PicturePile uris={[]} />);
    expect(screen.queryByTestId("picture-pile")).toBeNull();
  });

  it("leaves out a picture that fails, and goes with the last one", () => {
    const { container, rerender } = renderComponent(
      <PicturePile uris={[A, B]} />,
    );
    expect(sources(container)).toEqual([A, B]);
    fireEvent.error(container.querySelector(`img[src="${A}"]`)!);
    expect(sources(container)).toEqual([B]);
    fireEvent.error(container.querySelector("img")!);
    expect(screen.queryByTestId("picture-pile")).toBeNull();
    // Another one gets its try.
    const C = "https://img.test/c.jpg";
    rerender(<PicturePile uris={[C]} />);
    expect(sources(container)).toEqual([C]);
  });
});
