// @vitest-environment jsdom
import React from "react";
import { act, screen } from "@testing-library/react";
import { renderComponent } from "../../../../test/utils/render-component";
import { PhotoThinking } from "../PhotoThinking";
import { PHOTO_STEP_MS } from "../coach-thinking-utils";

describe("PhotoThinking", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("moves through the photo steps as time passes", () => {
    renderComponent(<PhotoThinking kind="photo" />);
    expect(screen.getByText("Looking at your photo")).toBeTruthy();
    act(() => {
      vi.advanceTimersByTime(PHOTO_STEP_MS);
    });
    expect(screen.getByText("Finding the foods")).toBeTruthy();
    expect(screen.getByLabelText("Finding the foods")).toBeTruthy();
  });

  it("names a barcode lookup", () => {
    renderComponent(<PhotoThinking kind="barcode" />);
    expect(screen.getByText("Looking up that barcode")).toBeTruthy();
  });
});
