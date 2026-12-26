// @vitest-environment jsdom
import React from "react";
import { act, fireEvent, screen } from "@testing-library/react";

import { ACCENT_IDS, themeFor, type AccentId } from "@/constants/accents";
import { renderComponent } from "../../../../test/utils/render-component";
import { reactProps } from "../../../../test/utils/react-props";
import { contrastRatio as contrast } from "../../../../test/utils/wcag-contrast";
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

const look = vi.hoisted(() => ({
  scheme: "light" as "light" | "dark",
  accent: "orange",
}));
vi.mock("@/hooks/useTheme", () => ({
  useTheme: () => ({ theme: themeFor(look.scheme, look.accent as AccentId) }),
}));
/** Every colour choice, light and dark. */
const LOOKS = (["light", "dark"] as const).flatMap((scheme) =>
  ACCENT_IDS.map((accent) => ({ scheme, accent })),
);
const wear = (next: (typeof LOOKS)[number]) => {
  Object.assign(look, next);
  return themeFor(next.scheme, next.accent);
};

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
  wear({ scheme: "light", accent: "orange" });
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
    expect(control.getAttribute("aria-hint")).toBe("At 6 pm");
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

  it("leaves the buzz to its caller when quiet", () => {
    const { onChange } = draw({ quiet: true });
    fireEvent.click(screen.getByRole("switch"));
    expect(onChange).toHaveBeenCalledExactlyOnceWith(true);
    expect(impact).not.toHaveBeenCalled();
  });

  it("does nothing while disabled", () => {
    const { onChange } = draw({ disabled: true });
    fireEvent.click(screen.getByRole("switch"));
    expect(onChange).not.toHaveBeenCalled();
    expect(impact).not.toHaveBeenCalled();
  });

  it("takes no presses while busy, at full strength", () => {
    const { onChange } = draw({ busy: true });
    const control = screen.getByRole("switch");
    fireEvent.click(control);
    expect(onChange).not.toHaveBeenCalled();
    expect(control.getAttribute("aria-busy")).toBe("true");
    expect(html()).not.toContain("opacity: 0.4");
  });

  it("says why it is off-limits, in the label and in words you can read", () => {
    const { onChange } = draw({ disabledReason: "Turn on the report first." });
    const control = screen.getByRole("switch", {
      name: "Remind me, Turn on the report first.",
    });
    expect(control.getAttribute("aria-disabled")).toBe("true");
    expect(control.getAttribute("aria-hint")).toBeNull();
    expect(screen.queryByText("At 6 pm")).toBeNull();
    fireEvent.click(control);
    expect(onChange).not.toHaveBeenCalled();
    // Only the switch is dimmed, never the reason.
    let el: HTMLElement | null = screen.getByText("Turn on the report first.");
    for (; el; el = el.parentElement) expect(el.style.opacity).toBe("");
    expect(html()).toContain("opacity: 0.4");
  });

  it("carries a test id and an icon", () => {
    draw({ testID: "my-switch", icon: "users" });
    expect(screen.getByTestId("my-switch").getAttribute("role")).toBe("switch");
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

  it.each(LOOKS)("has a solid track, off and on ($scheme $accent)", (next) => {
    const theme = wear(next);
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

  /** The scaled part that fills, and the line that draws on it. */
  type Drawn = { transform?: { scale: number }[]; backgroundColor?: string };
  const styleOf = (el: Element) => (reactProps(el).style ?? {}) as Drawn;
  const fillOf = (c: HTMLElement) => {
    const fill = [...c.querySelectorAll("div")].find(
      (el) => styleOf(el).transform,
    );
    if (!fill) throw new Error("Nothing here fills");
    return fill;
  };
  const scaleOf = (c: HTMLElement) => styleOf(fillOf(c)).transform?.[0].scale;
  const tickOf = (c: HTMLElement) =>
    reactProps(c.querySelector("path")!).animatedProps;

  it("draws an empty ring, then a filled circle with its tick", () => {
    const empty = renderComponent(<CheckCircle checked={false} />);
    expect(scaleOf(empty.container)).toBe(0);
    expect(tickOf(empty.container)).toEqual({ strokeDashoffset: 19 });
    empty.unmount();
    const done = renderComponent(<CheckCircle checked />);
    expect(scaleOf(done.container)).toBe(1);
    expect(tickOf(done.container)).toEqual({ strokeDashoffset: 0 });
  });

  it("fills the heart only when saved", () => {
    const empty = renderComponent(<Heart saved={false} />);
    expect(scaleOf(empty.container)).toBe(0);
    empty.unmount();
    const { container } = renderComponent(<Heart saved />);
    expect(scaleOf(container)).toBe(1);
  });

  it.each(LOOKS)("uses the control colours ($scheme $accent)", (next) => {
    const theme = wear(next);
    const { container, unmount } = renderComponent(<CheckCircle checked />);
    expect(container.innerHTML).toContain(rgb(theme.textSecondary));
    expect(styleOf(fillOf(container)).backgroundColor).toBe(theme.control);
    expect(reactProps(container.querySelector("path")!).stroke).toBe(
      theme.onControl,
    );
    unmount();
    const heart = renderComponent(<Heart saved />);
    expect(
      reactProps(fillOf(heart.container).querySelector("path")!).fill,
    ).toBe(theme.control);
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
    // The second set of words, drawn on the block, is only for the eye.
    const [, onBlock] = screen.getAllByText("Breakfast");
    expect(onBlock.closest('[aria-hidden="true"]')).not.toBeNull();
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

  it.each(LOOKS)("has words you can read ($scheme $accent)", (next) => {
    const theme = wear(next);
    renderComponent(
      <Tabs
        label="Meal"
        options={[...MEALS]}
        value="lunch"
        onChange={vi.fn()}
      />,
    );
    const [below, onBlock] = screen.getAllByText("Breakfast");
    expect(below.style.color).toBe(rgb(theme.textSecondary));
    expect(onBlock.style.color).toBe(rgb(theme.onControl));
    const block = onBlock.closest<HTMLElement>('[aria-hidden="true"]')!;
    expect(block.style.backgroundColor).toBe(rgb(theme.control));
    expect(
      contrast(theme.textSecondary, theme.backgroundTertiary),
    ).toBeGreaterThanOrEqual(4.5);
    expect(contrast(theme.onControl, theme.control)).toBeGreaterThanOrEqual(
      4.5,
    );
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
