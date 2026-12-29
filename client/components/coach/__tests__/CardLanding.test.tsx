// @vitest-environment jsdom
import React from "react";
import { act, screen } from "@testing-library/react";
import { renderComponent } from "../../../../test/utils/render-component";
import { oneLineMotion } from "@/constants/animations";
import { CardLanding } from "../CardLanding";

const { motion } = vi.hoisted(() => ({ motion: { reducedMotion: false } }));
vi.mock("@/components/kit/motion", () => ({ useKitMotion: () => motion }));

const landing = (from: "row" | null) => (
  <CardLanding from={from}>
    <span>The card</span>
  </CardLanding>
);

describe("CardLanding", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    motion.reducedMotion = false;
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("holds the outline while the card comes in, then lets it go", () => {
    renderComponent(landing("row"));
    expect(screen.getByText("The card")).toBeDefined();
    expect(screen.getByTestId("landing-outline")).toBeDefined();
    act(() => {
      vi.advanceTimersByTime(oneLineMotion.landMs);
    });
    expect(screen.queryByTestId("landing-outline")).toBeNull();
    expect(screen.getByText("The card")).toBeDefined();
  });

  it("draws no outline for a card that had none", () => {
    renderComponent(landing(null));
    expect(screen.queryByTestId("landing-outline")).toBeNull();
  });

  it("only looks once: a card already there does not land later", () => {
    const { rerender } = renderComponent(landing(null));
    rerender(landing("row"));
    expect(screen.queryByTestId("landing-outline")).toBeNull();
  });

  it("is simply there under Reduce Motion", () => {
    motion.reducedMotion = true;
    renderComponent(landing("row"));
    expect(screen.getByText("The card")).toBeDefined();
    expect(screen.queryByTestId("landing-outline")).toBeNull();
  });
});
