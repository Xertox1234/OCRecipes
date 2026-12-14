// @vitest-environment jsdom
import React from "react";
import { screen } from "@testing-library/react";
import { renderComponent } from "../../../../test/utils/render-component";
import { RecipeMetaChips } from "../RecipeMetaChips";

// The facts are a labelled stat row: a small label over each value.
describe("RecipeMetaChips — labelled stats", () => {
  it("shows a label over each value", () => {
    renderComponent(
      <RecipeMetaChips timeDisplay="30 min" difficulty="Easy" servings={4} />,
    );
    expect(screen.getByText("Time")).toBeDefined();
    expect(screen.getByText("30 min")).toBeDefined();
    expect(screen.getByText("Difficulty")).toBeDefined();
    expect(screen.getByText("Easy")).toBeDefined();
    expect(screen.getByText("Servings")).toBeDefined();
    expect(screen.getByText("4")).toBeDefined();
  });

  it("reads each stat as one stop: label, then value", () => {
    renderComponent(<RecipeMetaChips timeDisplay="30 min" difficulty="Easy" />);
    expect(screen.getByLabelText("Time, 30 min")).toBeDefined();
    expect(screen.getByLabelText("Difficulty, Easy")).toBeDefined();
  });

  // Each value's icon sits beside text that already says what it is, so the
  // icon is decorative: left in the tree it is a screen-reader stop with no label.
  it("draws one decorative icon per stat, hidden from screen readers", () => {
    const { container } = renderComponent(
      <RecipeMetaChips timeDisplay="30 min" difficulty="Easy" servings={4} />,
    );
    const icons = container.querySelectorAll("[data-icon]");
    expect(icons).toHaveLength(3);
    icons.forEach((icon) =>
      expect(icon.getAttribute("aria-hidden")).toBe("true"),
    );
  });
});

describe("RecipeMetaChips — calories", () => {
  it("shows whole calories per serving", () => {
    renderComponent(
      <RecipeMetaChips
        timeDisplay="30 min"
        difficulty="Easy"
        caloriesPerServing={669.6}
      />,
    );
    expect(screen.getByText("Calories")).toBeDefined();
    expect(screen.getByText("670 kcal")).toBeDefined();
    expect(
      screen.getByLabelText("Calories, 670 kcal per serving"),
    ).toBeDefined();
  });

  it("shows no calories fact when the recipe has none", () => {
    renderComponent(<RecipeMetaChips timeDisplay="30 min" />);
    expect(screen.queryByText(/kcal/)).toBeNull();
  });

  it("shows no calories fact for a stored zero", () => {
    renderComponent(
      <RecipeMetaChips timeDisplay="30 min" caloriesPerServing={0} />,
    );
    expect(screen.queryByText(/kcal/)).toBeNull();
  });

  it("renders nothing, not an empty row, when there is no fact", () => {
    renderComponent(<RecipeMetaChips caloriesPerServing={0} />);
    expect(screen.queryByTestId("recipe-facts")).toBeNull();
  });

  it("renders the facts row when there is a fact", () => {
    renderComponent(<RecipeMetaChips timeDisplay="30 min" />);
    expect(screen.getByTestId("recipe-facts")).toBeTruthy();
  });
});
