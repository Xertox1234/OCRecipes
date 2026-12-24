// @vitest-environment jsdom
import React from "react";
import { StyleSheet, type TextStyle } from "react-native";
import { describe, it, expect, vi } from "vitest";
import { renderComponent } from "../../../../test/utils/render-component";
import { MAX_FONT_SCALE_CONSTRAINED } from "@/constants/theme";
import { RecipeFilterBar } from "../RecipeFilterBar";
import { DEFAULT_FILTERS } from "../recipe-browser-utils";

const { textProps } = vi.hoisted(() => ({
  textProps: {} as Record<string, Record<string, unknown>>,
}));

// Capture the props ThemedText receives.
vi.mock("@/components/ThemedText", () => ({
  ThemedText: (props: Record<string, unknown>) => {
    textProps[String(props.children)] = props;
    return null;
  },
}));

describe("RecipeFilterBar at large text", () => {
  it('limits how far "Add" grows, so it stays inside the fixed-height filter row', () => {
    renderComponent(
      <RecipeFilterBar
        filters={DEFAULT_FILTERS}
        onChange={vi.fn()}
        activeFilterCount={0}
        onOpenAdvancedFilters={vi.fn()}
        onAddRecipe={vi.fn()}
      />,
    );

    expect(textProps.Add?.maxScale).toBe(MAX_FONT_SCALE_CONSTRAINED);
  });

  it("does not let the active filter count grow out of its fixed-size circle", () => {
    renderComponent(
      <RecipeFilterBar
        filters={DEFAULT_FILTERS}
        onChange={vi.fn()}
        activeFilterCount={3}
        onOpenAdvancedFilters={vi.fn()}
        onAddRecipe={vi.fn()}
      />,
    );

    expect(textProps["3"]?.maxScale).toBe(MAX_FONT_SCALE_CONSTRAINED);
    // Its own line height: the body text's 24pt line is taller than the 18pt
    // circle, which pushed the number down and cut it off at every text size.
    const style = StyleSheet.flatten(textProps["3"]?.style as TextStyle);
    expect(
      Number(style?.lineHeight) * MAX_FONT_SCALE_CONSTRAINED,
    ).toBeLessThanOrEqual(18);
  });
});
