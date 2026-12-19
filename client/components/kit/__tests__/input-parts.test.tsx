// @vitest-environment jsdom
import React from "react";
import { act, fireEvent, screen } from "@testing-library/react";
import { renderComponent } from "../../../../test/utils/render-component";
import { reactProps } from "../../../../test/utils/react-props";
import { Slider } from "../Slider";
import { PortionRuler } from "../PortionRuler";
import { Stepper } from "../Stepper";
import { ChoiceChips } from "../ChoiceChips";

const { selection } = vi.hoisted(() => ({ selection: vi.fn() }));
vi.mock("@/hooks/useHaptics", () => ({
  useHaptics: () => ({ selection, impact: vi.fn(), notification: vi.fn() }),
}));

function adjust(el: HTMLElement, actionName: "increment" | "decrement") {
  act(() => {
    (reactProps(el).onAccessibilityAction as (e: unknown) => void)({
      nativeEvent: { actionName },
    });
  });
}

beforeEach(() => selection.mockClear());

describe("Slider", () => {
  it("is one adjustable control that steps and ticks a detent", () => {
    const onChange = vi.fn();
    renderComponent(
      <Slider
        label="Protein target"
        value={100}
        min={50}
        max={200}
        step={10}
        format={(v) => `${v} g`}
        onChange={onChange}
      />,
    );
    const control = screen.getByLabelText("Protein target");
    adjust(control, "increment");
    expect(onChange).toHaveBeenLastCalledWith(110);
    expect(selection).toHaveBeenCalledTimes(1);
    adjust(control, "decrement");
    expect(onChange).toHaveBeenLastCalledWith(90);
  });

  it("does nothing at the end of its range", () => {
    const onChange = vi.fn();
    renderComponent(
      <Slider
        label="Spice"
        value={5}
        min={0}
        max={5}
        step={1}
        onChange={onChange}
      />,
    );
    adjust(screen.getByLabelText("Spice"), "increment");
    expect(onChange).not.toHaveBeenCalled();
    expect(selection).not.toHaveBeenCalled();
  });
});

describe("PortionRuler", () => {
  it("steps by the ruler's mark size for screen readers", () => {
    const onChange = vi.fn();
    renderComponent(
      <PortionRuler
        label="Portion"
        value={1}
        min={0}
        max={3}
        step={0.25}
        majorEvery={4}
        format={(v) => `${v} cups`}
        onChange={onChange}
      />,
    );
    expect(screen.getByText("1 cups")).toBeDefined();
    adjust(screen.getByLabelText("Portion"), "increment");
    expect(onChange).toHaveBeenLastCalledWith(1.25);
  });
});

describe("Stepper", () => {
  it("steps by a decimal step and shows the unit", () => {
    const onChange = vi.fn();
    renderComponent(
      <Stepper
        label="Cups"
        value={1.5}
        min={0}
        max={4}
        step={0.5}
        unit="cups"
        onChange={onChange}
      />,
    );
    expect(screen.getByText("1.5 cups")).toBeDefined();
    adjust(screen.getByLabelText("Cups"), "increment");
    expect(onChange).toHaveBeenLastCalledWith(2);
  });
});

describe("Stepper with a tiny step", () => {
  it("renders a step written in exponent form", () => {
    renderComponent(
      <Stepper
        label="Dose"
        value={0}
        min={0}
        max={1}
        step={1e-7}
        onChange={vi.fn()}
      />,
    );
    expect(screen.getByText("0.0000000")).toBeDefined();
  });
});

describe("ChoiceChips", () => {
  it("is a named radio group that reports the picked answer", () => {
    const onChange = vi.fn();
    renderComponent(
      <ChoiceChips
        label="Cooked in oil?"
        choices={[
          { value: "none", label: "No oil" },
          { value: "light", label: "Lightly" },
        ]}
        selected="none"
        onChange={onChange}
      />,
    );
    expect(screen.getByRole("radiogroup")).toBeDefined();
    fireEvent.click(screen.getByText("Lightly"));
    expect(onChange).toHaveBeenCalledWith("light");
  });
});
