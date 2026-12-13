// @vitest-environment jsdom
import React from "react";
import { screen } from "@testing-library/react";
import { renderComponent } from "../../../../test/utils/render-component";
import { RecipeMetaChips } from "../RecipeMetaChips";

// Each pill's icon sits beside text that already says what it is, so the icon
// is decorative: left in the tree it is a VoiceOver/TalkBack stop with no label.
describe("RecipeMetaChips — decorative icons", () => {
  it("hides the time, difficulty and servings icons from screen readers", () => {
    const { container } = renderComponent(
      <RecipeMetaChips timeDisplay="30 min" difficulty="Easy" servings={4} />,
    );
    const icons = container.querySelectorAll("[data-icon]");
    expect(icons).toHaveLength(3);
    icons.forEach((icon) =>
      expect(icon.getAttribute("aria-hidden")).toBe("true"),
    );
  });

  it("keeps the pill text readable", () => {
    renderComponent(
      <RecipeMetaChips timeDisplay="30 min" difficulty="Easy" servings={4} />,
    );
    expect(screen.getByText("30 min")).toBeDefined();
    expect(screen.getByText("Easy")).toBeDefined();
    expect(screen.getByText("4 servings")).toBeDefined();
  });
});

describe("RecipeMetaChips — calories", () => {
  it("shows whole calories per serving beside time and difficulty", () => {
    renderComponent(
      <RecipeMetaChips
        timeDisplay="30 min"
        difficulty="Easy"
        caloriesPerServing={669.6}
      />,
    );
    expect(screen.getByText("670 kcal per serving")).toBeDefined();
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
