// @vitest-environment jsdom
import React from "react";
import { describe, it, expect } from "vitest";
// Repo convention: renderComponent wraps RTL-for-web + QueryClient (jsdom).
// Do NOT import @testing-library/react-native — the repo does not use it.
import { renderComponent } from "../../../test/utils/render-component";
import { RecipeAllergenLabel } from "@/components/RecipeAllergenLabel";

describe("RecipeAllergenLabel", () => {
  it("shows the universal label for a nut recipe, regardless of the viewer's own allergies (this component takes no viewer-allergy input)", () => {
    const { getByText, container } = renderComponent(
      <RecipeAllergenLabel
        allergens={[{ id: "tree_nuts", viaDerived: false }]}
      />,
    );

    expect(getByText("Contains:")).toBeTruthy();
    expect(getByText("Tree Nuts")).toBeTruthy();
    // The chips carry no label of their own (they are decorative and hidden
    // from the a11y tree on-device), so the container is the only node with
    // this aria-label. `querySelector` returns the first match in document
    // order, which targets the outer container.
    const labelled = container.querySelector(
      '[aria-label="Contains: Tree Nuts"]',
    );
    expect(labelled).toBeTruthy();
    expect(labelled?.getAttribute("role")).toBe("text");
  });

  it("composes a multi-allergen container label in input order", () => {
    const { getByLabelText } = renderComponent(
      <RecipeAllergenLabel
        allergens={[
          { id: "peanuts", viaDerived: false },
          { id: "milk", viaDerived: true },
        ]}
      />,
    );

    expect(getByLabelText("Contains: Peanuts, Dairy/Milk")).toBeTruthy();
  });

  it("draws each allergen chip with its own icon", () => {
    const { container } = renderComponent(
      <RecipeAllergenLabel
        allergens={[
          { id: "peanuts", viaDerived: false },
          { id: "milk", viaDerived: true },
        ]}
      />,
    );

    expect(container.querySelector('[data-icon="peanut"]')).toBeTruthy();
    expect(container.querySelector('[data-icon="cheese"]')).toBeTruthy();
  });

  it("renders nothing for null allergens — never a false safe/allergen-free signal", () => {
    const { queryByText, container } = renderComponent(
      <RecipeAllergenLabel allergens={null} />,
    );

    expect(queryByText("Contains:")).toBeNull();
    expect(queryByText(/no allergens/i)).toBeNull();
    expect(queryByText(/allergen-free/i)).toBeNull();
    expect(queryByText(/safe/i)).toBeNull();
    expect(container.firstChild).toBeNull();
  });

  it("renders nothing for undefined allergens", () => {
    const { queryByText, container } = renderComponent(
      <RecipeAllergenLabel allergens={undefined} />,
    );

    expect(queryByText("Contains:")).toBeNull();
    expect(container.firstChild).toBeNull();
  });

  it("renders nothing for an empty allergens array", () => {
    const { queryByText, container } = renderComponent(
      <RecipeAllergenLabel allergens={[]} />,
    );

    expect(queryByText("Contains:")).toBeNull();
    expect(container.firstChild).toBeNull();
  });

  // The outer container also sets `accessible={true}` so VoiceOver/TalkBack
  // announce the composed label as one unit, and the inner row wrapping the
  // "Contains:" text + AllergenBadge chips is fully hidden from the a11y tree
  // (`accessible={false}` + `accessibilityElementsHidden` +
  // `importantForAccessibility="no-hide-descendants"`) to prevent a garbled
  // double-announcement through AllergenBadge's own announceable Text
  // descendants. jsdom cannot model either side of this (react-native's
  // `accessible` prop and the hiding props never reach the rendered DOM) —
  // see docs/solutions/conventions/jsdom-rn-render-tests-cannot-assert-a11y-tree-hiding-2026-07-03.md.
  // The exact composed-label assertions above are the harness-appropriate
  // proxy; verify the real subtree collapse on-device (TalkBack/VoiceOver).

  it("shows possible allergens on their own line, apart from Contains", () => {
    const { getByText, container } = renderComponent(
      <RecipeAllergenLabel
        allergens={[
          { id: "milk", viaDerived: false },
          { id: "wheat", viaDerived: true, possible: true },
        ]}
      />,
    );
    expect(getByText("Contains:")).toBeTruthy();
    expect(getByText("Possible:")).toBeTruthy();
    expect(
      container.querySelector(
        '[aria-label="Contains: Dairy/Milk. Possible: Wheat/Gluten. Check the ingredients."]',
      ),
    ).toBeTruthy();
  });

  it("shows only the possible line when nothing is definite", () => {
    const { queryByText, getByText, container } = renderComponent(
      <RecipeAllergenLabel
        allergens={[{ id: "wheat", viaDerived: true, possible: true }]}
      />,
    );
    expect(queryByText("Contains:")).toBeNull();
    expect(getByText("Possible:")).toBeTruthy();
    expect(
      container.querySelector(
        '[aria-label="Possible: Wheat/Gluten. Check the ingredients."]',
      ),
    ).toBeTruthy();
  });

  describe("singleLine (recipe detail)", () => {
    const four = [
      { id: "wheat", viaDerived: false },
      { id: "soy", viaDerived: false },
      { id: "fish", viaDerived: false },
      { id: "sesame", viaDerived: false },
    ] as const;

    it("puts the chips in one sideways-scrolling row instead of wrapping", () => {
      const { getByTestId } = renderComponent(
        <RecipeAllergenLabel allergens={[...four]} singleLine />,
      );
      const scroller = getByTestId("allergen-chips-scroll");
      expect(scroller.textContent).toContain("Sesame");
      expect(scroller.textContent).not.toContain("Contains:");
    });

    it("keeps the one composed label for screen readers", () => {
      const { container } = renderComponent(
        <RecipeAllergenLabel allergens={[...four]} singleLine />,
      );
      const labelled = container.querySelector('[aria-label^="Contains: "]');
      expect(labelled?.getAttribute("role")).toBe("text");
    });

    it("wraps as before when singleLine is off (list cards)", () => {
      const { queryByTestId } = renderComponent(
        <RecipeAllergenLabel allergens={[...four]} />,
      );
      expect(queryByTestId("allergen-chips-scroll")).toBeNull();
    });
  });
});
