// @vitest-environment jsdom
import React from "react";
import { act, screen, waitFor } from "@testing-library/react";
import { AccessibilityInfo } from "react-native";
import * as Reanimated from "react-native-reanimated";

import { ACCENT_IDS, themeFor, type AccentId } from "@/constants/accents";
import { renderComponent } from "../../../../test/utils/render-component";
import { reactProps } from "../../../../test/utils/react-props";
import { LineDrawing } from "../LineDrawing";
import { Slider } from "../Slider";
import { StringSlider } from "../StringSlider";

interface Pan {
  onActivate: (e: object) => void;
  onUpdate: (e: object) => void;
  onFinalize: (e: object) => void;
}
interface Tap {
  enabled?: boolean;
  onActivate: (e: object) => void;
}
const { selection, pan, tap, look } = vi.hoisted(() => ({
  look: { scheme: "light" as "light" | "dark", accent: "orange" },
  selection: vi.fn(),
  pan: { current: null as unknown },
  tap: { current: null as unknown },
}));
vi.mock("@/hooks/useTheme", () => ({
  useTheme: () => ({ theme: themeFor(look.scheme, look.accent as AccentId) }),
}));
vi.mock("@/hooks/useHaptics", () => ({
  useHaptics: () => ({ selection, impact: vi.fn(), notification: vi.fn() }),
}));
vi.mock("react-native-gesture-handler", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  usePanGesture: (config: unknown) => (pan.current = config),
  useTapGesture: (config: unknown) => (tap.current = config),
}));
// Shared values that last from one render to the next, as the real ones do.
vi.mock("react-native-reanimated", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("react-native-reanimated")>();
  const { useRef } = await import("react");
  return {
    ...actual,
    useSharedValue: (init: number) => {
      const ref = useRef<unknown>(null);
      ref.current ??= actual.useSharedValue(init);
      return ref.current;
    },
  };
});

const gesture = () => pan.current as Pan;
const tapped = () => tap.current as Tap;
/** The slider is 330 wide, so its line is 300: 30 points a step. */
const WIDTH = 330;
const layOut = (label: string) =>
  act(() => {
    const props = reactProps(screen.getByLabelText(label));
    (props.onLayout as (e: object) => void)({
      nativeEvent: { layout: { width: WIDTH, height: 44 } },
    });
  });
const at = (x: number, translationY = 0) => ({
  x,
  translationX: 0,
  translationY,
});

/** Every colour choice, light and dark. */
const LOOKS = (["light", "dark"] as const).flatMap((scheme) =>
  ACCENT_IDS.map((accent) => ({ scheme, accent })),
);

beforeEach(() => {
  selection.mockClear();
  Object.assign(look, { scheme: "light", accent: "orange" });
});

describe("StringSlider", () => {
  const draw = (
    props: Partial<React.ComponentProps<typeof StringSlider>> = {},
  ) => {
    const onChange = vi.fn();
    const onCommit = vi.fn();
    const all = {
      label: "Protein",
      value: 5,
      min: 0,
      max: 10,
      step: 1,
      onChange,
      onCommit,
      ...props,
    };
    const view = renderComponent(<StringSlider {...all} />);
    layOut("Protein");
    return { onChange, onCommit, view, all };
  };
  const adjust = (actionName: string) =>
    act(() => {
      const props = reactProps(screen.getByLabelText("Protein"));
      (props.onAccessibilityAction as (e: object) => void)({
        nativeEvent: { actionName },
      });
    });

  it("is one adjustable control that says its value in words", () => {
    draw({ format: (v) => `${v} grams` });
    const control = screen.getByRole("adjustable");
    expect(reactProps(control).accessibilityValue).toMatchObject({
      now: 5,
      text: "5 grams",
    });
  });

  it("can be spoken in fuller words than it shows", () => {
    renderComponent(
      <StringSlider
        testID="prep"
        label="Max prep time"
        value={30}
        min={0}
        max={120}
        step={5}
        onChange={vi.fn()}
        format={(v) => `${v} min`}
        accessibilityLabel="Maximum prep time in minutes"
        accessibilityHint="Zero means no limit."
        spoken={(v) => `${v} minutes`}
      />,
    );
    const props = reactProps(
      screen.getByLabelText("Maximum prep time in minutes"),
    );
    expect(props.accessibilityValue).toMatchObject({ text: "30 minutes" });
    expect(screen.getByTestId("prep")).toBeDefined();
    expect(screen.getByText("Max prep time")).toBeDefined();
  });

  it("steps for a screen reader, saves each step, and stops at the end", () => {
    const { onChange, onCommit, view, all } = draw();
    adjust("increment");
    expect(onChange).toHaveBeenLastCalledWith(6);
    expect(onCommit).toHaveBeenLastCalledWith(6);
    expect(selection).toHaveBeenCalledTimes(1);
    view.rerender(<StringSlider {...all} value={10} />);
    adjust("increment");
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("reports each step once, and saves once when the finger lifts", () => {
    const { onChange, onCommit } = draw();
    act(() => {
      gesture().onActivate(at(165));
      gesture().onUpdate(at(196));
      gesture().onUpdate(at(197));
      gesture().onUpdate(at(230));
    });
    expect(onChange.mock.calls).toEqual([[6], [7]]);
    expect(onCommit).not.toHaveBeenCalled();
    act(() => gesture().onFinalize(at(230)));
    expect(onCommit).toHaveBeenCalledExactlyOnceWith(7);
  });

  it("goes to a tap, and saves it once", () => {
    const { onChange, onCommit } = draw();
    act(() => tapped().onActivate(at(255)));
    expect(onChange).toHaveBeenCalledExactlyOnceWith(8);
    expect(onCommit).toHaveBeenCalledExactlyOnceWith(8);
    expect(selection).toHaveBeenCalledTimes(1);
  });

  it("does nothing for a tap where it already is", () => {
    const { onChange, onCommit } = draw();
    act(() => tapped().onActivate(at(166)));
    expect(onChange).not.toHaveBeenCalled();
    expect(onCommit).not.toHaveBeenCalled();
  });

  // VoiceOver's double-tap is a touch at the middle of the control.
  it("takes no taps while a screen reader is on", async () => {
    const spy = vi
      .spyOn(AccessibilityInfo, "isScreenReaderEnabled")
      .mockResolvedValue(true);
    draw();
    await waitFor(() => expect(tapped().enabled).toBe(false));
    spy.mockRestore();
  });

  it("saves nothing when the drag never began, as when the chat scrolls", () => {
    const { onCommit } = draw();
    act(() => gesture().onFinalize(at(165)));
    expect(onCommit).not.toHaveBeenCalled();
  });

  it("keeps the handle under the finger when a new value lands mid-drag", () => {
    const { onChange, view, all } = draw();
    act(() => {
      gesture().onActivate(at(165));
      gesture().onUpdate(at(225));
    });
    view.rerender(<StringSlider {...all} value={2} />);
    onChange.mockClear();
    act(() => gesture().onUpdate(at(226)));
    expect(onChange).not.toHaveBeenCalled();
  });

  it.each([
    ["StringSlider", StringSlider],
    ["Slider", Slider],
  ])("%s puts its value on a second line when the text is large", (_, Part) => {
    renderComponent(
      <Part
        label="Protein"
        value={110}
        min={0}
        max={200}
        step={5}
        format={(v: number) => `${v} g`}
        onChange={vi.fn()}
      />,
    );
    const row = screen.getByText("110 g").parentElement as HTMLElement;
    expect(row.style.flexWrap).toBe("wrap");
  });

  it.each(LOOKS)("has a line you can see ($scheme $accent)", (next) => {
    Object.assign(look, next);
    const theme = themeFor(next.scheme, next.accent);
    const { view } = draw();
    const strokes = [...view.container.querySelectorAll("path")].map((p) =>
      p.getAttribute("stroke"),
    );
    expect(strokes).toEqual([theme.controlOff, theme.control]);
  });

  it("has a dot for each step, unless there are too many to see", () => {
    const { view, all } = draw({
      labels: (v) => (v === 5 ? "Half" : undefined),
    });
    expect(screen.getAllByTestId("slider-dot")).toHaveLength(11);
    expect(screen.getByText("Half")).toBeDefined();
    view.rerender(<StringSlider {...all} max={100} />);
    expect(screen.queryAllByTestId("slider-dot")).toHaveLength(0);
    view.rerender(<StringSlider {...all} dots={false} />);
    expect(screen.queryAllByTestId("slider-dot")).toHaveLength(0);
  });
});

describe("LineDrawing", () => {
  const paths = (c: HTMLElement) => c.querySelectorAll("path");

  it("is a picture only, solid when nothing is running", () => {
    const { container } = renderComponent(
      <LineDrawing shape="pan" width={100} />,
    );
    expect(container.querySelector('[aria-hidden="true"]')).not.toBeNull();
    expect(paths(container)).toHaveLength(1);
  });

  it("runs a second piece along the line while it works", () => {
    const { container } = renderComponent(
      <LineDrawing shape="pan" width={100} running />,
    );
    expect(paths(container)).toHaveLength(2);
  });

  it("runs nothing under Reduce Motion", () => {
    vi.spyOn(Reanimated, "useReducedMotion").mockReturnValue(true);
    const { container } = renderComponent(
      <LineDrawing shape="pan" width={100} running />,
    );
    expect(paths(container)).toHaveLength(1);
    vi.restoreAllMocks();
  });
});
