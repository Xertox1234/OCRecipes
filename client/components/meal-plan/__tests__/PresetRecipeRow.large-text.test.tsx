// @vitest-environment jsdom
import React from "react";
import { describe, it, expect, vi } from "vitest";
import { renderComponent } from "../../../../test/utils/render-component";
import { PresetRecipeRow } from "../PresetRecipeRow";

const { systemText } = vi.hoisted(() => ({ systemText: { fontScale: 1 } }));

vi.mock("react-native", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-native")>();
  return {
    ...actual,
    useWindowDimensions: () => ({
      width: 402,
      height: 874,
      scale: 3,
      fontScale: systemText.fontScale,
    }),
  };
});

vi.mock("@/components/home/CarouselSkeleton", () => ({
  CarouselSkeleton: () => null,
}));

function headerStyle(fontScale: number): CSSStyleDeclaration {
  systemText.fontScale = fontScale;
  const { getByTestId } = renderComponent(
    <PresetRecipeRow
      title="From your pantry"
      recipes={[]}
      isLoading
      isError={false}
      onRetry={vi.fn()}
      onOpenRecipe={vi.fn()}
    />,
  );
  return getByTestId("preset-row-header").style;
}

describe("PresetRecipeRow header", () => {
  it('stacks "See all" under the heading at large text, so it cannot run off the edge', () => {
    expect(headerStyle(3.1)).toMatchObject({
      flexDirection: "column",
      alignItems: "flex-start",
    });
  });

  it("keeps the heading and See all side by side at the default size", () => {
    expect(headerStyle(1)).toMatchObject({
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
    });
  });
});
