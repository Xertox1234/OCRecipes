// @vitest-environment jsdom
import React from "react";
import { StyleSheet, type ViewStyle } from "react-native";
import { fireEvent, screen } from "@testing-library/react";

import { renderComponent } from "../../../test/utils/render-component";
import { reactProps } from "../../../test/utils/react-props";
import { MicronutrientSection } from "../MicronutrientSection";

describe("MicronutrientSection", () => {
  it("lays its content out apart from its closed space, so it can open", () => {
    // In the flow of a space 0 high, the phone measures it as 0 for ever.
    renderComponent(
      <MicronutrientSection micronutrients={[]} isLoading={false} />,
    );
    let el: HTMLElement | null = screen.getByText(/not available/);
    while (el && !reactProps(el).onLayout) el = el.parentElement;
    const style = StyleSheet.flatten(
      reactProps(el as HTMLElement).style as ViewStyle,
    );
    expect(style).toMatchObject({ position: "absolute", left: 0, right: 0 });
  });

  it("hides what is folded away from a screen reader", () => {
    renderComponent(
      <MicronutrientSection micronutrients={[]} isLoading={false} />,
    );
    const hidden = () =>
      screen.getByText(/not available/).closest('[aria-hidden="true"]');
    expect(hidden()).not.toBeNull();
    fireEvent.click(screen.getByRole("button"));
    expect(hidden()).toBeNull();
  });
});
