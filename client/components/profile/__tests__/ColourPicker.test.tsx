// @vitest-environment jsdom
import React from "react";
import { fireEvent, screen, within } from "@testing-library/react";
import { renderComponent } from "../../../../test/utils/render-component";
import { ACCENT_IDS, ACCENT_NAMES, themeFor } from "@/constants/accents";
import { ColourPicker } from "../ColourPicker";

const { haptic } = vi.hoisted(() => ({ haptic: vi.fn() }));
vi.mock("@/components/kit/useKitHaptics", () => ({
  useKitHaptics: () => haptic,
}));

describe("ColourPicker", () => {
  beforeEach(() => vi.clearAllMocks());

  it("is a group of seven named choices, orange first", () => {
    renderComponent(<ColourPicker value="orange" onChange={vi.fn()} />);
    const group = screen.getByRole("radiogroup", { name: "Colour" });
    const names = within(group)
      .getAllByRole("radio")
      .map((radio) => radio.getAttribute("aria-label"));
    expect(names).toEqual(ACCENT_IDS.map((id) => ACCENT_NAMES[id]));
    expect(names[0]).toBe("Original orange");
    expect(names).toHaveLength(7);
  });

  it("draws each circle in its own colour, not the chosen one", () => {
    renderComponent(<ColourPicker value="herb" onChange={vi.fn()} />);
    const expected = document.createElement("i").style;
    screen.getAllByRole("radio").forEach((radio, i) => {
      expected.backgroundColor = themeFor("light", ACCENT_IDS[i]).accentSolid;
      const fills = [...radio.querySelectorAll<HTMLElement>("*")]
        .map((el) => el.style.backgroundColor)
        .filter(Boolean);
      expect(fills, ACCENT_IDS[i]).toEqual([expected.backgroundColor]);
    });
  });

  it("checks only the chosen one and shows its name", () => {
    renderComponent(<ColourPicker value="herb" onChange={vi.fn()} />);
    const checked = screen
      .getAllByRole("radio")
      .filter((radio) => radio.getAttribute("aria-checked") === "true");
    expect(checked.map((radio) => radio.getAttribute("aria-label"))).toEqual([
      "Herb green",
    ]);
    expect(screen.getByText("Herb green")).toBeTruthy();
  });

  it("reports a new colour once, with a tick", () => {
    const onChange = vi.fn();
    renderComponent(<ColourPicker value="orange" onChange={onChange} />);
    fireEvent.click(screen.getByRole("radio", { name: "Herb green" }));
    expect(onChange.mock.calls).toEqual([["herb"]]);
    expect(haptic.mock.calls).toEqual([["detent"]]);
  });

  it("does nothing when the chosen one is pressed again", () => {
    const onChange = vi.fn();
    renderComponent(<ColourPicker value="herb" onChange={onChange} />);
    fireEvent.click(screen.getByRole("radio", { name: "Herb green" }));
    expect(onChange).not.toHaveBeenCalled();
    expect(haptic).not.toHaveBeenCalled();
  });
});
