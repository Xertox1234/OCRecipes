// @vitest-environment jsdom
import React from "react";
import { StyleSheet, type ViewStyle } from "react-native";
import { fireEvent, screen } from "@testing-library/react";
import { renderComponent } from "../../../../test/utils/render-component";
import { contrastRatio } from "../../../../test/utils/wcag-contrast";
import { reactProps } from "../../../../test/utils/react-props";
import { ACCENT_IDS, themeFor } from "@/constants/accents";
import { Button, Chart, ListRow, Picture, PictureChoice } from "..";

const { selection } = vi.hoisted(() => ({ selection: vi.fn() }));
vi.mock("@/hooks/useHaptics", () => ({
  useHaptics: () => ({ selection, impact: vi.fn(), notification: vi.fn() }),
}));

const week = [88, 104, null, 0].map((value, i) => ({
  label: ["Mon", "Tue", "Wed", "Thu"][i],
  spoken: ["Monday", "Tuesday", "Wednesday", "Thursday"][i],
  value,
}));

const device = vi.hoisted(() => ({ fontScale: 1 }));
vi.mock("react-native", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-native")>()),
  useWindowDimensions: () => ({
    width: 390,
    height: 844,
    scale: 3,
    fontScale: device.fontScale,
  }),
}));
afterEach(() => {
  device.fontScale = 1;
});

const directionOf = (element: Element) =>
  StyleSheet.flatten(reactProps(element).style as ViewStyle)?.flexDirection;

describe("Chart", () => {
  it("is one picture that says every day and the goal", () => {
    renderComponent(
      <Chart
        label="Protein by day"
        points={week}
        goal={130}
        unit="g"
        spokenUnit="grams"
      />,
    );
    expect(
      screen.getByLabelText(
        "Protein by day. Monday, 88 grams. Tuesday, 104 grams. Wednesday, nothing logged. Thursday, 0 grams. Goal 130 grams",
      ),
    ).toBeDefined();
    expect(screen.getByText("Goal 130 g")).toBeDefined();
  });

  it("shows a dash, not a bar, for a day with nothing recorded", () => {
    renderComponent(<Chart label="Protein" points={week} unit="g" />);
    expect(screen.getAllByTestId("chart-bar")).toHaveLength(3);
    expect(screen.getByText("–")).toBeDefined();
    expect(screen.getByText("0")).toBeDefined();
    expect(screen.queryByText(/Goal/)).toBeNull();
  });

  it("draws the goal across the bars that pass it, too", () => {
    const { unmount } = renderComponent(
      <Chart label="Protein" points={week} goal={90} unit="g" />,
    );
    expect(screen.getAllByTestId("chart-goal-on-bar")).toHaveLength(1);
    unmount();
    renderComponent(<Chart label="Protein" points={week} unit="g" />);
    expect(screen.queryByTestId("chart-goal-on-bar")).toBeNull();
  });

  it("names only the ends of a stretch longer than a week", () => {
    const points = Array.from({ length: 28 }, (_, i) => ({
      label: `Dec ${i + 1}`,
      spoken: `December ${i + 1}`,
      value: 1000 + i,
    }));
    renderComponent(<Chart label="Calories" points={points} unit="kcal" />);
    expect(screen.getByText("Dec 1")).toBeDefined();
    expect(screen.getByText("Dec 28")).toBeDefined();
    expect(screen.queryByText("Dec 2")).toBeNull();
    expect(screen.queryByText("1,001")).toBeNull();
  });

  it.each(
    ACCENT_IDS.flatMap((id) => [["light", id] as const, ["dark", id] as const]),
  )("has readable numbers in the bars in %s mode with %s", (mode, accent) => {
    const c = themeFor(mode, accent);
    expect(contrastRatio(c.backgroundRoot, c.control)).toBeGreaterThanOrEqual(
      4.5,
    );
    // A bar carries no words of the card's own: 3:1, as any graphic.
    expect(
      contrastRatio(c.control, c.backgroundSecondary),
    ).toBeGreaterThanOrEqual(3);
  });
});

describe("ListRow", () => {
  it("reads its words as one, with the button apart", () => {
    const onPress = vi.fn();
    renderComponent(
      <ListRow
        title="Chicken pasta"
        detail="35 min · 610 cal"
        spoken="Chicken pasta, 35 minutes, 610 calories"
        pictureUrl={null}
        action={
          <Button
            size="compact"
            onPress={onPress}
            accessibilityLabel="Open Chicken pasta"
          >
            Open
          </Button>
        }
      />,
    );
    const words = screen.getByLabelText(
      "Chicken pasta, 35 minutes, 610 calories",
    );
    const button = screen.getByLabelText("Open Chicken pasta");
    expect(words.contains(button)).toBe(false);
    fireEvent.click(button);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it("says what it shows when no other words are given", () => {
    renderComponent(<ListRow title="2 onions" value="Have it" />);
    expect(screen.getByLabelText("2 onions, Have it")).toBeDefined();
  });

  it.each([
    [1, "row"],
    [2, "column"],
  ])("at text size %s lays its button out in a %s", (fontScale, direction) => {
    device.fontScale = fontScale;
    renderComponent(<ListRow title="2 onions" value="Have it" />);
    const words = screen.getByLabelText("2 onions, Have it");
    expect(directionOf(words.parentElement!)).toBe(direction);
  });
});

describe("Picture", () => {
  it("is named only when nothing beside it says what it shows", () => {
    const { container, unmount } = renderComponent(
      <Picture url={null} alt="Bean chili" />,
    );
    expect(screen.getByLabelText("Bean chili")).toBeDefined();
    // The stand-in keeps React Native's role name, not the web's "img".
    expect(container.querySelector('[role="image"]')).not.toBeNull();
    unmount();
    const bare = renderComponent(<Picture url={null} />);
    expect(bare.container.querySelector('[role="image"]')).toBeNull();
  });
});

describe("PictureChoice", () => {
  const options = ["Lemon salmon", "Bean chili", "Pasta"].map((title) => ({
    title,
    imageUrl: null,
    facts: [
      { label: "Protein", value: "38 g", spoken: "38 grams of protein" },
      { label: "To buy", value: "Nothing" },
    ],
  }));

  it("is a radio group that ticks and reports the place picked", () => {
    const onChange = vi.fn();
    renderComponent(
      <PictureChoice
        label="Saturday dinner"
        options={options.slice(0, 2)}
        selected={0}
        onChange={onChange}
      />,
    );
    expect(screen.getByRole("radiogroup")).toBeDefined();
    const salmon = screen.getByLabelText(
      "Lemon salmon, 38 grams of protein, To buy Nothing",
    );
    expect(salmon.getAttribute("aria-checked")).toBe("true");
    expect(
      screen.getByLabelText(/^Bean chili/).getAttribute("aria-checked"),
    ).toBe("false");
    fireEvent.click(screen.getByLabelText(/^Bean chili/));
    expect(onChange).toHaveBeenCalledWith(1);
    expect(selection).toHaveBeenCalledTimes(1);
  });

  it("outlines the ones not picked too, so each shows on the page", () => {
    renderComponent(
      <PictureChoice
        label="Dinner"
        options={options.slice(0, 2)}
        selected={0}
        onChange={vi.fn()}
      />,
    );
    const [picked, other] = screen
      .getAllByRole("radio")
      .map((radio) => (radio.firstElementChild as HTMLElement).style);
    expect(other.borderColor).not.toBe("transparent");
    expect(other.borderColor).not.toBe(picked.borderColor);
    expect(other.backgroundColor).toBe("");
  });

  it.each([
    [2, 1, "row"],
    [3, 1, "column"],
    [2, 2, "column"],
  ])("lays %i at text size %s out in a %s", (count, fontScale, direction) => {
    device.fontScale = fontScale;
    renderComponent(
      <PictureChoice
        label="Dinner"
        options={options.slice(0, count)}
        selected={0}
        onChange={vi.fn()}
      />,
    );
    expect(directionOf(screen.getByRole("radiogroup"))).toBe(direction);
  });
});
