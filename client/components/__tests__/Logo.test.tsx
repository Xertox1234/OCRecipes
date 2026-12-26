// @vitest-environment jsdom
import React from "react";
import { screen } from "@testing-library/react";
import * as RN from "react-native";
import { renderComponent } from "../../../test/utils/render-component";
import { ACCENT_IDS, themeFor, type AccentId } from "@/constants/accents";
import { LOGO_BOWL, LOGO_COLOURS, LOGO_LINES } from "@/constants/logo";
import { Logo, LogoMark } from "../Logo";

const look = vi.hoisted(() => ({
  scheme: "light" as "light" | "dark",
  accent: "orange",
}));
vi.mock("@/hooks/useTheme", () => ({
  useTheme: () => ({
    theme: themeFor(look.scheme, look.accent as AccentId),
    isDark: look.scheme === "dark",
    colorScheme: look.scheme,
  }),
}));

const fills = (container: HTMLElement) => ({
  lines: [...container.querySelectorAll("rect")].map((r) =>
    r.getAttribute("fill"),
  ),
  bowl: container.querySelector("path")?.getAttribute("fill"),
});

describe("Logo", () => {
  beforeEach(() => {
    look.scheme = "light";
    look.accent = "orange";
  });

  it("is one heading, read as OCRecipes", () => {
    const { container } = renderComponent(<Logo />);
    const headings = screen.getAllByRole("header");
    expect(headings).toHaveLength(1);
    expect(headings[0].getAttribute("aria-label")).toBe("OCRecipes");
    expect(container.textContent).toBe("OCRecipes");
  });

  it("writes the name in Lexend, in the text colour", () => {
    renderComponent(<Logo />);
    const name = screen.getByText("OCRecipes");
    expect(name.style.fontFamily).toBe("Lexend_600SemiBold");
    expect(name.style.fontSize).toBe("24px");
    const expected = document.createElement("i").style;
    expected.color = themeFor("light", "orange").text;
    expect(name.style.color).toBe(expected.color);
  });

  it.each(["light", "dark"] as const)(
    "keeps its own orange on a %s page, whatever colour is chosen",
    (scheme) => {
      look.scheme = scheme;
      const { bowl, lines } = LOGO_COLOURS[scheme];
      for (const id of ACCENT_IDS) {
        look.accent = id;
        const { container, unmount } = renderComponent(<Logo />);
        expect(fills(container), id).toEqual({ bowl, lines: [lines, lines] });
        unmount();
      }
    },
  );
});

describe("LogoMark", () => {
  it("draws the approved shapes, cropped to them", () => {
    const { container } = renderComponent(<LogoMark size={37} />);
    const svg = container.querySelector("svg");
    expect(svg?.getAttribute("viewBox")).toBe("10 14 80 74");
    expect(svg?.getAttribute("height")).toBe("37");
    expect(svg?.getAttribute("width")).toBe("40");
    expect(container.querySelector("path")?.getAttribute("d")).toBe(LOGO_BOWL);
    expect(
      [...container.querySelectorAll("rect")].map((r) =>
        ["x", "y", "width", "height", "rx"].map((k) =>
          Number(r.getAttribute(k)),
        ),
      ),
    ).toEqual(LOGO_LINES.map((l) => [l.x, l.y, l.width, l.height, l.radius]));
  });
});

describe("the drawing", () => {
  it("is the one in the design", () => {
    expect(LOGO_LINES).toEqual([
      { x: 22, y: 18, width: 56, height: 10.5, radius: 5.25 },
      { x: 22, y: 35, width: 36, height: 10.5, radius: 5.25 },
    ]);
    expect(LOGO_COLOURS).toEqual({
      icon: { background: "#B5451C", bowl: "#FFFFFF", lines: "#FFB997" },
      iconDark: { background: "#141312", bowl: "#FF7A45", lines: "#8F4A2F" },
      iconTinted: { background: "#1C1C1E", bowl: "#FFFFFF", lines: "#8E8E93" },
      light: { background: null, bowl: "#B5451C", lines: "#E39A78" },
      dark: { background: null, bowl: "#FF7A45", lines: "#8F4A2F" },
    });
  });

  it("stops growing at 1.4 times, so it fits the Coach's side menu", () => {
    const real = RN.useWindowDimensions();
    const size = vi
      .spyOn(RN, "useWindowDimensions")
      .mockReturnValue({ ...real, fontScale: 3 });
    const { container } = renderComponent(<Logo />);
    expect(
      Number(container.querySelector("svg")?.getAttribute("height")),
    ).toBeCloseTo(24 * 1.15 * 1.4);
    expect(
      screen.getByText("OCRecipes").getAttribute("maxfontsizemultiplier"),
    ).toBe("1.4");
    size.mockRestore();
  });
});
