// @vitest-environment jsdom
import React from "react";
import { screen, fireEvent } from "@testing-library/react";
import { renderComponent } from "../../../test/utils/render-component";
import { Colors } from "@/constants/theme";
import { Button } from "../Button";
import { buttonVariantColors } from "../button-utils";

const { haptic, lineProps } = vi.hoisted(() => ({
  haptic: vi.fn(),
  lineProps: [] as Record<string, unknown>[],
}));
vi.mock("@/components/kit/useKitHaptics", () => ({
  useKitHaptics: () => haptic,
}));
vi.mock("@/components/kit/LineDrawing", () => ({
  LineDrawing: (props: Record<string, unknown>) => {
    lineProps.push(props);
    return <span data-testid="line" />;
  },
}));

beforeEach(() => {
  haptic.mockClear();
  lineProps.length = 0;
});

describe("Button", () => {
  it("renders children text", () => {
    renderComponent(<Button>Click me</Button>);
    expect(screen.getByText("Click me")).toBeDefined();
  });

  it("gives its words the whole width, so Android can't drop the last one", () => {
    renderComponent(<Button>Just curious</Button>);
    expect(screen.getByText("Just curious").style.alignSelf).toBe("stretch");
  });

  it("calls onPress when clicked", () => {
    const onPress = vi.fn();
    renderComponent(<Button onPress={onPress}>Press</Button>);
    fireEvent.click(screen.getByRole("button"));
    expect(onPress).toHaveBeenCalledOnce();
  });

  it("does not call onPress when disabled", () => {
    const onPress = vi.fn();
    renderComponent(
      <Button onPress={onPress} disabled>
        Disabled
      </Button>,
    );
    fireEvent.click(screen.getByRole("button"));
    expect(onPress).not.toHaveBeenCalled();
  });

  it("does not call onPress when loading", () => {
    const onPress = vi.fn();
    renderComponent(
      <Button onPress={onPress} loading>
        Loading
      </Button>,
    );
    fireEvent.click(screen.getByRole("button"));
    expect(onPress).not.toHaveBeenCalled();
  });

  it("keeps its words beside a running line while loading", () => {
    renderComponent(
      <Button variant="secondary" loading>
        Save
      </Button>,
    );
    expect(screen.getByText("Save")).toBeDefined();
    expect(screen.queryByRole("progressbar")).toBeNull();
    expect(lineProps.at(-1)).toMatchObject({ shape: "flat", running: true });
    // The line is drawn in the label's own colour, whatever the variant.
    expect(lineProps.at(-1)?.color).toBe(
      buttonVariantColors("secondary", Colors.light, false).textColor,
    );
  });

  it("sets accessibility state for disabled", () => {
    renderComponent(<Button disabled>Disabled</Button>);
    const btn = screen.getByRole("button");
    expect(btn.getAttribute("aria-disabled")).toBe("true");
  });

  it("sets accessibility state for loading (busy)", () => {
    renderComponent(<Button loading>Saving</Button>);
    const btn = screen.getByRole("button");
    expect(btn.getAttribute("aria-busy")).toBe("true");
  });

  it("says loadingText instead of its own words when it has one", () => {
    renderComponent(
      <Button loading loadingText="Saving...">
        Save
      </Button>,
    );
    expect(screen.getByTestId("line")).toBeDefined();
    expect(screen.getByText("Saving...")).toBeDefined();
    expect(screen.queryByText("Save")).toBeNull();
  });

  it("draws no line at rest", () => {
    renderComponent(<Button>Save</Button>);
    expect(screen.queryByTestId("line")).toBeNull();
  });

  it("renders all 4 variants without crashing", () => {
    const variants = ["primary", "secondary", "outline", "ghost"] as const;
    for (const variant of variants) {
      const { unmount } = renderComponent(
        <Button variant={variant}>{variant}</Button>,
      );
      expect(screen.getByText(variant)).toBeDefined();
      unmount();
    }
  });

  it("derives accessibility label from string children", () => {
    renderComponent(<Button>Submit form</Button>);
    expect(screen.getByRole("button").getAttribute("aria-label")).toBe(
      "Submit form",
    );
  });

  it("centres every line of a label that wraps", () => {
    renderComponent(<Button>Plan from pantry</Button>);
    expect(screen.getByText("Plan from pantry").style.textAlign).toBe("center");
  });

  it("uses explicit accessibilityLabel over derived", () => {
    renderComponent(<Button accessibilityLabel="Custom label">Text</Button>);
    expect(screen.getByRole("button").getAttribute("aria-label")).toBe(
      "Custom label",
    );
  });
});

describe("Button — one haptic a press", () => {
  it("taps, or gives the haptic it was asked for", () => {
    const { unmount } = renderComponent(<Button>Next</Button>);
    fireEvent.click(screen.getByRole("button"));
    expect(haptic.mock.calls).toEqual([["tap"]]);
    unmount();
    haptic.mockClear();
    renderComponent(<Button haptic="confirm">Log it</Button>);
    fireEvent.click(screen.getByRole("button"));
    expect(haptic.mock.calls).toEqual([["confirm"]]);
  });

  it("leaves it to a handler that plays its own", () => {
    const onPress = vi.fn();
    renderComponent(
      <Button haptic="none" onPress={onPress}>
        Log
      </Button>,
    );
    fireEvent.click(screen.getByRole("button"));
    expect(onPress).toHaveBeenCalledOnce();
    expect(haptic).not.toHaveBeenCalled();
  });

  it.each([{ disabled: true }, { loading: true }])(
    "is silent with %o",
    (props) => {
      renderComponent(<Button {...props}>Save</Button>);
      fireEvent.click(screen.getByRole("button"));
      expect(haptic).not.toHaveBeenCalled();
    },
  );
});

describe("Button — keyboard focus", () => {
  it("shows a 2.5 ring on focus, and drops it on blur", () => {
    renderComponent(<Button>Save</Button>);
    const button = screen.getByRole("button");
    expect(screen.queryByTestId("button-focus-ring")).toBeNull();
    fireEvent.focus(button);
    const ring = screen.getByTestId("button-focus-ring").getAttribute("style");
    expect(ring).toContain("border-width: 2.5px");
    fireEvent.blur(button);
    expect(screen.queryByTestId("button-focus-ring")).toBeNull();
  });

  it("drops it on a press", () => {
    renderComponent(<Button>Save</Button>);
    const button = screen.getByRole("button");
    fireEvent.focus(button);
    fireEvent.mouseDown(button);
    expect(screen.queryByTestId("button-focus-ring")).toBeNull();
  });
});
