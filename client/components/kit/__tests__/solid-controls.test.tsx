// @vitest-environment jsdom
import React from "react";
import { act, fireEvent, screen } from "@testing-library/react";

import { Colors } from "@/constants/theme";
import { renderComponent } from "../../../../test/utils/render-component";
import { reactProps } from "../../../../test/utils/react-props";
import { CheckCircle } from "../CheckCircle";
import { CountStepper } from "../CountStepper";
import { Heart } from "../Heart";
import { Tabs } from "../Tabs";
import { Toggle } from "../Toggle";

const { selection, impact } = vi.hoisted(() => ({
  selection: vi.fn(),
  impact: vi.fn(),
}));
vi.mock("@/hooks/useHaptics", () => ({
  useHaptics: () => ({ selection, impact, notification: vi.fn() }),
}));

// The shared mock always gives the last colour; a switch needs the right one.
vi.mock("react-native-reanimated", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  interpolateColor: (at: number, _range: number[], colours: string[]) =>
    colours[at < 0.5 ? 0 : 1],
}));

const theme = Colors.light;
const html = () => document.body.innerHTML;
/** A colour as the DOM writes it. */
const rgb = (hex: string) => {
  const el = document.createElement("div");
  el.style.color = hex;
  return el.style.color;
};

beforeEach(() => {
  selection.mockClear();
  impact.mockClear();
});

describe("Toggle", () => {
  const draw = (props: Partial<React.ComponentProps<typeof Toggle>> = {}) => {
    const onChange = vi.fn();
    const view = renderComponent(
      <Toggle
        label="Remind me"
        hint="At 6 pm"
        value={false}
        onChange={onChange}
        {...props}
      />,
    );
    return { onChange, view };
  };

  it("is one switch with its label, hint and state", () => {
    draw();
    const control = screen.getByRole("switch");
    expect(control.getAttribute("aria-label")).toBe("Remind me");
    expect(control.getAttribute("aria-checked")).toBe("false");
    expect(screen.getAllByRole("switch")).toHaveLength(1);
  });

  it("turns over from anywhere on its row, firmer going on than off", () => {
    const { onChange, view } = draw();
    fireEvent.click(screen.getByText("Remind me"));
    expect(onChange).toHaveBeenCalledExactlyOnceWith(true);
    expect(impact).toHaveBeenLastCalledWith("medium");
    view.rerender(<Toggle label="Remind me" value onChange={onChange} />);
    fireEvent.click(screen.getByRole("switch"));
    expect(onChange).toHaveBeenLastCalledWith(false);
    expect(impact).toHaveBeenLastCalledWith("light");
  });

  it("does nothing while disabled", () => {
    const { onChange } = draw({ disabled: true });
    fireEvent.click(screen.getByRole("switch"));
    expect(onChange).not.toHaveBeenCalled();
    expect(impact).not.toHaveBeenCalled();
  });

  it("goes over at once, and back if saving fails", async () => {
    let fail: (e: Error) => void = () => {};
    draw({ onChange: () => new Promise<void>((_, no) => (fail = no)) });
    const checked = () =>
      screen.getByRole("switch").getAttribute("aria-checked");
    fireEvent.click(screen.getByRole("switch"));
    expect(checked()).toBe("true");
    await act(async () => fail(new Error("offline")));
    expect(checked()).toBe("false");
  });

  it("ignores an old save that fails after a newer tap", async () => {
    const fails: ((e: Error) => void)[] = [];
    draw({ onChange: () => new Promise<void>((_, no) => fails.push(no)) });
    const control = () => screen.getByRole("switch");
    fireEvent.click(control());
    fireEvent.click(control());
    fireEvent.click(control());
    await act(async () => fails[0](new Error("offline")));
    expect(control().getAttribute("aria-checked")).toBe("true");
  });

  it("has a solid track for off and for on", () => {
    const { view } = draw();
    expect(html()).toContain(rgb(theme.controlOff));
    view.unmount();
    draw({ value: true });
    expect(html()).toContain(rgb(theme.control));
    expect(html()).toContain(rgb(theme.onControl));
  });
});

describe("CheckCircle and Heart", () => {
  it.each([
    ["CheckCircle", <CheckCircle key="c" checked />],
    ["Heart", <Heart key="h" saved />],
  ])("%s is only a picture: its row says it", (_name, part) => {
    const { container } = renderComponent(part);
    expect(container.querySelector('[aria-hidden="true"]')).not.toBeNull();
    expect(container.querySelector("[role],[aria-label]")).toBeNull();
  });

  it("draws an empty ring, then a filled circle with its tick", () => {
    const { container, unmount } = renderComponent(
      <CheckCircle checked={false} />,
    );
    expect(container.innerHTML).toContain(rgb(theme.textSecondary));
    unmount();
    const done = renderComponent(<CheckCircle checked />);
    expect(done.container.innerHTML).toContain(rgb(theme.control));
    expect(done.container.innerHTML).toContain(theme.onControl);
  });
});

describe("Tabs", () => {
  const MEALS = [
    { value: "breakfast", label: "Breakfast" },
    { value: "lunch", label: "Lunch" },
    { value: "dinner", label: "Dinner" },
  ] as const;

  it("is a named group of choices, each heard once", () => {
    renderComponent(
      <Tabs
        label="Meal"
        options={[...MEALS]}
        value="lunch"
        onChange={vi.fn()}
      />,
    );
    expect(screen.getByRole("radiogroup").getAttribute("aria-label")).toBe(
      "Meal",
    );
    const radios = screen.getAllByRole("radio");
    expect(radios.map((r) => r.getAttribute("aria-label"))).toEqual([
      "Breakfast",
      "Lunch",
      "Dinner",
    ]);
    expect(radios.map((r) => r.getAttribute("aria-selected"))).toEqual([
      "false",
      "true",
      "false",
    ]);
  });

  it("keeps each word whole at large text, in both colours", () => {
    renderComponent(
      <Tabs
        label="Meal"
        options={[...MEALS]}
        value="lunch"
        onChange={vi.fn()}
      />,
    );
    const words = screen.getAllByText("Breakfast");
    expect(words).toHaveLength(2);
    for (const word of words) {
      expect(reactProps(word)).toMatchObject({
        numberOfLines: 1,
        adjustsFontSizeToFit: true,
        maxFontSizeMultiplier: 1.5,
      });
    }
  });

  it("ticks and reports a new choice, and ignores the one it has", () => {
    const onChange = vi.fn();
    renderComponent(
      <Tabs
        label="Meal"
        options={[...MEALS]}
        value="lunch"
        onChange={onChange}
      />,
    );
    const [, lunch, dinner] = screen.getAllByRole("radio");
    fireEvent.click(lunch);
    expect(onChange).not.toHaveBeenCalled();
    expect(selection).not.toHaveBeenCalled();
    fireEvent.click(dinner);
    expect(onChange).toHaveBeenCalledExactlyOnceWith("dinner");
    expect(selection).toHaveBeenCalledTimes(1);
  });
});

describe("CountStepper", () => {
  const draw = (value: number, onChange = vi.fn()) => {
    renderComponent(
      <CountStepper
        label="People"
        value={value}
        min={1}
        max={4}
        onChange={onChange}
      />,
    );
    return onChange;
  };
  const byReader = (actionName: "increment" | "decrement") =>
    act(() => {
      const props = reactProps(screen.getByLabelText("People"));
      (props.onAccessibilityAction as (e: unknown) => void)({
        nativeEvent: { actionName },
      });
    });
  const button = (name: string) =>
    document.querySelector(`[aria-label="${name}"]`)!;

  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("steps with a tick, by touch and by screen reader", () => {
    const onChange = draw(2);
    fireEvent.click(button("More People"));
    expect(onChange).toHaveBeenLastCalledWith(3);
    expect(selection).toHaveBeenCalledTimes(1);
    byReader("decrement");
    expect(onChange).toHaveBeenLastCalledWith(1);
  });

  it("gives two short taps at the wall, and changes nothing", () => {
    const onChange = draw(4);
    fireEvent.click(button("More People"));
    expect(impact).toHaveBeenCalledTimes(1);
    act(() => void vi.advanceTimersByTime(89));
    expect(impact).toHaveBeenCalledTimes(1);
    act(() => void vi.advanceTimersByTime(1));
    expect(impact).toHaveBeenCalledTimes(2);
    expect(impact).toHaveBeenLastCalledWith("light");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("does nothing for a screen reader at the end of its range", () => {
    const onChange = draw(4);
    byReader("increment");
    act(() => void vi.advanceTimersByTime(200));
    expect(onChange).not.toHaveBeenCalled();
    expect(impact).not.toHaveBeenCalled();
  });
});
