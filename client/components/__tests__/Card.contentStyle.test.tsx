// @vitest-environment jsdom
/**
 * Card pads its children through an inner wrapper (`Spacing.xl`), so padding
 * passed on `style` stacks on top of it. `contentStyle` reaches that wrapper,
 * which is how a dense list row or summary card sets its real inner padding.
 */
import React from "react";
import { Text } from "react-native";
import { screen } from "@testing-library/react";
import { renderComponent } from "../../../test/utils/render-component";
import { Card } from "../Card";

function wrapperOf(text: string): HTMLElement {
  const wrapper = screen.getByText(text).parentElement;
  if (!wrapper) throw new Error("child has no wrapper");
  return wrapper;
}

describe("Card contentStyle", () => {
  it("applies contentStyle to the inner content wrapper", () => {
    renderComponent(
      <Card contentStyle={{ padding: 7 }}>
        <Text>Row</Text>
      </Card>,
    );

    expect(wrapperOf("Row").style.padding).toBe("7px");
  });

  it("keeps the default inner padding without contentStyle", () => {
    renderComponent(
      <Card>
        <Text>Row</Text>
      </Card>,
    );

    expect(wrapperOf("Row").style.padding).not.toBe("7px");
    expect(wrapperOf("Row").style.padding).not.toBe("");
  });
});
