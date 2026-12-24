// @vitest-environment jsdom
// At the largest text sizes the three severity choices, side by side, broke
// their words across lines ("Mo / de / rat / e"), and a chosen allergen's chip
// ran off the screen with its severity (sim check 2026-12-24).
import React from "react";
import { fireEvent, screen } from "@testing-library/react";
import { BorderRadius } from "@/constants/theme";
import { renderComponent } from "../../../test/utils/render-component";
import { AllergenPicker } from "../AllergenPicker";

const { windowScale, tileStyles } = vi.hoisted(() => ({
  windowScale: { font: 1 },
  tileStyles: {} as Record<string, unknown>,
}));

vi.mock("react-native", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-native")>();
  return {
    ...actual,
    useWindowDimensions: () => ({
      ...actual.useWindowDimensions(),
      fontScale: windowScale.font,
    }),
  };
});

vi.mock("@/components/SelectableTile", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/components/SelectableTile")>();
  return {
    ...actual,
    SelectableTile: (
      props: React.ComponentProps<typeof actual.SelectableTile>,
    ) => {
      tileStyles[props.accessibilityLabel ?? ""] = props.style;
      return <actual.SelectableTile {...props} />;
    },
  };
});

function merge(s: unknown): Record<string, unknown> {
  return Array.isArray(s)
    ? Object.assign({}, ...s.map(merge))
    : ((s as Record<string, unknown>) ?? {});
}

function openQuestion(fontScale: number) {
  windowScale.font = fontScale;
  renderComponent(
    <AllergenPicker
      value={[{ name: "milk", severity: "moderate" }]}
      onChange={vi.fn()}
    />,
  );
  fireEvent.click(screen.getByRole("checkbox", { name: "Peanuts" }));
  const option = Object.keys(tileStyles).find((l) =>
    l.startsWith("Moderate for Peanuts"),
  );
  return merge(tileStyles[option ?? "missing"]);
}

function severityRowDirection() {
  return screen.getByRole("button", { name: /^Moderate for Peanuts/ })
    .parentElement?.style.flexDirection;
}

describe("AllergenPicker at large text", () => {
  it("shares one row between the severity choices at normal text", () => {
    expect(openQuestion(1).flex).toBe(1);
    expect(severityRowDirection()).toBe("row");
  });

  it("gives each severity choice its own full-width line at large text", () => {
    const style = openQuestion(3.12);
    expect(style.paddingVertical).toBeDefined();
    expect(style.flex).toBeUndefined();
    expect(severityRowDirection()).toBe("column");
  });

  it("keeps a chosen allergen's chip a one-line pill at normal text", () => {
    openQuestion(1);
    const chip = merge(tileStyles["Dairy/Milk, moderate"]);
    expect(chip.flexDirection).toBe("row");
    expect(chip.borderRadius).toBe(BorderRadius.full);
  });

  it("keeps a chosen allergen's chip on the screen, its severity under the name", () => {
    openQuestion(3.12);
    const chip = merge(tileStyles["Dairy/Milk, moderate"]);
    expect(chip.maxWidth).toBe("100%");
    expect(chip.flexDirection).toBe("column");
    // Two lines in a full pill put the text over its rounded ends.
    expect(chip.borderRadius).toBe(BorderRadius.card);
    expect(merge(tileStyles["Peanuts"]).borderRadius).toBe(BorderRadius.full);
  });
});
