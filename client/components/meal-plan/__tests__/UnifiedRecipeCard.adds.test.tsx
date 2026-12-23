// @vitest-environment jsdom
import React from "react";
import { screen } from "@testing-library/react";

import { renderComponent } from "../../../../test/utils/render-component";
import { UnifiedRecipeCard } from "../UnifiedRecipeCard";
import type { SearchableRecipe } from "@shared/types/recipe-search";

const card = (source: "personal" | "community", browseOnly: boolean) =>
  renderComponent(
    <UnifiedRecipeCard
      item={
        {
          id: `${source}:1`,
          source,
          title: "Stew",
          dietTags: [],
          allergens: [],
          dietConflicts: [],
        } as unknown as SearchableRecipe
      }
      isFavourited={false}
      onPress={vi.fn()}
      onFavourite={vi.fn()}
      adding={false}
      browseOnly={browseOnly}
    />,
  );

describe("UnifiedRecipeCard", () => {
  it.each(["personal", "community"] as const)(
    "says a tap adds a %s recipe when choosing for a day",
    (source) => {
      card(source, false);
      expect(screen.getByLabelText(/^Add Stew to meal plan/)).toBeTruthy();
    },
  );

  it.each(["personal", "community"] as const)(
    "says a tap opens a %s recipe otherwise",
    (source) => {
      card(source, true);
      expect(screen.getByLabelText(/^View Stew/)).toBeTruthy();
    },
  );
});
