// @vitest-environment jsdom
import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent } from "@testing-library/react";
import { renderComponent } from "../../../../test/utils/render-component";
import { PresetRecipeRow } from "../PresetRecipeRow";
import type { SearchableRecipe } from "@shared/types/recipe-search";

const { captured } = vi.hoisted(() => ({
  captured: { value: undefined as Record<string, unknown> | undefined },
}));

// See client/components/home/__tests__/RecipeCarousel.flatlist-props.test.tsx
// for why FlatList is captured here instead of rendered.
vi.mock("react-native", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-native")>();
  const FlatList = React.forwardRef<unknown, Record<string, unknown>>(
    (props, _ref) => {
      captured.value = props;
      return null;
    },
  );
  FlatList.displayName = "FlatList";
  return { ...actual, FlatList };
});

const recipe = { id: "community:1", title: "Pantry Pasta" } as SearchableRecipe;

function renderRow() {
  return renderComponent(
    <PresetRecipeRow
      title="From your pantry"
      recipes={[recipe]}
      isLoading={false}
      isError={false}
      onRetry={vi.fn()}
      onOpenRecipe={vi.fn()}
    />,
  );
}

describe("PresetRecipeRow FlatList props", () => {
  beforeEach(() => {
    captured.value = undefined;
  });

  it("keeps off-screen cards in the accessibility tree (no clipping)", () => {
    renderRow();
    expect(captured.value).toBeDefined();
    expect(captured.value?.removeClippedSubviews).toBe(false);
  });

  it("keeps its virtualization window", () => {
    renderRow();
    expect(captured.value?.windowSize).toBe(5);
    expect(typeof captured.value?.getItemLayout).toBe("function");
  });
});

describe("PresetRecipeRow cards", () => {
  it("show which one is being added, and take no more taps on it", () => {
    const onOpenRecipe = vi.fn();
    const other = { id: "community:2", title: "Bean Soup" } as SearchableRecipe;
    renderComponent(
      <PresetRecipeRow
        title="Quick"
        recipes={[recipe, other]}
        isLoading={false}
        isError={false}
        onRetry={vi.fn()}
        onOpenRecipe={onOpenRecipe}
        adds
        addingId="community:1"
      />,
    );
    const renderItem = captured.value?.renderItem as (info: {
      item: SearchableRecipe;
    }) => React.ReactElement;
    const busy = renderComponent(renderItem({ item: recipe }));
    expect(busy.queryByTestId("carousel-card-adding")).toBeTruthy();
    fireEvent.click(busy.getByText("Pantry Pasta"));
    expect(onOpenRecipe).not.toHaveBeenCalled();
    busy.unmount();
    const idle = renderComponent(renderItem({ item: other }));
    expect(idle.queryByTestId("carousel-card-adding")).toBeNull();
    fireEvent.click(idle.getByText("Bean Soup"));
    expect(onOpenRecipe).toHaveBeenCalledExactlyOnceWith(other);
  });

  it.each([
    [false, "Double tap to view recipe.", "Opens recipe details"],
    [true, "Double tap to add to your plan.", "Adds it to your plan"],
  ])("say what a tap does (adds: %s)", (adds, label, hint) => {
    renderComponent(
      <PresetRecipeRow
        title="Quick"
        recipes={[recipe]}
        isLoading={false}
        isError={false}
        onRetry={vi.fn()}
        onOpenRecipe={vi.fn()}
        adds={adds}
      />,
    );
    const renderItem = captured.value?.renderItem as (info: {
      item: SearchableRecipe;
    }) => React.ReactElement;
    const { container } = renderComponent(renderItem({ item: recipe }));
    const card = container.querySelector("[aria-label*='Pantry Pasta']");
    expect(card?.getAttribute("aria-label")).toContain(label);
    expect(card?.outerHTML).toContain(hint);
  });
});
