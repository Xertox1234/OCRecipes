// @vitest-environment jsdom
import React from "react";
import { act } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { oneLineMotion } from "@/constants/animations";
import { renderComponent } from "../../../../test/utils/render-component";
import type { OneLineState } from "../one-line-utils";
import { OneLine } from "../OneLine";

const { lineGlide } = vi.hoisted(() => ({ lineGlide: vi.fn() }));
vi.mock("@/components/kit/motion", async (original) => ({
  ...(await original<typeof import("@/components/kit/motion")>()),
  lineGlide,
}));

const WAITING: OneLineState = {
  at: "waiting",
  shape: "bowl",
  step: "Looking up fried egg",
};
const UNDER: OneLineState = { at: "under" };
/** One row of the opening sentence and the room under it. */
const FIRST_ROW = 34;
const lift = () => lineGlide.mock.lastCall?.[1].lift;

describe("OneLine, as the first words push it down", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("is ready for them while it waits, and done with it soon after", () => {
    const { rerender } = renderComponent(
      <OneLine line={WAITING} words={false} />,
    );
    expect(lift()).toBe(FIRST_ROW);
    rerender(<OneLine line={UNDER} words />);
    expect(lift()).toBe(FIRST_ROW);
    act(() => {
      vi.advanceTimersByTime(oneLineMotion.restMs);
    });
    expect(lift()).toBe(0);
  });

  it("leaves in place when the words came while it still drew a step", () => {
    const { rerender } = renderComponent(
      <OneLine line={WAITING} words={false} />,
    );
    rerender(<OneLine line={WAITING} words />);
    expect(lift()).toBe(0);
    rerender(<OneLine line={UNDER} words />);
    expect(lift()).toBe(0);
  });
});
