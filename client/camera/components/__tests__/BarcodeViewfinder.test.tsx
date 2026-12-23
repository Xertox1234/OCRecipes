// @vitest-environment jsdom
import React from "react";
import { screen } from "@testing-library/react";
import { withSpring, withTiming } from "react-native-reanimated";
import { renderComponent } from "../../../../test/utils/render-component";
import { BarcodeViewfinder } from "../BarcodeViewfinder";

// Shared values that keep what an effect writes, and transforms jsdom can
// show: the corners are what the user sees, and only effects move them.
vi.mock("react-native-reanimated", async (orig) => {
  const actual = await orig<typeof import("react-native-reanimated")>();
  const { useRef } = await import("react");
  return {
    ...actual,
    useSharedValue: (init: number) => {
      const sv = useRef({
        value: init,
        set(next: number) {
          this.value = next;
        },
      });
      return sv.current;
    },
    useAnimatedStyle: (fn: () => { transform?: Record<string, number>[] }) => {
      const style = fn();
      return {
        ...style,
        ...(style.transform && {
          transform: style.transform
            .map((t) => Object.entries(t).map(([k, v]) => `${k}(${v}px)`))
            .join(" "),
        }),
      };
    },
    withSpring: vi.fn((value: number) => value),
    withTiming: vi.fn((value: number) => value),
  };
});

type Props = React.ComponentProps<typeof BarcodeViewfinder>;
const BASE: Props = {
  confidence: 0,
  armed: true,
  sweeping: false,
  found: false,
  sweepMs: 1000,
  reducedMotion: false,
};
const CODE = { x: 100, y: 300, width: 120, height: 60 };

/** Render once more after the effects, so the DOM shows what they wrote. */
function setup(props: Partial<Props> = {}) {
  const el = (p: Partial<Props>) => <BarcodeViewfinder {...BASE} {...p} />;
  const { rerender } = renderComponent(el(props));
  const update = (p: Partial<Props>) => {
    vi.mocked(withSpring).mockClear();
    vi.mocked(withTiming).mockClear();
    rerender(el(p));
    rerender(el({ ...p }));
  };
  return { update };
}

const area = () => screen.getByTestId("barcode-viewfinder-area");

/** The rect the four corners draw, from their transforms (26 pt corners). */
function corners() {
  const at = [...area().parentElement!.children].slice(1).map((el) => {
    const m = /translateX\((.+)px\) translateY\((.+)px\)/.exec(
      (el as HTMLElement).style.transform,
    )!;
    return { x: Number(m[1]), y: Number(m[2]) };
  });
  const [tl, tr, bl, br] = at;
  expect(at).toHaveLength(4);
  expect([tr.y, bl.x]).toEqual([tl.y, tl.x]);
  expect(br).toEqual({ x: tr.x, y: bl.y });
  return {
    left: `${tl.x}px`,
    top: `${tl.y}px`,
    width: `${br.x + 26 - tl.x}px`,
    height: `${br.y + 26 - tl.y}px`,
  };
}

function areaRect() {
  const { left, top, width, height } = area().style;
  return { left, top, width, height };
}

const REST = { left: "57.5px", top: "326px", width: "260px", height: "160px" };

describe("BarcodeViewfinder", () => {
  beforeEach(() => vi.clearAllMocks());

  it("closes the corners on the code, follows it, and opens again", () => {
    const { update } = setup();
    expect(corners()).toEqual(REST);

    update({ hug: CODE });
    // 12 pt of air each side.
    const hugged = {
      left: "88px",
      top: "288px",
      width: "144px",
      height: "84px",
    };
    expect(corners()).toEqual(hugged);
    expect(withSpring).toHaveBeenCalled();

    update({ hug: { ...CODE, x: 110 } });
    expect(corners()).toEqual({ ...hugged, left: "98px" });

    update({});
    expect(corners()).toEqual(REST);
    expect(withSpring).not.toHaveBeenCalled();
    expect(withTiming).toHaveBeenCalledWith(130, expect.anything());
  });

  it("takes the label shape above the controls", () => {
    const { update } = setup();
    update({ shape: "label", bottomInset: 200 });
    expect(corners()).toEqual({
      left: "87.5px",
      top: "171px",
      width: "200px",
      height: "270px",
    });
  });

  it("jumps with the green fill when the controls go, so the two stay together", () => {
    const { update } = setup({ shape: "label", bottomInset: 200, found: true });
    update({ shape: "label", bottomInset: 100, found: true });
    expect(screen.getByTestId("barcode-viewfinder-tint")).toBeDefined();
    expect(corners()).toEqual(areaRect());
    // (812 - 100) / 2: set at once, not glided to.
    expect(withTiming).not.toHaveBeenCalledWith(356, expect.anything());
    expect(withSpring).not.toHaveBeenCalled();
  });

  it("sweeps along a sideways barcode, not across its short side", () => {
    const line = () => screen.getByTestId("barcode-viewfinder-sweep").style;
    const { update } = setup({ hug: CODE, sweeping: true });
    expect(line().width).toBe("3px");
    update({ hug: { ...CODE, width: 60, height: 120 }, sweeping: true });
    expect(line().height).toBe("3px");
    expect(line().transform).toContain("translateY");
  });

  it("keeps to the box that holds the sweep while it runs", () => {
    const { update } = setup({ hug: CODE, sweeping: true });
    const moved = { ...CODE, x: 110 };
    update({ hug: moved, sweeping: true });
    expect(corners()).toEqual(areaRect());
    expect(corners()).toMatchObject({ left: "98px", width: "144px" });
    expect(withSpring).not.toHaveBeenCalled();
  });

  it("jumps on to the code with Reduce Motion", () => {
    const { update } = setup({ reducedMotion: true });
    update({ hug: CODE, reducedMotion: true });
    expect(corners()).toMatchObject({ left: "88px", width: "144px" });
    expect(withSpring).not.toHaveBeenCalled();
  });
});
