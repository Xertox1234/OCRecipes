// @vitest-environment jsdom
import React from "react";
import { describe, it, expect, vi } from "vitest";
import { renderComponent } from "../../../../test/utils/render-component";
import { MAX_FONT_SCALE_CONSTRAINED } from "@/constants/theme";
import { RecipeFilterBar } from "../RecipeFilterBar";
import { DEFAULT_FILTERS } from "../recipe-browser-utils";

const { textProps } = vi.hoisted(() => ({
  textProps: {} as Record<string, Record<string, unknown>>,
}));

// The shared mock drops `maxFontSizeMultiplier`, so capture the props here.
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
});
