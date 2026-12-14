// @vitest-environment jsdom
import React from "react";
import { screen } from "@testing-library/react";
import { renderComponent } from "../../../../test/utils/render-component";
import { NutritionCard } from "../NutritionCard";
import { MAX_FONT_SCALE_CONSTRAINED } from "@/constants/theme";

describe("NutritionCard", () => {
  it("caps each value's text scale so four columns still fit", () => {
    renderComponent(
      <NutritionCard
        nutrition={{ calories: 1250, protein: 120, carbs: 80, fat: 40 }}
      />,
    );
    const value = screen.getByTestId("nutrition-value-Calories");
    expect(value.getAttribute("maxFontSizeMultiplier")).toBe(
      String(MAX_FONT_SCALE_CONSTRAINED),
    );
    expect(screen.getByLabelText("Calories, 1250 kcal")).toBeTruthy();
  });
});
