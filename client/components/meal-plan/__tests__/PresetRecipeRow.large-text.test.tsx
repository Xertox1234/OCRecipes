// @vitest-environment jsdom
import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderComponent } from "../../../../test/utils/render-component";
import { PresetRecipeRow } from "../PresetRecipeRow";

const { systemText, captured } = vi.hoisted(() => ({
  systemText: { fontScale: 1 },
  captured: { header: undefined as unknown },
}));

// The shared mock drops array styles, so capture the header row's here.
vi.mock("react-native", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-native")>();
  const View = (props: Record<string, unknown>) => {
    if (props.testID === "preset-row-header") captured.header = props.style;
    return React.createElement(
      actual.View as React.ComponentType<Record<string, unknown>>,
      props,
    );
  };
  return {
    ...actual,
    View,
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

function headerStyle(fontScale: number): Record<string, unknown> {
  systemText.fontScale = fontScale;
  renderComponent(
    <PresetRecipeRow
      title="From your pantry"
      recipes={[]}
      isLoading
      isError={false}
      onRetry={vi.fn()}
      onOpenRecipe={vi.fn()}
    />,
  );
  return Object.assign({}, ...[captured.header].flat().filter(Boolean));
}

describe("PresetRecipeRow header", () => {
  beforeEach(() => {
    captured.header = undefined;
  });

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
